<!--
Copyright (C) 2026 Intel Corporation
SPDX-License-Identifier: Apache-2.0
-->

# Phase: facts

Write down everything the build and calibration will rely on, and have the user confirm it.

## Collect

- From the frames at `time` 0 (the start layout; never place objects from a later frame, since the
  robot has moved them): table size and height, each robot's base position and heading, each
  object's kind, color, size, and position relative to the robot base, the light.
- From the user's intake answers: task, episodes, robots, sizes, masses, targets.
- The **joint mapping**: recorded names such as `left_joint1.pos` must reach scene joints. A single
  arm whose recorded names equal the scene joint names (or their `robot_N__` copies) needs no
  mapping. Otherwise give `mapping.prefixes` (`{"left_": "robot_2_3__"}`), `mapping.joints` for
  odd names, and `mapping.transforms` for value scales (a 0-1 gripper onto a 0-0.035 m finger:
  scale 0.035 with unit radians). If the robot is not in the scene yet, use the namespaced prefix
  `add_robot` will give it and confirm it after adding.
- **Success predicates** for the task, on scene body or site names: `contact`, `no_contact`,
  `distance` (`max` / `min` meters), `inside` (a body's origin inside another's bounds), `lifted`
  (rise in meters), `aligned` (axes within a tolerance). For example capping a pen:
  `inside` cap over pen tip plus `aligned` z to z within 15 degrees. Without predicates the
  contact phase cannot check the task.

## Propose

Call `propose_replication` with `gate` `facts` and `facts`:

- `task`, `datasets` (`id` and `name` from `list_datasets`), `episodes` (`fit`, `holdout`),
  `unit`, `mapping`, `robots` (`recordedPrefix`, `sceneRobot`, `catalogRobot`), `table`,
  `objects` (`name`, `description`, `size`, `massKg`, `material`), `cameras` (`datasetCamera`,
  `sceneCamera`, `mounted`), `success`, `targets`, and `openQuestions` for anything still unclear.
- Mark every table and object value `source`: `user`, `recording`, or `estimated`.
- In `summary`, list the estimated values and open questions first: they are what the user must
  check.

Then stop and tell the user to review the facts in **MCP > Replicate**. If they send it back,
`get_replication` shows their feedback; fix the facts and propose again. Proposing new facts later
reopens every phase after it.
