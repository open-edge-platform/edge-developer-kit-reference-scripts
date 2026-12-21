<!--
Copyright (C) 2026 Intel Corporation
SPDX-License-Identifier: Apache-2.0
-->

# Phase: validate

Show that the calibrated scene reproduces recordings it was not tuned on.

1. `get_scene` and confirm the scene is saved (`dirty` false); `save_scene` if not.
2. `replay_episodes` with the holdout episodes (`episodes` from the facts' `holdout`). With no
   holdout episodes, replay every fit episode and say that nothing was held out.
3. `compare_with_dataset` for each camera once more at `time` 0.
4. `check_scene` with the success-relevant `graspApproach` (`any` for side grasps or handovers).

Compare against the facts' `targets`:

| Measure | Target | Result |
|---|---|---|
| Joint RMSE (deg / mm) | `jointRmseDeg` / `jointRmseMm` | `summary.meanRmseDeg` / `meanRmseMm` |
| Task success | `successRate` | `summary.successRate` |
| Camera match | `edgeF1` | each camera's `edgeF1` |

`propose_replication` with `gate` `validate`, with this table in `summary`, what misses its target
and why, and what the user can do next: Evaluate a policy trained on the recordings with **Scene
reset pose** as the start pose, or randomize and **Generate** more data.
