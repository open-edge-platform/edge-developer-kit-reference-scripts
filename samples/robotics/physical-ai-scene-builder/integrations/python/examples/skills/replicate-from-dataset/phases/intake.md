<!--
Copyright (C) 2026 Intel Corporation
SPDX-License-Identifier: Apache-2.0
-->

# Phase: intake

Find out what you need before building anything. Change nothing in the scene in this phase.

## Read what the recordings already say

- `list_datasets`. If it is empty, ask the user to share the recordings: **MCP > Share
  recording**, a zip of each LeRobot v3 dataset folder (up to 3 at a time). Older datasets (v2.1)
  must be converted with LeRobot's conversion script first.
- For each dataset note the `fps`, `robotType`, cameras (`key`, `name`, `width`, `height`), the
  joint names in `state` and `action`, and the episodes with their tasks and lengths.
- `get_dataset_frame` at `time` 0 of one episode with all cameras, and once near the middle, to
  see the table, the robots, and the objects. `get_dataset_state` at `frame` 0 shows how the arm
  started and how far each joint moves (`stateRange`).
- `list_robots` for a catalog robot matching `robotType` (any robot is fine; several arms in one
  recording show as name prefixes such as `left_` and `right_`).

## Ask the user, in one message

Ask only what the recordings cannot answer, and propose defaults they can accept:

1. **Task**: confirm the task in one sentence, and how to tell it succeeded (for example "the cap
   sits on the pen", "the cube is in the bowl"). You will turn this into success predicates.
2. **Episodes**: which to build and calibrate from, and which to keep aside to validate (propose
   about 80% / 20%; with one episode there is nothing held out, say so).
3. **Robots**: which catalog robot matches each recorded arm, and for several arms which prefix is
   which. Whether the joint units are LeRobot's default normalized values or degrees
   (`use_degrees`), if `stateRange` does not make it obvious.
4. **Table**: size and height, if not already in the scene.
5. **Objects**: for each task object, its size, mass, and material if they know them. Say which
   values you would otherwise estimate from the frames.
6. **Targets**: propose the defaults (joint RMSE 2 degrees, success in 80% of episodes, `edgeF1`
   0.5) and ask whether those are good enough for them.

Then read `get_skill` phase `facts`.
