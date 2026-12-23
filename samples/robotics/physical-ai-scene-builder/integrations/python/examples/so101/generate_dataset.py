# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""Record SO-101 pick-and-place episodes for every scene state in Generate.

Before running:

1. Open a saved SO-101 scene with a camera in Physical AI Scene Builder and switch to **Generate**.
2. In **Scene randomization**, click **Generate scene** to add randomized object positions.
3. In **Streaming mode**, click **Start streaming**.

From the extracted control examples:

    uv run --locked --extra teleoperation python so101/generate_dataset.py --connection-file connection.json \
        --task-prompt "Put the yellow block into the box"

Each attempt restores its scene state, moves the arm to the home pose (``--home-pose``) and waits
until it is at rest there, and only then starts recording. It moves the object into the container
using physics only, returns the arm to the home pose, and is saved only when the object ends up at
rest inside the container. Failed attempts are discarded and listed in the summary. New episodes are
appended to the existing collection. Starting and ending every episode at the home pose lets a
trained policy settle back to rest after placing, and restart cleanly when the object is put back.

Every attempt varies its speed, timing, heights, and path from its own recording seed, so repeated
attempts of one state (``--episodes-per-state``, like LeRobot's "10 episodes per location") and
re-runs over the same states record different demonstrations instead of identical copies.

With ``--workers N`` the attempts run in parallel on this computer, in N worker processes that each
simulate the scene, instead of being driven frame by frame through the app. Episodes are saved in
``--output`` (default: ``batch-datasets/<collection ID>``), ready for ``convert_to_lerobot.py
--input <output>/dataset``; the app's collection is not changed. The script reports progress,
saved, skipped, and failed counts, and the reason of every failed attempt to the app, which shows
them read-only in Generate. Ctrl-C cancels the batch (episodes already resolved are kept), and
``--report`` writes the final batch status. ``--job FILE`` reads the states and batch settings
from a job file downloaded from Generate; options on the command line override it.

Before recording, every selected state is checked (``--preflight``): objects starting inside other
geometry (``initial_overlap``), objects the arm cannot reach (``unreachable``), grasps blocked by
nearby geometry (``grasp_blocked``), and a container the arm cannot reach
(``container_unreachable``). ``warn`` (default) lists them and records anyway, ``exclude`` skips
those states, ``off`` skips the check. Intended contact such as a stacked cube or a part seated in a
fixture is not an overlap when allowed with ``--allow-contact cube:tray:12`` (depth in mm). The
exit status is 0 when at least one episode was saved; ``--strict`` makes any failed or skipped
attempt exit 1.
"""

from __future__ import annotations

import argparse
import json
import time
from collections import defaultdict
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from robotic_studio.robots.cli import (
    Reporter,
    add_connection_arguments,
    add_verbose_argument,
    connect,
    require_mujoco,
)
from robotic_studio.robots.overlaps import ContactAllowance, parse_contact_allowance
from robotic_studio.robots.so101 import (
    FAILURE_REASONS,
    EpisodeOutcome,
    PickPlaceTask,
    PickPlaceTuning,
    REST_POSE_DEGREES,
    SceneIssue,
    check_reachability,
    check_scene,
    record_episode,
)

PREFLIGHT_REASONS = {
    **FAILURE_REASONS,
    "container_unreachable": "The arm cannot reach above the container.",
}

# With fewer distinct start positions a trained policy tends to memorize them instead of learning
# the task. The Generate panel shows the same number.
RECOMMENDED_TRAINING_STATES = 100

# Joint angles in degrees; --workers batches always use this pose.
DEFAULT_HOME_POSE = dict(REST_POSE_DEGREES)
# Seconds between --workers progress reports to the app and the terminal.
BATCH_REPORT_INTERVAL_SECONDS = 1.0
# Failed-attempt reasons sent to the app with each report (the newest ones).
BATCH_REPORT_OUTCOMES = 200
JOB_FILE_KIND = "so101-batch"


def parse_home_pose(text: str) -> dict[str, float]:
    """Parse ``joint=degrees,...``; joints not listed keep their ``DEFAULT_HOME_POSE`` value."""
    pose = dict(DEFAULT_HOME_POSE)
    for item in text.split(","):
        name, separator, value = item.partition("=")
        name = name.strip()
        if not separator or name not in DEFAULT_HOME_POSE:
            raise argparse.ArgumentTypeError(
                f"expected joint=degrees with a joint from: {', '.join(DEFAULT_HOME_POSE)}"
            )
        try:
            pose[name] = float(value)
        except ValueError as error:
            raise argparse.ArgumentTypeError(f"'{value.strip()}' is not a number of degrees") from error
    return pose


def parse_allowance_argument(text: str) -> ContactAllowance:
    try:
        return parse_contact_allowance(text)
    except ValueError as error:
        raise argparse.ArgumentTypeError(str(error)) from error


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Record SO-101 pick-and-place episodes for the scene states in Generate.",
    )
    add_connection_arguments(parser)
    parser.add_argument(
        "--state",
        action="append",
        dest="states",
        metavar="STATE_ID",
        help="Scene state to use, for example state-000001. Repeat for several. Default: all states.",
    )
    parser.add_argument(
        "--episodes-per-state",
        dest="episodes_per_state",
        type=int,
        default=5,
        help="Attempts per scene state (default: 5). Each attempt varies its motion.",
    )
    parser.add_argument("--source-body", help="Object to pick (default: the object randomized in Generate).")
    parser.add_argument("--container-body", default="container", help="Body to place it in (default: container).")
    parser.add_argument("--report", type=Path, help="Write a JSON report of every attempt to this file.")
    parser.add_argument(
        "--task-prompt",
        help='Required to record: the instruction saved with every episode, e.g. "Put the yellow block '
        'into the box" (the dataset\'s task text for VLA training).',
    )
    parser.add_argument(
        "--home-pose",
        type=parse_home_pose,
        metavar="JOINT=DEG,...",
        help="Pose every episode starts and ends at, in degrees as shown in Build > Simulation > Runtime "
        "pose, e.g. wrist_roll=-90,gripper=10. Unlisted joints keep the default: "
        + ", ".join(f"{name}={value:g}" for name, value in DEFAULT_HOME_POSE.items())
        + ".",
    )
    parser.add_argument(
        "--workers",
        type=int,
        help="Record in parallel on this computer with this many worker processes; episodes are "
        "saved in --output and progress is shown in Generate.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        help="Directory for --workers episodes (default: batch-datasets/<collection ID>). A later "
        "run into the same directory adds to it.",
    )
    parser.add_argument(
        "--job",
        type=Path,
        help="Batch job file downloaded from Generate (states, episodes per state, workers, task "
        "prompt); command-line options override it.",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Check the scene and every selected state without recording.",
    )
    parser.add_argument("--fail-fast", action="store_true", help="Stop at the first failed attempt.")
    parser.add_argument(
        "--preflight",
        choices=("warn", "exclude", "off"),
        default="warn",
        help="Check each state before recording: warn (default) lists problems and records anyway, "
        "exclude skips states with problems, off records without checking.",
    )
    parser.add_argument(
        "--allow-contact",
        action="append",
        default=[],
        dest="allow_contact",
        metavar="BODY:OTHER[:MM]",
        type=parse_allowance_argument,
        help="Intended contact (stacking, assembly) that is not an overlap, up to MM deep "
        "(default 20). Repeat for several pairs.",
    )
    parser.add_argument(
        "--strict",
        action="store_true",
        help="Exit 1 if any attempt failed or any state was skipped (default: exit 0 when at "
        "least one episode was saved).",
    )
    parser.add_argument(
        "--no-variation",
        action="store_true",
        help="Replay the same motion for a state (debugging aid). Allows only one attempt per state.",
    )
    parser.add_argument(
        "--no-return-to-start",
        action="store_true",
        help="End each episode above the container instead of returning the arm to its start pose.",
    )
    add_verbose_argument(parser)
    return parser


def few_states_warning(state_count: int) -> str | None:
    """Warn when a dataset would have too few distinct start positions to train a policy on."""
    if state_count >= RECOMMENDED_TRAINING_STATES:
        return None
    return (
        f"Warning: only {state_count} scene state(s). To train a policy (ACT, Pi0.5), generate at "
        f"least {RECOMMENDED_TRAINING_STATES} in Generate (set the count next to Generate): with fewer "
        "start positions it learns those positions instead of the task. More episodes per state do "
        "not replace more states."
    )


def select_states(states: Sequence[Any], requested: Sequence[str] | None) -> tuple[Any, ...]:
    """Return the requested states in command-line order, or every state by default."""
    available = tuple(states)
    if not requested:
        return available
    by_id = {state.state_id: state for state in available}
    missing = [state_id for state_id in requested if state_id not in by_id]
    if missing:
        known = ", ".join(by_id) or "none"
        raise SystemExit(f"Unknown scene state(s): {', '.join(missing)}. Available: {known}.")
    return tuple(by_id[state_id] for state_id in requested)


def summarize(
    outcomes: Sequence[EpisodeOutcome], skipped: Mapping[str, SceneIssue] | None = None
) -> list[str]:
    skipped = skipped or {}
    saved = [outcome for outcome in outcomes if outcome.saved]
    failed = [outcome for outcome in outcomes if not outcome.saved]
    lines = [
        f"Summary: {len(saved)} saved, {len(failed)} failed, {len(outcomes)} attempted, "
        f"{len(skipped)} state(s) skipped by preflight."
    ]
    by_reason: dict[str, list[str]] = defaultdict(list)
    for outcome in failed:
        by_reason[outcome.reason or "unknown"].append(outcome.state_id)
    for reason, state_ids in sorted(by_reason.items(), key=lambda item: -len(item[1])):
        description = FAILURE_REASONS.get(reason, reason)
        lines.append(f"  {len(state_ids)} x {description} ({', '.join(sorted(set(state_ids)))})")
    skipped_by_reason: dict[str, list[str]] = defaultdict(list)
    for state_id, issue in skipped.items():
        skipped_by_reason[issue.reason or "error"].append(state_id)
    for reason, state_ids in sorted(skipped_by_reason.items(), key=lambda item: -len(item[1])):
        description = PREFLIGHT_REASONS.get(reason, reason)
        lines.append(f"  skipped {len(state_ids)} x {description} ({', '.join(sorted(state_ids))})")
    if failed:
        lines.append("  Run with --check to find unreachable states, or --verbose for controller details.")
    return lines


def write_report(
    path: Path,
    outcomes: Sequence[EpisodeOutcome],
    preflight: Mapping[str, SceneIssue | None] | None = None,
    skipped: Sequence[str] = (),
) -> None:
    payload = {
        "version": 2,
        "controlMode": "physics-only",
        "attempted": len(outcomes),
        "saved": sum(outcome.saved for outcome in outcomes),
        "failed": sum(not outcome.saved for outcome in outcomes),
        "skippedStates": list(skipped),
        "preflight": [
            {"stateId": state_id, "ok": issue is None, **(issue.to_dict() if issue else {})}
            for state_id, issue in (preflight or {}).items()
        ],
        "attempts": [outcome.to_dict() for outcome in outcomes],
    }
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")


def preflight_states(
    client: Any,
    mujoco: Any,
    task: PickPlaceTask,
    states: Sequence[Any],
    report: Reporter,
    *,
    allowed_contacts: tuple[ContactAllowance, ...] = (),
) -> dict[str, SceneIssue | None]:
    """Check every state (overlaps, reach, grasp clearance) and print one typed line per state."""
    results: dict[str, SceneIssue | None] = {}
    for index, state in enumerate(states, start=1):
        client.select_initial_state(state.state_id)
        issue = check_reachability(client, mujoco, task, allowed_contacts=allowed_contacts)
        results[state.state_id] = issue
        status = "ok" if issue is None else f"{issue.reason or 'error'}: {issue.message}"
        report.info(f"[{index}/{len(states)}] {state.state_id}: {status}")
        if issue is not None and issue.hint:
            report.debug(f"    → {issue.hint}")
    return results


def run_checks(
    client: Any,
    mujoco: Any,
    task: PickPlaceTask,
    states: Sequence[Any],
    report: Reporter,
    *,
    allowed_contacts: tuple[ContactAllowance, ...] = (),
    report_path: Path | None = None,
) -> int:
    results = preflight_states(client, mujoco, task, states, report, allowed_contacts=allowed_contacts)
    if report_path:
        write_report(report_path, [], results)
        report.info(f"Report written to {report_path}.")
    problems = [issue for issue in results.values() if issue is not None]
    if problems:
        counts: dict[str, int] = defaultdict(int)
        for issue in problems:
            counts[issue.reason or "error"] += 1
        breakdown = ", ".join(f"{count} {reason}" for reason, count in sorted(counts.items()))
        report.info(
            f"{len(problems)} of {len(results)} state(s) have problems ({breakdown}). Delete them in "
            "Generate or reduce the randomization range, or record with --preflight exclude."
        )
        return 1
    report.info("Scene check passed.")
    return 0


def record_states(
    client: Any,
    mujoco: Any,
    task: PickPlaceTask,
    states: Sequence[Any],
    *,
    episodes_per_state: int,
    fail_fast: bool,
    report: Reporter,
    vary: bool = True,
    tuning: PickPlaceTuning = PickPlaceTuning(),
    allowed_contacts: tuple[ContactAllowance, ...] = (),
) -> list[EpisodeOutcome]:
    """Record ``episodes_per_state`` attempts for each state and print one line per attempt."""
    outcomes: list[EpisodeOutcome] = []
    attempts = len(states) * episodes_per_state
    for state in states:
        for _ in range(episodes_per_state):
            outcome = record_episode(
                client,
                mujoco,
                task,
                tuning=tuning,
                state_id=state.state_id,
                vary=vary,
                log=report.debug,
                allowed_contacts=allowed_contacts,
            )
            outcomes.append(outcome)
            prefix = f"[{len(outcomes)}/{attempts}] {state.state_id}:"
            if outcome.saved:
                report.info(f"{prefix} saved ({outcome.frame_count} frames)")
                continue
            report.info(f"{prefix} failed - {FAILURE_REASONS.get(outcome.reason or '', outcome.reason)}")
            report.debug(outcome.message or "")
            if fail_fast:
                return outcomes
    return outcomes


def load_job(path: Path) -> dict[str, Any]:
    """Read a Generate batch job file and return it as parser defaults."""
    try:
        job = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise SystemExit(f"Could not read the job file {path}: {error}") from error
    if not isinstance(job, Mapping) or job.get("kind") != JOB_FILE_KIND or job.get("version") != 1:
        raise SystemExit(f"{path} is not a Generate batch job file (kind {JOB_FILE_KIND}, version 1).")
    defaults: dict[str, Any] = {}
    state_ids = job.get("stateIds")
    if state_ids is not None:
        if not isinstance(state_ids, list) or not all(isinstance(item, str) and item for item in state_ids):
            raise SystemExit(f"{path}: stateIds must be a list of state IDs.")
        defaults["states"] = list(state_ids)
    for key, name in (("episodesPerState", "episodes_per_state"), ("workers", "workers")):
        value = job.get(key)
        if value is not None:
            if not isinstance(value, int) or isinstance(value, bool) or value < 1:
                raise SystemExit(f"{path}: {key} must be a positive integer.")
            defaults[name] = value
    return defaults


def parse_arguments(argv: Sequence[str] | None = None) -> argparse.Namespace:
    """Parse the command line; a ``--job`` file supplies defaults the command line overrides."""
    parser = build_parser()
    known, _ = parser.parse_known_args(argv)
    if known.job is not None:
        parser.set_defaults(**load_job(known.job))
    return parser.parse_args(argv)


def batch_report_payload(job: Any, output: Path, *, episodes_per_state: int, state_count: int) -> dict[str, Any]:
    """The status sent to the app: counters, failed-attempt reasons, and the output directory."""
    unsaved = [
        outcome for outcome in job.outcome_summaries() if outcome["status"] not in {"recorded", "committed"}
    ]
    return {
        **job.status,
        "episodesPerState": episodes_per_state,
        "stateCount": state_count,
        "outcomes": unsaved[-BATCH_REPORT_OUTCOMES:],
        "output": str(output),
    }


def run_batch(client: Any, arguments: argparse.Namespace, report: Reporter) -> int:
    """Run the attempts in a local process pool and report progress to the app.

    Ctrl-C cancels the batch; episodes resolved before the cancel stay in the output directory.
    """
    from robotic_studio.generation.batch import (
        cpu_count,
        run_local_batch,
        seed_local_collection,
        write_raw_dataset_metadata,
    )
    from robotic_studio.generation.native_scene import NativeScene

    states = select_states(client.initial_states, arguments.states)
    if not states:
        report.info("No scene states found. Open Generate and click Generate scene first.")
        return 1
    description = client.description
    collection = description.get("collection")
    collection_id = description.get("collectionId")
    if not isinstance(collection, Mapping) or not isinstance(collection_id, str) or not collection_id:
        report.info("The app did not send its collection. Update Physical AI Scene Builder and try again.")
        return 1
    output = (arguments.output or Path("batch-datasets") / collection_id).resolve()
    workers = min(arguments.workers, cpu_count(), len(states) * arguments.episodes_per_state)
    try:
        seed_local_collection(output, collection)
    except ValueError as error:
        report.info(str(error))
        return 1
    task_prompt = arguments.task_prompt
    report.info(
        f"Recording {len(states) * arguments.episodes_per_state} attempt(s) with {workers} worker(s) "
        f"into {output}. Press Ctrl-C to cancel."
    )
    last_report = 0.0

    def on_status(job: Any) -> None:
        nonlocal last_report
        status = job.status
        now = time.monotonic()
        finished = status.get("status") != "running"
        if not finished and now - last_report < BATCH_REPORT_INTERVAL_SECONDS:
            return
        last_report = now
        report.info(
            f"Batch progress: {status.get('resolved', 0)}/{status.get('total', 0)} resolved, "
            f"{status.get('committed', 0)} saved, {status.get('failed', 0)} failed, "
            f"{float(status.get('framesPerSecond') or 0.0):.0f} frames/s"
        )
        try:
            client.report_batch(
                batch_report_payload(
                    job, output, episodes_per_state=arguments.episodes_per_state, state_count=len(states)
                )
            )
        except Exception as error:  # noqa: BLE001 - the batch keeps running if the app is unreachable.
            report.debug(f"Could not report progress to the app: {error}")

    scene = NativeScene.compile(client.scene_bundle)
    try:
        result = run_local_batch(
            scene,
            client.profile,
            output,
            collection_id=collection_id,
            state_ids=[state.state_id for state in states],
            episodes_per_state=arguments.episodes_per_state,
            workers=workers,
            task_prompt=task_prompt,
            allowed_contacts=tuple(arguments.allow_contact),
            on_status=on_status,
        )
    except (RuntimeError, ValueError) as error:
        report.info(f"Batch error: {error}")
        return 1
    write_raw_dataset_metadata(output, client.profile)
    status = {key: value for key, value in result.items() if key not in {"plan", "outcomes", "committedEpisodes"}}
    failures = status.get("failuresByReason") or {}
    for reason, count in sorted(failures.items(), key=lambda item: -item[1]):
        report.info(f"  {count} x {FAILURE_REASONS.get(reason, reason)}")
    if status.get("skipped"):
        report.info(f"  {status['skipped']} attempt(s) skipped (not run).")
    if status.get("error"):
        report.info(f"Batch error: {status['error']}")
    report.info(f"Batch {status.get('status', 'unknown')}.")
    report.info(
        f"Episodes are in {output / 'dataset'}. Convert them for training with: "
        f"convert_to_lerobot.py --input {output / 'dataset'}"
    )
    if arguments.report:
        payload = {
            "version": 2,
            "controlMode": "physics-only",
            "output": str(output),
            "batch": status,
            "outcomes": result.get("outcomes", []),
        }
        arguments.report.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
        report.info(f"Report written to {arguments.report}.")
    return 0 if status.get("status") == "completed" else 1


def main(argv: Sequence[str] | None = None) -> int:
    arguments = parse_arguments(argv)
    if not arguments.check and not (arguments.task_prompt or "").strip():
        raise SystemExit('--task-prompt is required, e.g. --task-prompt "Put the yellow block into the box".')
    if arguments.episodes_per_state < 1:
        raise SystemExit("--episodes-per-state must be at least 1.")
    if arguments.no_variation and arguments.episodes_per_state > 1:
        raise SystemExit(
            "--no-variation records identical copies of each state; use one episode per state or "
            "keep variation on."
        )
    report = Reporter(verbose=arguments.verbose)
    if arguments.workers is not None:
        if arguments.workers < 1:
            raise SystemExit("--workers must be at least 1.")
        if (
            arguments.check
            or arguments.no_variation
            or arguments.no_return_to_start
            or arguments.home_pose is not None
        ):
            raise SystemExit(
                "--workers cannot be combined with --check, --no-variation, "
                "--no-return-to-start, or --home-pose."
            )
        client = connect(arguments, default_scene_bundle=Path(__file__).resolve().parent.parent / "scene.mujoco-scene")
        try:
            return run_batch(client, arguments, report)
        finally:
            client.close()
    mujoco = require_mujoco()
    client = connect(arguments, default_scene_bundle=Path(__file__).resolve().parent.parent / "scene.mujoco-scene")
    client.task_prompt = arguments.task_prompt
    try:
        task = PickPlaceTask.for_session(
            client, source_body=arguments.source_body, container_body=arguments.container_body
        )
        states = select_states(client.initial_states, arguments.states)
        if not states:
            report.info("No scene states found. Open Generate and click Generate scene first.")
            return 1

        allowed_contacts = tuple(arguments.allow_contact)
        issues = check_scene(client, mujoco, task, allowed_contacts=allowed_contacts)
        for issue in issues:
            report.info(str(issue))
        if any(issue.level == "error" for issue in issues):
            report.info("Fix the errors above and run again.")
            return 1
        if arguments.check:
            return run_checks(
                client,
                mujoco,
                task,
                states,
                report,
                allowed_contacts=allowed_contacts,
                report_path=arguments.report,
            )

        preflight: dict[str, SceneIssue | None] = {}
        skipped: dict[str, SceneIssue] = {}
        if arguments.preflight != "off":
            report.info(f"Checking {len(states)} scene state(s) before recording...")
            preflight = preflight_states(
                client, mujoco, task, states, report, allowed_contacts=allowed_contacts
            )
            problems = {state_id: issue for state_id, issue in preflight.items() if issue is not None}
            if problems and arguments.preflight == "exclude":
                skipped = problems
                states = tuple(state for state in states if state.state_id not in skipped)
                report.info(f"Skipping {len(skipped)} state(s) that failed the check.")
            elif problems:
                report.info(
                    f"{len(problems)} state(s) failed the check and will likely fail; recording them "
                    "anyway (use --preflight exclude to skip them)."
                )
        if not states:
            for line in summarize([], skipped):
                report.info(line)
            if arguments.report:
                write_report(arguments.report, [], preflight, list(skipped))
            report.info("No state passed the check; nothing was recorded.")
            return 1

        warning = few_states_warning(len(states))
        if warning:
            report.info(warning)
        attempts = len(states) * arguments.episodes_per_state
        report.info(
            f"Recording {attempts} attempt(s): {len(states)} scene state(s) x "
            f"{arguments.episodes_per_state}, moving '{task.source_body}' into '{task.container_body}'."
        )
        outcomes = record_states(
            client,
            mujoco,
            task,
            states,
            episodes_per_state=arguments.episodes_per_state,
            fail_fast=arguments.fail_fast,
            report=report,
            vary=not arguments.no_variation,
            tuning=PickPlaceTuning(
                return_to_start=not arguments.no_return_to_start,
                home_pose=arguments.home_pose or DEFAULT_HOME_POSE,
            ),
            allowed_contacts=allowed_contacts,
        )
        for line in summarize(outcomes, skipped):
            report.info(line)
        if arguments.report:
            write_report(arguments.report, outcomes, preflight, list(skipped))
            report.info(f"Report written to {arguments.report}.")
        if any(outcome.saved for outcome in outcomes):
            report.info("Review episodes in Generate > Streaming mode, then download the raw dataset.")
        return exit_status(outcomes, skipped=len(skipped), strict=arguments.strict)
    finally:
        client.close()


def exit_status(outcomes: Sequence[EpisodeOutcome], *, skipped: int = 0, strict: bool = False) -> int:
    """0 when the run produced data: any saved episode (best effort), or all of them (strict)."""
    saved = sum(outcome.saved for outcome in outcomes)
    if strict:
        return 0 if outcomes and saved == len(outcomes) and not skipped else 1
    return 0 if saved else 1


if __name__ == "__main__":
    raise SystemExit(main())
