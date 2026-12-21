<!--
Copyright (C) 2026 Intel Corporation
SPDX-License-Identifier: Apache-2.0
-->

# Physical AI Scene Builder Evaluation

## Description

The evaluation examples run on your machine, next to your trained checkpoint. They connect to the
native simulation in Physical AI Scene Builder; your checkpoint and its dependencies stay on your
machine. There is one script for each framework and model type:

| Checkpoint type      | Pi0.5 script                  | ACT script                   |
| -------------------- | ----------------------------- | ---------------------------- |
| Physical AI OpenVINO | `physicalai_evaluate_pi05.py` | `physicalai_evaluate_act.py` |
| LeRobot-native       | `lerobot_evaluate_pi05.py`    | `lerobot_evaluate_act.py`    |

## Before You Start

1. Open the scene in Physical AI Scene Builder and go to **Simulate > External control**.
2. Turn on **Stream to external app**. This starts the native worker that runs the scene physics.
   Keep streaming on while evaluating; the script connects to this worker.
3. Extract the full evaluation archive next to your checkpoint and keep its files together. Run
   commands from the extracted archive root. The project requires Linux x86-64, Python 3.12 to 3.14 (uv picks 3.13), and `uv`.
4. For a server on another LAN machine, use its app address with `--studio-url`. The SDK relays
   commands and camera observations through the app port, so no native worker ports need to be
   opened. The app has no user authentication; use only a trusted LAN.

## Convert a Physical AI Checkpoint

Physical AI training (`physicalai_train_act.sh` / `physicalai_train_pi05.sh` in the training
download) writes Lightning checkpoints (`.ckpt`), not OpenVINO packages. Install the `openvino`
extra, then convert a checkpoint:

```sh
uv run --locked python physicalai_convert_to_openvino.py --checkpoint /path/to/experiments/lightning_logs/version_0/checkpoints/last.ckpt
```

The script detects ACT or Pi0.5, writes the package to
`version_0/openvino/<checkpoint name>/` (for `last.ckpt`, the name of the epoch it points to), and
prints the evaluation command to run next. `--checkpoint` also accepts a `version_N` directory or
the training folder itself, which selects the newest run's `last.ckpt`.

| Option               | Meaning                                                                   |
| -------------------- | ------------------------------------------------------------------------- |
| `--output DIR`       | Write the package somewhere else.                                         |
| `--policy act\|pi05` | Name the policy instead of detecting it.                                  |
| `--int8`             | INT8 weights: smaller, faster on CPU. Compare its success rate with FP16. |
| `--overwrite`        | Replace an existing package at the output path.                           |

Conversion runs on the CPU. ACT takes seconds. Pi0.5 takes about 10 minutes and around 50 GB of
RAM, writes a package of about 6 GB, and downloads the PaliGemma tokenizer
(`google/paligemma-3b-pt-224`) from Hugging Face on first use. That model is gated: accept its
license on Hugging Face and run `hf auth login` first.

A checkpoint from a training download made before Physical AI 0.2 can fail with a message that its
weights do not match. Export it in that download's own environment instead:
`uv run --locked physicalai export --policy physicalai.policies.ACT --ckpt_path <ckpt> --backend openvino --output_dir <dir>`
(`physicalai.policies.Pi05` for Pi0.5).

## Convert a LeRobot ACT Checkpoint

A LeRobot ACT checkpoint (`pretrained_model/` from `lerobot_train_act.sh`) converts to OpenVINO IR
without retraining. The script loads it with LeRobot's own `ACTPolicy` and converts only the
network. LeRobot's normalization and action chunking are kept, so the package runs through
`lerobot_evaluate_act.py` like the original checkpoint:

```sh
uv sync --locked --extra openvino
uv run --locked python lerobot_convert_act_to_openvino.py --checkpoint /path/to/checkpoints/last/pretrained_model
uv run --locked python lerobot_evaluate_act.py --checkpoint /path/to/checkpoints/last/openvino --episodes 10
```

Before writing the package, the script runs PyTorch and OpenVINO (CPU, FP32) on the same fixed
inputs, with batch sizes 1 and 2. It refuses the export if any predicted action differs by more
than `--tolerance` (default `1e-3`, in normalized units: dataset standard deviations). The result
is stored in the package's `openvino_act.json` with the checkpoint's hash and the library versions.

| Option          | Meaning                                                                         |
| --------------- | ------------------------------------------------------------------------------- |
| `--output DIR`  | Write the package somewhere else (default: `openvino/` next to the checkpoint). |
| `--int8`        | INT8 weights. The difference is reported, not enforced; compare success rates.  |
| `--tolerance X` | Largest allowed difference.                                                     |
| `--overwrite`   | Replace an existing package at the output path.                                 |

When evaluating a package, `--openvino-device CPU|GPU|NPU` picks the device and
`--openvino-precision f32|f16|bf16|default` the inference precision (default `f32`, the precision
that was checked). Use the same seeds, `--action-steps`, and camera resolution as the PyTorch run
to compare success rates fairly; the run record stores the framework, device, precision, and
weights. Pi0.5 is not supported (text tokenization and flow-matching steps need their own export).

## Quick Start

From the extracted archive root, install the extra for your checkpoint format. Install only the
extra you need:

```sh
uv sync --locked --extra openvino
```

For a LeRobot-native checkpoint, use this instead:

```sh
uv sync --locked --extra lerobot
```

Then run the script matching your checkpoint. Pi0.5 requires `--task`; ACT does not:

```sh
# Physical AI OpenVINO Pi0.5
uv run --locked python physicalai_evaluate_pi05.py --package /path/to/pi05_openvino --task "pick up the cube" --episodes 10

# Physical AI OpenVINO ACT
uv run --locked python physicalai_evaluate_act.py --package /path/to/act_openvino --episodes 10

# LeRobot Pi0.5
uv run --locked python lerobot_evaluate_pi05.py --checkpoint /path/to/pretrained_model --task "pick up the cube" --episodes 10

# LeRobot ACT
uv run --locked python lerobot_evaluate_act.py --checkpoint /path/to/pretrained_model --episodes 10
```

Episodes are scored only when the scene streams with a task. Before **Stream to external app**,
open **Simulate > Task**, turn on **Score episodes**, and choose the object and the target. Without
a task the scripts stop before the first episode and say so; add `--unscored` to run anyway and
just watch the policy.

ACT predicts 100 actions (about 3 seconds) at a time. Both ACT scripts use the first
10, then look at the cameras again and predicts a fresh chunk, so the arm can correct a grasp that
starts slightly off. `--temporal-ensemble 0.01` re-plans at every step and blends the overlapping
predictions (slower); `--action-steps 100` runs each whole chunk without looking.

Add `--help` to an example for its options. The `robotic-studio-physicalai-openvino-eval` and
`robotic-studio-lerobot-eval` commands provide the same evaluations with additional options.

## File Structure

```text
evaluation-example/
├── README.md                         # Setup and evaluation guide
├── pyproject.toml                    # Project dependencies and CLI entry points
├── uv.lock                           # Locked dependency versions
├── physicalai_evaluate_pi05.py       # Evaluate a Physical AI Pi0.5 OpenVINO package
├── physicalai_evaluate_act.py        # Evaluate a Physical AI ACT OpenVINO package
├── physicalai_convert_to_openvino.py # Convert a Physical AI training checkpoint
├── lerobot_evaluate_pi05.py          # Evaluate a LeRobot Pi0.5 checkpoint
├── lerobot_evaluate_act.py           # Evaluate a LeRobot ACT checkpoint or its OpenVINO package
├── lerobot_convert_act_to_openvino.py # Convert a LeRobot ACT checkpoint to OpenVINO IR
└── robotic_studio/                   # Python SDK and evaluation helpers
```
