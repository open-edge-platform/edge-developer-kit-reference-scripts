# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""Convert a LeRobot ACT checkpoint (lerobot_train_act.sh) into an OpenVINO IR package.

No retraining: the trained weights are loaded with LeRobot's own ACTPolicy and only the network is
converted. LeRobot's normalization and action chunking stay as they are, so evaluating the package
with lerobot_evaluate_act.py differs from the PyTorch run only in how the network executes.

Before writing the package the script runs PyTorch and OpenVINO (CPU, FP32) on the same fixed
inputs and refuses the export if any action differs by more than --tolerance (normalized units,
default 1e-3). --int8 compresses the weights and reports the difference without failing.

    uv run --locked --extra openvino python lerobot_convert_act_to_openvino.py \
        --checkpoint outputs/train/act/checkpoints/last/pretrained_model

The package goes to checkpoints/last/openvino/ unless --output is given. Pi0.5 is not supported.
"""

from __future__ import annotations

from robotic_studio.lerobot_openvino import main

if __name__ == "__main__":
    raise SystemExit(main())
