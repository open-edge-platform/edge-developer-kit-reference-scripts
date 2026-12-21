# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""Evaluate a LeRobot-native ACT checkpoint in Physical AI Scene Builder.

ACT is not language-conditioned, so no --task is needed. Open the scene in
Physical AI Scene Builder first, then run this script. When prompted, click Start streaming
in Evaluate > External control.

Each run evaluates --episodes seeded episodes (seeds --seed-start, +1, ...), prints one line per
episode, then the success rate and the range its true value likely falls in (fewer episodes give
a wider range), and writes a JSON run record to --run-dir. Enter q + Enter or press Ctrl+C to
stop; the record is still written.

To evaluate without the browser, add --local --scene-bundle SCENE --profile PROFILE; with --local,
--num-envs N runs N simulated environments in parallel.

ACT predicts 100 actions at a time; by default the script re-plans from the cameras after the first
10 (--action-steps). --temporal-ensemble 0.01 re-plans at every step instead (slower).

--checkpoint also accepts a package from lerobot_convert_act_to_openvino.py; then the network runs
as OpenVINO IR (--openvino-device, --openvino-precision) and everything else is unchanged, so the
two runs compare fairly.

    uv run --extra lerobot python lerobot_evaluate_act.py \
        --checkpoint outputs/train/act/checkpoints/last/pretrained_model \
        --episodes 10
"""

from __future__ import annotations

import argparse
from pathlib import Path

from robotic_studio.evaluation_report import (
    add_evaluation_arguments,
    evaluation_environment,
    lerobot_checkpoint_files,
    run_policy_evaluation,
)
from robotic_studio.lerobot_policy import LeRobotRunner
from robotic_studio.lerobot_openvino import is_openvino_package
from robotic_studio.physicalai_openvino import add_action_execution_arguments

# ACT predicts 100 actions (3.3 s) at a time. Re-planning from the cameras every 10 lets it correct a
# slightly-off grasp; running whole chunks blind roughly halved the success rate in our tests.
ACT_ACTION_STEPS = 10


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--checkpoint",
        required=True,
        help="LeRobot pretrained_model directory, or an OpenVINO package from lerobot_convert_act_to_openvino.py.",
    )
    parser.add_argument("--device", default="auto", help="Torch device, e.g. auto, cpu, cuda.")
    parser.add_argument("--openvino-device", default="CPU", help="OpenVINO device for a package: CPU, GPU, NPU.")
    parser.add_argument(
        "--openvino-precision",
        default="f32",
        choices=("f32", "f16", "bf16", "default"),
        help="Inference precision for a package (f32 matches PyTorch; default lets OpenVINO choose).",
    )
    add_action_execution_arguments(parser, default_action_steps=ACT_ACTION_STEPS)
    add_evaluation_arguments(parser)
    args = parser.parse_args()
    if args.temporal_ensemble is not None:
        args.action_steps = None  # the two are alternatives; drop the default

    if is_openvino_package(args.checkpoint):
        from robotic_studio.lerobot_openvino import OpenVINOLeRobotRunner

        runner = OpenVINOLeRobotRunner(
            args.checkpoint,
            action_steps=args.action_steps,
            temporal_ensemble=args.temporal_ensemble,
            openvino_device=args.openvino_device,
            openvino_precision=args.openvino_precision,
        )
        framework = "lerobot-openvino"
    else:
        runner = LeRobotRunner(
            args.checkpoint,
            device=args.device,
            action_steps=args.action_steps,
            temporal_ensemble=args.temporal_ensemble,
        )
        framework = "lerobot"
    checkpoint = Path(args.checkpoint).resolve()
    task = None
    with evaluation_environment(args) as environment:
        run_policy_evaluation(
            runner,
            environment,
            args,
            policy={
                "framework": framework,
                "checkpoint": str(checkpoint),
                "task": task,
                **runner.describe_action_execution(),
            },
            checkpoint_files=lerobot_checkpoint_files(checkpoint),
            checkpoint_root=checkpoint,
            task=task,
        )


if __name__ == "__main__":
    main()
