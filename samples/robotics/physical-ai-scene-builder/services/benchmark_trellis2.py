# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0
"""Per-stage timing of the TRELLIS.2 image-to-3D pipeline, with the device each stage ran on.

Run from the physical-ai-scene-builder root, in the TRELLIS.2 environment:

    uv run --locked --project services/trellis2-runtime python services/benchmark_trellis2.py IMAGE.png

Stage times are exclusive (a stage's time excludes the stages nested inside it) and the GPU is
synchronized at every boundary, so the rows add up to the wall time. "Runs on" is observed: it
records the device holding the weights of every torch module that executed inside the stage.

The native sub-stage table needs a postprocessor built from the current sources; rebuild with:

    cmake --build services/trellis2-runtime/trellis.cpp/build-xpu-postprocess --target trellis-xpu-postprocess

The native postprocess runs on the Intel GPU through services/cumesh-sycl (built by setup.sh) and falls back to the
CPU when libcumesh_sycl.so or a GPU is missing. Its stages are labelled "gpu (SYCL)" when the library loaded; they
still include small host steps (mesh cleanup chain, hole-loop walk, PNG encode). Pass --native-cpu to time the CPU
path for comparison.
"""

import argparse
import contextlib
import functools
import glob
import itertools
import json
import os
import re
import shutil
import statistics
import subprocess  # nosec B404
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / "services" / "trellis2-runtime"
PIPELINE_TYPES = ("512", "1024", "1024_cascade", "1536_cascade")
NATIVE_BINARY = "trellis-xpu-postprocess"
NATIVE_PROFILES = ("main", "simulation")


class Recorder:
    """Records exclusive stage times; nested stages are subtracted from their parent."""

    def __init__(self, sync):
        self.sync = sync
        self.stack = []
        self.events = []  # (name, exclusive seconds, set of devices)
        self.phases = []  # (label, seconds) inside the native stages; not additive to events
        self.native_backend = "cpu"  # "cpu", or the GPU name the SYCL postprocess backend loaded on
    @contextlib.contextmanager
    def stage(self, name):
        self.sync()
        frame = {"name": name, "start": time.perf_counter(), "child": 0.0, "devices": set()}
        self.stack.append(frame)
        try:
            yield frame
        finally:
            self.sync()
            elapsed = time.perf_counter() - frame["start"]
            self.stack.pop()
            if self.stack:
                self.stack[-1]["child"] += elapsed
            self.events.append((frame["name"], elapsed - frame["child"], frame["devices"]))

    def wrap(self, name, fn):
        @functools.wraps(fn)
        def wrapper(*args, **kwargs):
            label = name(*args, **kwargs) if callable(name) else name
            with self.stage(label):
                return fn(*args, **kwargs)

        return wrapper


def detect_gpu_kind(torch, device, override):
    """Returns (kind, device name, reason); kind is cpu, igpu or gpu."""
    if device.type == "cpu":
        return "cpu", "CPU", "CPU device"
    getter = torch.cuda if device.type == "cuda" else torch.xpu
    props = getter.get_device_properties(device)
    if override:
        return override, props.name, "--gpu-kind"
    if device.type == "cuda":
        return "gpu", props.name, "CUDA device"

    # Intel iGPUs sit on PCI bus 0 (0000:00:02.0); discrete cards sit behind a bridge.
    intel = []
    for node in glob.glob("/sys/class/drm/card[0-9]*/device"):
        try:
            if Path(node, "vendor").read_text().strip() == "0x8086":
                intel.append((Path(node).resolve().name, int(Path(node, "device").read_text(), 16)))
        except (OSError, ValueError):
            continue
    device_id = getattr(props, "device_id", None)
    match = [entry for entry in intel if entry[1] == device_id] or (intel if len(intel) == 1 else [])
    if len(match) == 1:
        address = match[0][0]
        return ("igpu" if address.startswith("0000:00:") else "gpu"), props.name, f"PCI {address}"
    discrete = re.search(r"\b[AB]\d{3}\b|\bPro\b|\bMax\b|\bFlex\b", props.name)
    return ("gpu" if discrete else "igpu"), props.name, "name heuristic (use --gpu-kind to override)"


def install_instrumentation(torch, rec, pipeline):
    def note_device(module, _args):
        if rec.stack:
            tensor = next(
                itertools.chain(module.parameters(recurse=False), module.buffers(recurse=False)), None
            )
            if tensor is not None:
                rec.stack[-1]["devices"].add(tensor.device.type)

    torch.nn.modules.module.register_module_forward_pre_hook(note_device)

    def tracked_move(fn):
        @functools.wraps(fn)
        def wrapper(self, *args, **kwargs):
            if not rec.stack:
                return fn(self, *args, **kwargs)
            with rec.stage("weights CPU<->GPU move (low_vram)") as frame:
                frame["devices"].add("copy")
                return fn(self, *args, **kwargs)

        return wrapper

    for attribute in ("to", "cpu"):
        setattr(torch.nn.Module, attribute, tracked_move(getattr(torch.nn.Module, attribute)))

    pipeline.preprocess_image = rec.wrap("preprocess + background removal", pipeline.preprocess_image)
    pipeline.get_cond = rec.wrap(
        lambda _image, resolution, *a, **k: f"DINOv3 conditioning @{resolution}", pipeline.get_cond
    )
    for name, label in (
        ("sample_sparse_structure", "sparse structure: sample + decode (other)"),
        ("sample_shape_slat", "shape SLat sample (other)"),
        ("sample_shape_slat_cascade", "shape SLat cascade (other)"),
        ("sample_tex_slat", "texture SLat sample (other)"),
        ("decode_shape_slat", "shape SLat decode (mesh extraction)"),
        ("decode_tex_slat", "texture SLat decode"),
        ("decode_latent", "decode latent (other)"),
    ):
        setattr(pipeline, name, rec.wrap(label, getattr(pipeline, name)))

    for sampler in (
        pipeline.sparse_structure_sampler,
        pipeline.shape_slat_sampler,
        pipeline.tex_slat_sampler,
    ):
        sampler.sample = rec.wrap(
            lambda *a, tqdm_desc="sampler", **k: f"flow sampling: {tqdm_desc}", sampler.sample
        )
    decoder = pipeline.models["shape_slat_decoder"]
    decoder.upsample = rec.wrap("cascade upsample (shape decoder)", decoder.upsample)

    from trellis2.utils import glb_utils

    class SubprocessShim:
        """Times the native postprocessor and splits it by the stage times it prints."""

        def __getattr__(self, name):
            return getattr(subprocess, name)

        def run(self, command, **kwargs):
            if Path(str(command[0])).name != NATIVE_BINARY:
                return subprocess.run(command, **kwargs)  # nosec B603
            with rec.stage("native postprocess (process overhead)") as frame:
                frame["devices"].add("cpu")
                result = subprocess.run(  # nosec B603
                    command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, **kwargs
                )
            parsed = []
            pending = []
            for line in result.stdout.splitlines():
                phase = re.match(r"^\s*\[phase\]\s+(.+?):\s+(\d+(?:\.\d+)?)s\s*$", line)
                if phase:
                    label, seconds = phase.group(1), float(phase.group(2))
                    if label.split(" ", 1)[0] in NATIVE_PROFILES:
                        # uv_bake phases carry no profile; they precede the profile's own lines.
                        profile = label.split(" ", 1)[0]
                        rec.phases.extend((f"{profile} {name}", value) for name, value in pending)
                        pending = []
                        rec.phases.append((label, seconds))
                    else:
                        pending.append((label, seconds))
                    continue
                timing = re.match(r"^(.*?)\s*\((\d+(?:\.\d+)?)s\)\s*$", line)
                phrase = timing and re.match(r"[A-Za-z][A-Za-z ]*", timing.group(1))
                if phrase:
                    parsed.append((f"native: {phrase.group().strip()}", float(timing.group(2))))
            rec.phases.extend(pending)
            if not rec.phases:
                print("warning: no [phase] lines from the native binary; rebuild it (see module docstring)", file=sys.stderr)
            backend = re.search(r"\[gpu\] SYCL backend on (.+?) \(", result.stdout)
            rec.native_backend = backend.group(1) if backend else "cpu"
            native_devices = {"sycl"} if backend else {"cpu"}
            name, seconds, devices = rec.events[-1]
            rec.events[-1] = (name, max(0.0, seconds - sum(value for _, value in parsed)), devices)
            rec.events.extend((label, value, native_devices) for label, value in parsed)
            return result

    glb_utils.subprocess = SubprocessShim()
    return glb_utils.export_mesh_with_voxel_to_glb


def downstream_stages(rec, glb, work):
    """Times the two CPU conversion processes the web app runs after TRELLIS.2."""
    uv = os.environ.get("ROBOTIC_STUDIO_UV", "").strip() or "uv"
    glb2obj_dir = ROOT / "services" / "glb2obj"
    integrations = ROOT / "integrations" / "python"
    glb2obj_python = os.environ.get("ROBOTIC_STUDIO_GLB2OBJ_PYTHON", "").strip()
    glb2obj = [glb2obj_python] if glb2obj_python else [uv, "run", "--project", str(glb2obj_dir), "--frozen", "python"]
    obj2mjcf_command = os.environ.get("ROBOTIC_STUDIO_OBJ2MJCF", "").strip()
    obj2mjcf = (
        [obj2mjcf_command]
        if obj2mjcf_command
        else [uv, "run", "--project", str(integrations), "--extra", "obj2mjcf", "--frozen",
              "python", "-m", "robotic_studio.obj2mjcf"]
    )
    source = work / "source.glb"
    shutil.copy(glb, source)
    steps = (
        ("glb2obj (separate process)",
         [*glb2obj, str(glb2obj_dir / "convert.py"), str(source), str(work / "model.obj"), "--simulation-ready"],
         glb2obj_dir),
        ("obj2mjcf + CoACD (separate process)",
         [*obj2mjcf, "--obj-dir", str(work), "--save-mjcf", "--overwrite",
          "--decompose", "--coacd-args.max-convex-hull", "8"],
         integrations),
    )
    for label, command, cwd in steps:
        with rec.stage(label) as frame:
            frame["devices"].add("cpu")
            subprocess.run(command, cwd=cwd, check=True, capture_output=True)  # nosec B603


def collapse(events):
    stages = {}
    for name, seconds, devices in events:
        entry = stages.setdefault(name, {"seconds": 0.0, "count": 0, "devices": set()})
        entry["seconds"] += seconds
        entry["count"] += 1
        entry["devices"] |= devices
    return stages


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("image", type=Path)
    parser.add_argument("--pipeline-types", nargs="+", choices=PIPELINE_TYPES, default=["512", "1024", "1024_cascade"])
    parser.add_argument("--runs", type=int, default=3, help="timed runs per pipeline type")
    parser.add_argument("--warmup", type=int, default=1, help="untimed runs per pipeline type")
    parser.add_argument("--device", choices=("auto", "xpu", "cuda", "cpu"), default=os.environ.get("TRELLIS_DEVICE", "auto"))
    parser.add_argument("--gpu-kind", choices=("igpu", "gpu"), help="override iGPU/dGPU detection")
    parser.add_argument("--downstream", action="store_true", help="also time glb2obj and obj2mjcf")
    parser.add_argument("--native-cpu", action="store_true", help="run the native postprocess on the CPU (TRELLIS_GPU=0)")
    parser.add_argument("--json", type=Path, help="write results to this file")
    args = parser.parse_args()
    if args.runs < 1 or args.warmup < 0:
        parser.error("--runs must be at least 1 and --warmup at least 0")

    # Must match trellis2_api.py and be set before trellis2 is imported.
    os.environ["TRELLIS_DEVICE"] = args.device
    if args.native_cpu:
        os.environ["TRELLIS_GPU"] = "0"
    for key, value in {
        "OPENCV_IO_ENABLE_OPENEXR": "1",
        "SPARSE_CONV_BACKEND": "none",
        "ATTN_BACKEND": "sdpa",
        "SPARSE_ATTN_BACKEND": "sdpa",
        "TRELLIS_REMBG_MODEL": "ZhengPeng7/BiRefNet",
    }.items():
        os.environ.setdefault(key, value)
    sys.path[:0] = [str(RUNTIME), str(RUNTIME / "o-voxel")]

    import torch
    from PIL import Image
    from trellis2.pipelines import Trellis2ImageTo3DPipeline
    from trellis2.utils.device import resolve_device

    device = resolve_device()
    if device.type == "cuda":
        sync = torch.cuda.synchronize
    elif device.type == "xpu":
        sync = torch.xpu.synchronize
    else:
        sync = lambda: None  # noqa: E731
    kind, device_name, reason = detect_gpu_kind(torch, device, args.gpu_kind)
    print(f"torch {torch.__version__} | device {device} = {kind} ({device_name}; {reason})")
    print(f"host CPUs {os.cpu_count()} | conv {os.environ['SPARSE_CONV_BACKEND']} | attention {os.environ['SPARSE_ATTN_BACKEND']}")

    started = time.perf_counter()
    pipeline = Trellis2ImageTo3DPipeline.from_pretrained(os.environ.get("TRELLIS_MODEL", "microsoft/TRELLIS.2-4B"))
    pipeline.to(device)
    print(f"model load: {time.perf_counter() - started:.1f}s (low_vram={pipeline.low_vram}; not part of the stage tables)")

    rec = Recorder(sync)
    export_glb = install_instrumentation(torch, rec, pipeline)

    with Image.open(args.image) as decoded:
        decoded.load()
        image = decoded.copy()

    def device_label(devices):
        names = {"copy": "cpu<->gpu copy" if kind != "cpu" else "copy", "sycl": "gpu (SYCL)"}
        labels = sorted(names.get(item, kind if item in ("xpu", "cuda") else item) for item in devices)
        return "+".join(labels) or "-"

    def run_once(pipeline_type):
        rec.events.clear()
        rec.phases.clear()
        with tempfile.TemporaryDirectory(prefix="trellis2-bench-") as directory:
            work = Path(directory)
            sync()
            started = time.perf_counter()
            with rec.stage("run: other / untracked"):
                with torch.inference_mode():
                    mesh = pipeline.run(image, pipeline_type=pipeline_type)[0]
            with rec.stage("export: GPU->host copy + POST dump") as frame:
                frame["devices"].add("copy")
                with torch.inference_mode():
                    export_glb(mesh, work / "source.glb", simulation_output_path=work / "simulation.glb")
            if args.downstream:
                downstream_stages(rec, work / "simulation.glb", work)
            sync()
            phases = {}
            for label, seconds in rec.phases:
                phases[label] = phases.get(label, 0.0) + seconds
            return time.perf_counter() - started, collapse(rec.events), phases

    report = {}
    for pipeline_type in args.pipeline_types:
        for index in range(args.warmup):
            print(f"[{pipeline_type}] warm-up {index + 1}/{args.warmup} ...", flush=True)
            run_once(pipeline_type)
        runs = []
        for index in range(args.runs):
            wall, stages, phases = run_once(pipeline_type)
            runs.append((wall, stages, phases))
            print(f"[{pipeline_type}] run {index + 1}/{args.runs}: {wall:.1f}s", flush=True)

        order = list(runs[-1][1])
        median_wall = statistics.median(run[0] for run in runs)
        rows = []
        for name in order:
            samples = [run[1][name]["seconds"] for run in runs if name in run[1]]
            devices = set().union(*(run[1][name]["devices"] for run in runs if name in run[1]))
            rows.append({
                "stage": name,
                "runs_on": device_label(devices),
                "calls": runs[-1][1][name]["count"],
                "median_s": statistics.median(samples),
            })
        phase_rows = [
            {"phase": label, "median_s": statistics.median(run[2][label] for run in runs if label in run[2])}
            for label in runs[-1][2]
        ]
        report[pipeline_type] = {
            "median_wall_s": median_wall,
            "stages": rows,
            "native_phases": phase_rows,
            "wall_s": [run[0] for run in runs],
        }

        print(f"\n== {pipeline_type}: median of {args.runs} runs, wall {median_wall:.2f}s ==")
        print(f"native postprocess backend: {rec.native_backend}")
        width = max(len(row["stage"]) for row in rows)
        print(f"{'stage':<{width}}  {'runs on':<16} {'calls':>5} {'seconds':>9} {'%':>6}")
        for row in rows:
            print(f"{row['stage']:<{width}}  {row['runs_on']:<16} {row['calls']:>5} {row['median_s']:>9.2f} {100 * row['median_s'] / median_wall:>5.1f}%")
        by_device = {}
        for row in rows:
            by_device[row["runs_on"]] = by_device.get(row["runs_on"], 0.0) + row["median_s"]
        print("by device: " + ", ".join(f"{key} {value:.1f}s" for key, value in sorted(by_device.items(), key=lambda item: -item[1])) + "\n")

        if phase_rows:
            print("-- native sub-stages inside 'Simplified mesh' and 'Baked' (already counted above; % of wall) --")
            phase_width = max(len(row["phase"]) for row in phase_rows)
            for row in phase_rows:
                print(f"{row['phase']:<{phase_width}}  {row['median_s']:>9.2f} {100 * row['median_s'] / median_wall:>5.1f}%")
            print()

    if args.json:
        args.json.write_text(json.dumps(
            {"device": str(device), "kind": kind, "device_name": device_name, "native_backend": rec.native_backend,
             "results": report}, indent=2
        ))


if __name__ == "__main__":
    main()

