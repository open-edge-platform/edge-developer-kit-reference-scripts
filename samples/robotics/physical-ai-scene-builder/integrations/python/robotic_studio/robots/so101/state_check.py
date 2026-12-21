# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""Check generated scene states for the SO-101 pick-and-place task without touching the live session.

Generate's **Check scenes** runs :class:`StateCheckJob`: a spawned process that compiles a private
copy of the scene and opens a read-only view of the collection, so the stream, the selected state,
an external client's lease, and the worker's command loop are not affected, and a check can be
stopped at any time. For every state it reports the same typed reasons as
``generate_dataset.py --check``, such as ``initial_overlap``, ``ik_failed``, ``grasp_blocked``, or
``container_unreachable``, plus ``check_timeout`` when a state exceeds its time budget. A passing
check does not guarantee that an attempt succeeds.
"""

from __future__ import annotations

import copy
import multiprocessing as mp
import os
import signal
import threading
import time
import uuid
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ..overlaps import ContactAllowance
from .controller import PickPlaceTask
from .preflight import SceneIssue, check_reachability

# Seconds one state may take before it is reported as ``check_timeout``.
DEFAULT_STATE_CHECK_SECONDS = 60.0
MAX_STATE_CHECK_SECONDS = 600.0
# Extra time the check process gets (scene compile, a long native call) before it counts as hung.
_STALL_GRACE_SECONDS = 120.0


class StateCheckTimeout(Exception):
    """Raised inside a state check when its time budget runs out."""


@contextmanager
def _time_budget(seconds: float | None) -> Iterator[None]:
    """Raise :class:`StateCheckTimeout` after ``seconds`` (main thread only; elsewhere no budget)."""
    if (
        not seconds
        or threading.current_thread() is not threading.main_thread()
        or not hasattr(signal, "setitimer")
    ):
        yield
        return

    def expire(_signum: int, _frame: Any) -> None:
        raise StateCheckTimeout()

    previous = signal.signal(signal.SIGALRM, expire)
    signal.setitimer(signal.ITIMER_REAL, float(seconds))
    try:
        yield
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous)


def _timeout_result(state_id: str, seconds: float) -> dict[str, Any]:
    return {
        "stateId": state_id,
        "ok": False,
        "level": "error",
        "reason": "check_timeout",
        "message": f"The check did not finish within {seconds:g} s.",
        "hint": "Delete or replace this scene, or check it with generate_dataset.py --check.",
    }


def check_states(
    scene_bundle: Any,
    profile: Mapping[str, Any],
    collection: Any,
    state_ids: Sequence[str],
    *,
    collection_dir: str | Path,
    collection_id: str,
    allowed_contacts: tuple[ContactAllowance, ...] = (),
    source_body: str | None = None,
    container_body: str = "container",
    time_budget: float | None = None,
    on_result: Callable[[dict[str, Any]], None] | None = None,
) -> list[dict[str, Any]]:
    """Return ``{"stateId", "ok", "reason", "message", "hint", "level"}`` for each state in order.

    ``time_budget`` limits each state (seconds; enforced on the main thread only). ``on_result``
    receives every result as soon as it is known.
    """
    import mujoco

    from ...generation.native_scene import NativeScene
    from ...teleoperation.local import LocalTeleoperation
    from ...teleoperation.session import TeleoperationSession, build_teleoperation_environment

    scene = NativeScene.compile(scene_bundle)
    probe_profile = {**dict(profile), "captureRgb": False}
    environment = build_teleoperation_environment(scene, probe_profile)
    local: LocalTeleoperation | None = None
    try:
        session = TeleoperationSession(
            environment,
            probe_profile,
            collection_dir,
            collection_id=collection_id,
            collection_store=collection.open_read_only(),
            read_only=True,
            lease_timeout=None,
        )
        local = LocalTeleoperation(
            environment,
            probe_profile,
            collection_dir,
            mujoco_module=mujoco,
            local_model=copy.deepcopy(scene.model),
            session=session,
        )
        task = PickPlaceTask.for_session(local, source_body=source_body, container_body=container_body)
        results: list[dict[str, Any]] = []
        for state_id in state_ids:
            try:
                with _time_budget(time_budget):
                    local.select_initial_state(state_id)
                    issue: SceneIssue | None = check_reachability(
                        local, mujoco, task, allowed_contacts=allowed_contacts
                    )
                result = {"stateId": state_id, "ok": issue is None, **(issue.to_dict() if issue else {})}
            except StateCheckTimeout:
                result = _timeout_result(state_id, float(time_budget or 0))
            results.append(result)
            if on_result is not None:
                on_result(result)
        return results
    finally:
        if local is not None:
            local.close()
        else:
            environment.close()


# --- background check process -------------------------------------------------------------------


@dataclass(frozen=True)
class StateCheckContext:
    """Picklable inputs of one check process; the scene is an extracted bundle directory."""

    scene_root: str
    scene_path: str
    scene_name: str
    profile: Mapping[str, Any]
    collection_dir: str
    collection_id: str
    state_ids: tuple[str, ...]
    scene_manifest: Mapping[str, Any] = field(default_factory=dict)
    allowed_contacts: tuple[ContactAllowance, ...] = ()
    time_budget: float = DEFAULT_STATE_CHECK_SECONDS

    @classmethod
    def for_bundle(
        cls,
        bundle: Any,
        profile: Mapping[str, Any],
        state_ids: Sequence[str],
        *,
        collection_dir: str | Path,
        collection_id: str,
        allowed_contacts: tuple[ContactAllowance, ...] = (),
        time_budget: float = DEFAULT_STATE_CHECK_SECONDS,
    ) -> StateCheckContext:
        return cls(
            scene_root=str(bundle.root),
            scene_path=str(bundle.scene_path),
            scene_name=str(bundle.scene_name),
            profile=dict(profile),
            collection_dir=str(collection_dir),
            collection_id=str(collection_id),
            state_ids=tuple(state_ids),
            scene_manifest=dict(bundle.manifest or {}),
            allowed_contacts=tuple(allowed_contacts),
            time_budget=float(time_budget),
        )


def run_state_check_process(context: StateCheckContext, connection: Any, parent_pid: int) -> None:
    """Child entry point: check every state and send ``("result", value)``, then ``("done", None)``."""
    from ...generation.batch import _set_parent_death_signal
    from ...generation.scene_bundle import SceneBundle
    from ...teleoperation.collection import TeleoperationCollectionStore

    signal.signal(signal.SIGINT, signal.SIG_IGN)
    _set_parent_death_signal(parent_pid)
    try:
        bundle = SceneBundle(
            Path(context.scene_root),
            Path(context.scene_path),
            context.scene_name,
            dict(context.scene_manifest),
        )
        collection = TeleoperationCollectionStore.load_read_only(
            context.collection_dir,
            collection_id=context.collection_id,
            scene_id=str(context.profile["sceneId"]),
            scene_fingerprint=str(context.profile["sceneFingerprint"]),
        )
        check_states(
            bundle,
            context.profile,
            collection,
            context.state_ids,
            collection_dir=context.collection_dir,
            collection_id=context.collection_id,
            allowed_contacts=context.allowed_contacts,
            time_budget=context.time_budget,
            on_result=lambda result: connection.send(("result", result)),
        )
        connection.send(("done", None))
    except BaseException as error:  # noqa: BLE001 - reported to the parent as the job error.
        try:
            connection.send(("error", f"{type(error).__name__}: {error}"))
        except (OSError, ValueError):
            pass
    finally:
        connection.close()


def idle_state_check_status() -> dict[str, Any]:
    return {"jobId": "", "status": "idle", "total": 0, "checked": 0, "results": []}


class StateCheckJob:
    """One Check scenes run in a spawned process; poll it without blocking and stop it at any time.

    The owner calls :meth:`poll` (or reads :meth:`to_dict`) to collect results, and :meth:`cancel`
    to terminate the process. A process that sends nothing for longer than the per-state budget
    plus a grace period is terminated and the job fails.
    """

    def __init__(
        self,
        context: StateCheckContext,
        *,
        target: Callable[[StateCheckContext, Any, int], None] = run_state_check_process,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.job_id = f"check-{uuid.uuid4()}"
        self.context = context
        self.results: list[dict[str, Any]] = []
        self.status = "running"
        self.error: str | None = None
        self._clock = clock
        self._last_activity = clock()
        spawn = mp.get_context("spawn")
        receiver, sender = spawn.Pipe(duplex=False)
        self._connection = receiver
        self._process = spawn.Process(
            target=target, args=(context, sender, os.getpid()), name="state-check", daemon=True
        )
        self._process.start()
        sender.close()

    @property
    def active(self) -> bool:
        self.poll()
        return self.status == "running"

    def poll(self) -> None:
        if self.status != "running":
            return
        try:
            while True:
                while self._connection.poll(0):
                    kind, value = self._connection.recv()
                    self._last_activity = self._clock()
                    if kind == "result" and isinstance(value, dict):
                        self.results.append(value)
                    elif kind == "done":
                        self._finish("completed")
                        return
                    elif kind == "error":
                        self._finish("failed", str(value))
                        return
                alive = self._process.is_alive()
                # A process that exited right after its last message: drain once more.
                if alive or not self._connection.poll(0):
                    break
        except (EOFError, OSError):
            self._finish("failed", "The check process stopped unexpectedly.")
            return
        if not alive:
            self._finish("failed", f"The check process exited unexpectedly (code {self._process.exitcode}).")
        elif self._clock() - self._last_activity > self.context.time_budget + _STALL_GRACE_SECONDS:
            self._finish("failed", "The check stopped responding and was stopped.")

    def cancel(self) -> None:
        self.poll()
        if self.status == "running":
            self._finish("cancelled")

    def _finish(self, status: str, error: str | None = None) -> None:
        self.status = status
        self.error = error
        process = self._process
        if process.is_alive():
            process.terminate()
            process.join(1.0)
            if process.is_alive():
                process.kill()
                process.join(1.0)
        else:
            process.join(0)
        self._connection.close()

    def to_dict(self) -> dict[str, Any]:
        self.poll()
        value: dict[str, Any] = {
            "jobId": self.job_id,
            "status": self.status,
            "total": len(self.context.state_ids),
            "checked": len(self.results),
            "timeBudgetSeconds": self.context.time_budget,
            "results": [dict(result) for result in self.results],
        }
        if self.error:
            value["error"] = self.error
        return value
