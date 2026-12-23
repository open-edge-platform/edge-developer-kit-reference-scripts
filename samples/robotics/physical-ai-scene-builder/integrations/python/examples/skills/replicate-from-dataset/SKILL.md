---
name: replicate-from-dataset
description: Rebuild the workspace of real robot recordings (LeRobot v3 datasets the user shared through the scene-builder MCP dialog) in Physical AI Scene Builder and calibrate its physics until replaying the recordings in simulation tracks the real joints and ends the task the same way. Works phase by phase; the user confirms each phase in the editor before the next starts. Use when the user wants to simulate, test, or generate data for a setup they recorded with their real robot.
---

<!--
Copyright (C) 2026 Intel Corporation
SPDX-License-Identifier: Apache-2.0
-->

# Replicate a scene from robot recordings

Goal: a saved scene that looks like the recordings from every recorded camera and behaves like
them: replaying the recorded actions moves the simulated joints the way the real ones moved, and
the task ends as it did for real. A policy trained on the recordings then sees familiar images and
physics, and Generate can record more of the same task.

## How this works: phases and gates

The work runs in phases. Each phase ends with `propose_replication` for its **gate**; the user
reviews it in the editor (**MCP > Replicate**) and confirms it or sends it back with feedback.
Only the user can confirm. Do not start a phase before the previous gate is confirmed: the server
refuses scene edits until the facts are confirmed, and refuses calibration until the build is.

| Phase | Read | Ends with gate | Done when |
|---|---|---|---|
| Intake | `get_skill` phase `intake` | (none) | You asked the user only what the recording cannot tell |
| Facts | phase `facts` | `facts` | The user confirmed task, episodes, robots and joint mapping, table, objects, cameras, success predicates, targets |
| Build | phase `build` | `build` | Renders match the recorded frames and `check_scene` passes |
| Robot | phase `robot` | `robot` | Replayed joints track the recording within the target |
| Contact | phase `contact` | `contact` | Replays end the task like the recording, in at least the target share of episodes |
| Validate | phase `validate` | `validate` | Held-out episodes meet the targets with the calibrated scene |

## Every session

1. `get_replication`. It returns the plan (confirmed facts, each gate's status, past runs) and
   `next`: the phase to work on, and the user's feedback if they sent a phase back. Act on that
   feedback first.
2. If `next.status` is `proposed`, the user is still reviewing: tell them what to check and stop.
3. Otherwise read `get_skill` with `name` `replicate_from_dataset` and the `phase`, do it, and
   end with `propose_replication`. Your `summary` is what the user reads before confirming: say
   what you did, the numbers, what is estimated, and what they should check.

## Rules

- Ask, do not guess, for anything the recording cannot show and that matters for the task:
  table size, object sizes and masses, which arm is which. Mark every value as `user`,
  `recording`, or `estimated` in the facts.
- `get_scene` first in every phase that edits; every write needs its latest `revision` and a new
  `requestId` UUID. The scene must be saved once (`save_scene`) so the plan has a home.
- The recording's `robotType` identifies the real robot. Use `list_robots` to find the matching
  catalog model, including USD and MJCF robots already imported into the project. Map multiple
  arms with joint name prefixes such as `left_` and `right_` using `mapping.prefixes`.
- Replays and calibration (`replay_episodes`, `calibrate_physics`) run on the server in native
  MuJoCo against the scene as it is in the editor, unsaved edits included; they take from seconds
  to minutes.
- Report numbers, not impressions: joint RMSE in degrees (or mm for sliding joints), success rate,
  `edgeF1`.
