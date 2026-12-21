<!--
Copyright (C) 2026 Intel Corporation
SPDX-License-Identifier: Apache-2.0
-->

# Phase: build

Build the scene from the confirmed facts and make it look like the recordings. The recordings
replace photos: their frames are photos taken by the cameras the policy uses, and their joint
states say exactly how the arms stood. Everything else works as in the photo workflow
(`get_skill` `replicate_scene`); read it for the details this phase only names.

## 1. Table and robots

Build the support (`add_table`, or `detect_table` and `add_scan_table` in a scanned room) and add
each robot from the facts (`list_robots`, `add_robot`, then `place_object` or `set_attribute` to
put its base where the frames show it). After adding, `get_scene` with `include` `robots` shows
the namespaced joint names; if they differ from the facts' mapping, propose the facts again.

## 2. Start pose

`set_home_pose` with the `state` of `get_dataset_state` at `frame` 0 of the first fit episode, the
facts' `unit`, and its `mapping`. Values outside a joint's range usually mean the wrong unit. The
arms move to the pose, so renders now show them as recorded.

## 3. Cameras

Give every recorded camera a scene camera with the `sceneCamera` name from the facts and the
recorded `resolution` [`width`, `height`]: a policy trained on the recording receives cameras by
these names.

- **World cameras**: read the pixels of the table-top corners (and the robot base) in the frame and
  pass them with their world positions and the frame size to `fit_camera`. Apply its `position`,
  `target`, and `fovy` with `add_camera` (or `aim_camera`), then set `resolution` with
  `set_attribute`.
- **Wrist cameras**: `add_mounted_camera` on the gripper body, or keep the robot's own; only `fovy`
  and small offsets usually need tuning.

## 4. Objects

Place each object where frame 0 shows it: `pixel_to_world` with the fitted world camera, the frame
size, its footprint centre pixel, and `planeZ` (the table top), then `place_object` `at` the
returned X, Y. Add objects as in the photo workflow (primitives, `add_asset`, or image-to-3D from
`get_dataset_frame` with `share`), then `set_object_physics` with the size and mass from the facts.
Use the object names from the facts: the success predicates refer to them.

## 5. Score against the recordings and adjust

`compare_with_dataset` for each camera at `time` 0. Its image shows [real | render | overlay]: red
edges only in the recording, cyan only in the render, white where both agree. Adjust one thing per
round: camera framing (`aim_camera`, then `fovy`), then object layout (`place_object`), then
colors and light (`brightnessRatio` above 1 means too bright). Stop after about five rounds per
camera, or when `edgeF1` stops rising. The room itself (cables, people) is not expected to match.

## 6. Check, save, propose

- `check_scene` and fix its errors; `replay_episodes` on one fit episode with `source` `state`
  confirms the mapping drives every arm (no `unmatched` joints, sensible tracking). An episode
  with `stable` false diverged at `unstableAt` seconds, usually at `unstableJoint`; its errors are
  meaningless. Fix that robot's servo gains, joint damping or armature, or the timestep first,
  and tell the user.
- `save_scene`, then `propose_replication` with `gate` `build`. In `summary` give each camera's
  `edgeF1` against the target, what still differs, and the `check_scene` result.
