<!--
Copyright (C) 2026 Intel Corporation
SPDX-License-Identifier: Apache-2.0
-->

# Phase: contact

Make the task end in simulation as it did for real. Replaying recorded actions without feedback
drifts once objects are touched, so do not expect object paths to match exactly; the measure is
whether each episode ends the same way (the success predicates hold) while the joints still track.

## 1. Measure

`replay_episodes` on the fit episodes. Read `success` (each predicate, whether it holds at the end
and when it first held), `objects` (how far each moved, how high it was lifted), and `contacts`
(which bodies touched and when). Typical causes:

- The gripper closes but the object slips out: friction too low, or the object too heavy.
- The object is pushed away before the grasp: its start position is off (back to the build
  phase: propose facts or build again) or the approach is too fast for its mass.
- The object never moves: the gripper misses it, usually a layout error of a few centimeters.

Fix layout problems in the scene first (`place_object`, then `save_scene`); they are not physics.

## 2. Calibrate

`calibrate_physics` with `stage` `contact`. By default it tunes every free object's `mass` and its
geoms' `friction` (limit it with `objects` or `tune`; finger geom friction can be tuned by naming
it in `tune`). It ranks candidates by how many episodes end in success, then by joint tracking.
Keep values physically plausible: a mass the user confirmed should not move much; say so if it
had to.

## 3. Apply and verify

`apply_calibration` with the returned `parameters`, `replay_episodes` on fit and holdout episodes,
and `save_scene`.

## 4. Propose

`propose_replication` with `gate` `contact`. In `summary`: success rate on fit and holdout episodes
before and after against the target, the parameters changed (flag user-confirmed values that
moved), and episodes that still fail with the likely reason.
