<!--
Copyright (C) 2026 Intel Corporation
SPDX-License-Identifier: Apache-2.0
-->

# Phase: robot

Make the simulated robots move like the real ones. Contact matters little here, so this phase is
reliable: when the recorded actions (the commands sent to the real robot) drive the sim, its
joints should follow the recorded observed states.

## 1. Measure

`replay_episodes` with `source` `action` on the fit episodes (the default). Read per joint:
`rmse` and `max` (degrees for hinges, mm for sliding joints) and `driven` (`actuator` means a
position servo follows the command; `kinematic` means the joint is set directly and cannot be
tuned). Look for patterns: every joint lagging means servo gains are too low; overshoot or
oscillation means damping is too low; one joint far off may be a wrong unit, sign, or mapping.

Fix mapping or unit problems first: they are facts, so propose the facts gate again. Do not
calibrate around a wrong mapping.

## 2. Calibrate

`calibrate_physics` with `stage` `robot`. By default it tunes each driven servo's `kp` and `kv` and
each driven joint's `damping` and `armature` on the fit episodes, and reports the holdout episodes
before and after. Read `fit` and `holdout` (`meanRmseDeg`, `normalized`) and `parameters` (each
change `from` and `value`).

- Accept only if the holdout improves too; if only the fit episodes improve, the tuning fits noise.
  Try fewer parameters with `tune` (for example only `kp`).
- Values far from where they started (more than about ten times) usually hide another problem,
  such as a gripper the servo cannot reach. Say so in the summary.

## 3. Apply and verify

`apply_calibration` with the returned `parameters` (one undo entry), then `replay_episodes` again
on fit and holdout episodes to confirm the numbers, and `save_scene`.

## 4. Propose

`propose_replication` with `gate` `robot`. In `summary`: joint RMSE per joint before and after
against the target, the parameters changed, joints that stayed kinematic, and the replay `runId`
the user can inspect.
