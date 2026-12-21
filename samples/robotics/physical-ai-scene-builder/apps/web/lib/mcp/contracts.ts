// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';

import {
  IMAGE_TO_3D_DEFAULT_FACES,
  IMAGE_TO_3D_MAX_FACES,
  IMAGE_TO_3D_MIN_FACES,
  IMAGE_TO_3D_PIPELINE_TYPES,
} from '@/lib/scenes/imageTo3dApi';

import { HOME_POSE_UNITS } from './homePose';
import { OBJECT_CATEGORY_NAMES } from './objectCategories';

const vector = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
const name = z.string().trim().min(1).max(100);
const jointMappingSchema = z
  .object({
    prefixes: z
      .record(z.string().max(100), z.string().max(100))
      .optional()
      .describe('Recorded name prefix to scene prefix, such as {"left_": "robot_2_3__"}.'),
    joints: z
      .record(z.string().max(200), z.string().max(200))
      .optional()
      .describe('Recorded name to the exact scene joint name.'),
    transforms: z
      .record(
        z.string().max(200),
        z.object({
          scale: z.number().finite().optional(),
          offset: z.number().finite().optional(),
        }),
      )
      .optional()
      .describe(
        'Per recorded name: value * scale + offset, before the unit conversion (a 0-1 gripper onto a 0-0.035 m finger: scale 0.035, unit radians).',
      ),
  })
  .describe('Maps recorded joint names and values onto differently named scene joints.');
const target = z.object({
  kind: z.enum(['body', 'geom', 'camera', 'light', 'site']),
  name,
});
const cameraResolution = z
  .tuple([z.number().int().min(16).max(4096), z.number().int().min(16).max(4096)])
  .default([640, 480])
  .describe('Recorded image width and height in pixels (default 640 x 480).');

export const tablePlacementSchema = z.object({
  name: name.default('table'),
  dimensions: z
    .tuple([
      z.number().positive().finite(),
      z.number().positive().finite(),
      z.number().positive().finite(),
    ])
    .default([1.2, 0.8, 0.75])
    .describe('Full width (X), depth (Y), and floor-to-tabletop height (Z), in meters.'),
  position: vector
    .default([0, 0, 0])
    .describe('Floor-level center of the table, NOT tabletop center.'),
  rotation: vector.default([0, 0, 0]).describe('Euler angles in the scene compiler angle unit.'),
  topThickness: z.number().positive().finite().default(0.04),
  legWidth: z.number().positive().finite().default(0.05),
});

export const sceneOperationSchema = z.discriminatedUnion('type', [
  tablePlacementSchema.extend({ type: z.literal('add_table') }),
  z.object({
    type: z.literal('add_primitive'),
    name,
    shape: z.enum(['box', 'sphere', 'cylinder', 'capsule', 'ellipsoid']),
    size: z
      .array(z.number().positive().finite())
      .min(1)
      .max(3)
      .describe(
        'MuJoCo sizes in meters: box and ellipsoid half-extents [x, y, z]; sphere [radius]; cylinder/capsule [radius, half-length].',
      ),
    position: vector,
    rotation: vector.default([0, 0, 0]).describe('Euler angles in the scene compiler angle unit.'),
    rgba: z
      .tuple([
        z.number().min(0).max(1),
        z.number().min(0).max(1),
        z.number().min(0).max(1),
        z.number().min(0).max(1),
      ])
      .default([0.7, 0.3, 0.2, 1]),
    mass: z.number().positive().default(0.1),
    fixed: z.boolean().default(false).describe('Fixed furniture/supports have no free joint.'),
    friction: vector.default([1, 0.005, 0.0001]),
  }),
  z.object({
    type: z.literal('add_container'),
    name: name.default('container'),
    shape: z
      .enum(['tray', 'round'])
      .default('tray')
      .describe('tray: rectangular; round: a bowl (inner[0] is its inside diameter).'),
    inner: z
      .tuple([z.number().positive().max(2), z.number().positive().max(2)])
      .describe('Inside width (X) and depth (Y), meters; the walls are outside this.'),
    wallHeight: z.number().positive().max(1).default(0.035).describe('Height of the walls, m.'),
    wallThickness: z.number().positive().max(0.1).default(0.005),
    position: vector.describe(
      'Centre of the underside in world meters; then place_object sets it down on a table.',
    ),
    rotation: vector.default([0, 0, 0]).describe('Euler angles in the scene compiler angle unit.'),
    rgba: z
      .tuple([
        z.number().min(0).max(1),
        z.number().min(0).max(1),
        z.number().min(0).max(1),
        z.number().min(0).max(1),
      ])
      .default([0.2, 0.4, 0.8, 1]),
    mass: z.number().positive().default(0.1).describe('Total mass, kg.'),
    fixed: z
      .boolean()
      .default(true)
      .describe('Fixed containers stay put when bumped; set false for a loose tray.'),
  }),
  z.object({
    type: z.literal('resize_container'),
    name: name.describe('A container added with add_container.'),
    inner: z
      .tuple([z.number().positive().max(2), z.number().positive().max(2)])
      .describe('New inside width and depth (a round bowl: inner[0] is the diameter), meters.'),
    wallHeight: z.number().positive().max(1).optional(),
    wallThickness: z.number().positive().max(0.1).optional(),
  }),
  z.object({
    type: z.literal('add_camera'),
    name,
    position: vector,
    target: vector,
    fovy: z.number().min(1).max(179).default(45),
    resolution: cameraResolution,
  }),
  z.object({
    type: z.literal('aim_camera'),
    camera: name.describe('Existing world camera (not body-mounted) to move and re-aim.'),
    position: vector.describe('New world camera position, in meters.'),
    target: vector.describe('World point the camera looks at, in meters.'),
    fovy: z.number().min(1).max(179).optional().describe('New vertical field of view, degrees.'),
  }),
  z.object({
    type: z.literal('add_mounted_camera'),
    name,
    parentBody: name.describe(
      'Unique existing body name from get_scene; not world or splat backdrop.',
    ),
    position: vector.describe('Camera position in the parent body local frame, in meters.'),
    target: vector
      .optional()
      .describe(
        'A point in the parent body local frame to look at (for a wrist camera, a point between the fingers). Give target or quaternion.',
      ),
    quaternion: z
      .tuple([z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite()])
      .refine((value) => Math.hypot(...value) >= Number.EPSILON, 'Quaternion must be nonzero.')
      .optional()
      .describe(
        'Local camera orientation as MuJoCo [w, x, y, z]; camera looks along local -Z, up is +Y. Default [1, 0, 0, 0] when neither target nor quaternion is given.',
      ),
    fovy: z.number().min(1).max(179).default(45),
    resolution: cameraResolution,
  }),
  z.object({
    type: z.literal('add_light'),
    name,
    lightType: z.enum(['directional', 'point', 'spot']).default('directional'),
    position: vector,
    direction: vector,
  }),
  z.object({
    type: z.literal('set_attribute'),
    target,
    attribute: z.enum([
      'pos',
      'quat',
      'euler',
      'size',
      'rgba',
      'mass',
      'friction',
      'fovy',
      'resolution',
      'diffuse',
      'specular',
      'dir',
    ]),
    value: z.union([z.number().finite(), z.array(z.number().finite()).min(1).max(6)]),
  }),
  z.object({ type: z.literal('delete_node'), target }),
  z.object({
    type: z.literal('duplicate_node'),
    target,
    offset: vector
      .default([0.05, 0, 0])
      .describe(
        'Shift of the copy from the original, meters, in its parent frame (world for top-level bodies), so the copy does not start inside it. [0, 0, 0] keeps it in place.',
      ),
  }),
]);

export const editInputSchema = z.object({
  requestId: z
    .string()
    .uuid()
    .describe(
      'Unique operation ID. Reuse only to retrieve the same result, never for a different operation.',
    ),
  expectedRevision: z
    .string()
    .min(1)
    .describe('Revision from get_scene; stale edits are rejected.'),
  operations: z.array(sceneOperationSchema).min(1).max(50),
});

export const saveInputSchema = z.object({
  requestId: z.string().uuid(),
  expectedRevision: z.string().min(1),
});

export const robotInputSchema = saveInputSchema.extend({
  robotId: z
    .number()
    .int()
    .positive()
    .describe('Robot id from list_robots or get_robot_import_job.'),
  position: vector
    .optional()
    .describe(
      'World position of the robot root in meters. Defaults to the origin, or the first scanned table top.',
    ),
  yaw: z
    .number()
    .min(-360)
    .max(360)
    .optional()
    .describe('Heading about world Z in degrees. Omit for the robot as authored.'),
});

export const listRobotsInputSchema = z.object({
  page: z.number().int().min(1).default(1),
  search: z.string().max(100).default(''),
  format: z
    .enum(['all', 'built-in', 'usd', 'mjcf'])
    .default('all')
    .describe('built-in: the SO-101; usd and mjcf: robots imported into this project.'),
});

export const importRobotInputSchema = z.object({
  requestId: z
    .string()
    .uuid()
    .describe('Unique operation ID. Reuse only to retrieve the same job, never for a new one.'),
  fileId: z.string().uuid().describe('Robot ZIP id from list_shared_robots.'),
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .describe('Name in the robot catalog. Defaults to the name in the robot file.'),
  entry: z
    .string()
    .min(1)
    .max(400)
    .optional()
    .describe(
      'Robot file inside the ZIP, such as go2.xml, when it holds several. The server picks one when omitted and names the others in the warnings.',
    ),
});

export const robotImportJobInputSchema = z.object({
  jobId: z.string().uuid().describe('Job id from import_robot.'),
});

export const tableInputSchema = tablePlacementSchema.extend(saveInputSchema.shape);

const planar = z.tuple([z.number().finite(), z.number().finite()]);

export const placeObjectInputSchema = saveInputSchema.extend({
  object: name.describe('Top-level body to move, from get_scene.'),
  at: planar.optional().describe('World X, Y in meters; the object is set down on what is below.'),
  on: name
    .optional()
    .describe('Body (or world geom such as a scan table) to set the object on, at its centre.'),
  offset: planar.default([0, 0]).describe('With on: X, Y offset from the surface centre, meters.'),
  beside: z
    .object({
      object: name.describe('Body to place next to.'),
      direction: planar.describe('World X, Y direction from that body, for example [0, 1].'),
      gap: z.number().min(0).max(1).default(0.02).describe('Clearance between them, meters.'),
    })
    .optional(),
  yaw: z
    .number()
    .min(-360)
    .max(360)
    .optional()
    .describe('Upright orientation about world Z, degrees. Omit to keep the current orientation.'),
});

export const objectPhysicsInputSchema = saveInputSchema.extend({
  object: name.describe('Top-level body, from get_scene.'),
  category: z
    .enum(OBJECT_CATEGORY_NAMES)
    .optional()
    .describe(
      'What the object is: fills in a typical size, mass, and friction for any you leave out.',
    ),
  collision: z
    .enum(['mesh', 'box', 'cylinder'])
    .optional()
    .describe(
      'Collision shape: a box or upright cylinder fitted to the object contacts faster and steadier than its mesh (a cylinder suits mugs, cans, bottles); mesh restores the mesh.',
    ),
  largestDimension: z
    .number()
    .positive()
    .max(5)
    .optional()
    .describe('Real-world size: scale the object so its largest side is this many meters.'),
  scale: z.number().positive().max(100).optional().describe('Or a uniform scale factor.'),
  mass: z.number().positive().max(1000).optional().describe('Total mass in kilograms.'),
  friction: z
    .union([z.number().min(0).max(10), z.array(z.number().min(0).max(10)).min(1).max(3)])
    .optional()
    .describe('Sliding friction, or [sliding, torsional, rolling].'),
});

export const detectTableInputSchema = z.object({
  minHeight: z.number().min(0.05).max(2).default(0.3).describe('Lowest top above the floor, m.'),
  maxHeight: z.number().min(0.1).max(3).default(1.3).describe('Highest top above the floor, m.'),
  workspaceRadius: z
    .number()
    .min(0)
    .max(5)
    .default(0.6)
    .describe('With a robot, fit only surface this close to its base (m); 0 fits whole surfaces.'),
});

export const cleanSplatInputSchema = saveInputSchema.extend({
  crop: z
    .union([z.literal('tables'), z.object({ min: vector, max: vector }), z.null()])
    .optional()
    .describe(
      "Keep only the scan inside a world box (min and max corners, meters); 'tables' fits it to the scan tables (or the robot) plus 0.8 m and 1 m of headroom; null removes the crop.",
    ),
  minOpacity: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('Hide Gaussians fainter than this (0 turns it off; 0.3-0.5 removes haze).'),
  removeFloaters: z
    .boolean()
    .optional()
    .describe('Hide lone Gaussians (fewer than 3 others within 5 cm): floaters in mid-air.'),
});

export const scanTableInputSchema = saveInputSchema.extend({
  center: planar.describe('World X, Y of the table top centre (from detect_table).'),
  size: z
    .tuple([z.number().positive().max(10), z.number().positive().max(10)])
    .describe('Full width and depth, meters.'),
  top: z.number().finite().describe('World height of the table top, meters.'),
  yaw: z.number().min(-360).max(360).default(0).describe('Rotation about world Z, degrees.'),
});

export const assetListInputSchema = z.object({
  page: z.number().int().min(1).default(1),
  search: z.string().max(100).default(''),
  category: z
    .enum(['all', 'general', 'furniture', 'industrial', 'terrain', 'props'])
    .default('all'),
});

export const assetInputSchema = saveInputSchema.extend({
  assetId: z.number().int().positive().describe('Object id from list_assets.'),
  position: vector
    .optional()
    .describe('World position of the object origin in meters. Defaults to [0, 0, 0.5].'),
});

/** Largest image `render_camera` returns, in pixels per side. */
export const RENDER_CAMERA_MAX_SIZE = 1280;
/** Recordings shared at once per MCP connection (each can be up to 2 GB on disk). */
export const MAX_SHARED_DATASETS = 3;

export const renderCameraInputSchema = z.object({
  camera: name
    .optional()
    .describe(
      'Scene camera name from get_scene. Renders exactly what that camera records, at its recorded resolution.',
    ),
  view: z
    .object({
      position: vector.describe('Eye position in world meters (MuJoCo Z-up).'),
      target: vector.describe('World point the view looks at.'),
      fovy: z.number().min(1).max(179).default(45),
    })
    .optional()
    .describe('A free view instead of a scene camera. Give exactly one of camera or view.'),
  width: z
    .number()
    .int()
    .min(16)
    .max(RENDER_CAMERA_MAX_SIZE)
    .optional()
    .describe('Image width in pixels; keeps the camera aspect when height is omitted.'),
  height: z.number().int().min(16).max(RENDER_CAMERA_MAX_SIZE).optional(),
  hideSplat: z
    .boolean()
    .default(false)
    .describe('Leave out the scanned room backdrop, to see only the simulated objects.'),
});

const pixel = z
  .tuple([z.number().finite(), z.number().finite()])
  .describe('Pixels from the top-left of the photo, +x right, +y down.');

export const fitCameraInputSchema = z.object({
  points: z
    .array(
      z.object({
        world: vector.describe('World point in meters, for example a table-top corner.'),
        pixel: pixel.describe(
          'Where it appears in the photo: pixels from the top-left, +x right, +y down.',
        ),
      }),
    )
    .max(32)
    .default([])
    .describe('Known points, such as the table-top corners visible in the photo.'),
  lines: z
    .array(
      z.object({
        world: z
          .tuple([vector, vector])
          .describe('Two world points on a straight edge, such as the ends of a table edge.'),
        pixels: z
          .tuple([pixel, pixel])
          .describe('Any two pixels along that edge in the photo; its ends may be off-screen.'),
      }),
    )
    .max(16)
    .optional()
    .describe(
      'Edges whose corners are not visible: a table edge running out of the photo. With only the 2 far corners visible, add the 2 side edges as lines.',
    ),
  width: z.number().int().positive().max(20000).describe('Photo width in pixels.'),
  height: z.number().int().positive().max(20000).describe('Photo height in pixels.'),
  fovy: z
    .number()
    .min(1)
    .max(179)
    .optional()
    .describe('Known vertical field of view in degrees; omit to estimate it.'),
});

export const pixelToWorldInputSchema = z.object({
  position: vector.describe('Camera position, as fit_camera returns it.'),
  target: vector.describe('Camera target, as fit_camera returns it.'),
  fovy: z.number().min(1).max(179),
  width: z.number().int().positive().max(20000).describe('Photo width in pixels.'),
  height: z.number().int().positive().max(20000).describe('Photo height in pixels.'),
  pixels: z
    .array(pixel)
    .min(1)
    .max(64)
    .describe('Photo pixels to locate, such as object footprints.'),
  planeZ: z.number().finite().describe('World height of the surface they lie on (the table top).'),
});

export const checkSceneInputSchema = z.object({
  graspApproach: z
    .enum(['top-down', 'any'])
    .default('top-down')
    .describe(
      'top-down: objects must be reachable with the fingers within 45 degrees of straight down (pick-and-place). any: any finger direction counts (side grasps, handovers).',
    ),
  sharedPoints: z
    .array(vector)
    .max(8)
    .optional()
    .describe(
      'World points (meters) where several arms must meet, such as a mid-air handover or capping point; reports which robots reach each and at which finger tilts.',
    ),
  settleSeconds: z
    .number()
    .min(0.1)
    .max(3)
    .default(1)
    .describe('Simulated seconds to watch objects settle under gravity (the scene is restored).'),
  allowContacts: z
    .array(
      z.object({
        body: z.string().trim().min(1).max(200),
        other: z.string().trim().min(1).max(200),
        maxDepthMm: z.number().min(0).max(100).default(20),
      }),
    )
    .max(32)
    .optional()
    .describe(
      'Intended contact that is not an overlap (stacking, a part seated in a fixture): the two body names, in either order, and how deep they may interpenetrate. Same as --allow-contact in generate_dataset.py.',
    ),
});

export const appStatusInputSchema = z.object({});
export const listProjectsInputSchema = z.object({
  search: z.string().trim().max(120).optional().describe('Only projects whose name contains this.'),
});
export const createProjectInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional(),
});
export const updateProjectInputSchema = z.object({
  projectId: z.number().int().positive(),
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(2000).optional().describe('An empty string clears it.'),
});
export const deleteProjectInputSchema = z.object({
  projectId: z.number().int().positive(),
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .describe('The exact project name from list_projects, to confirm which project to delete.'),
});
export const listScenesInputSchema = z.object({
  projectId: z.number().int().positive(),
  search: z.string().trim().max(120).optional().describe('Only scenes whose name contains this.'),
});
export const createSceneInputSchema = z.object({
  projectId: z.number().int().positive(),
  name: z.string().trim().min(1).max(120),
  templateId: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('Start from this template (list_templates) instead of an empty scene.'),
  open: z
    .boolean()
    .default(true)
    .describe('Open the new scene in the browser so scene tools work on it.'),
});
export const openSceneInputSchema = z.object({
  sceneId: z.number().int().positive(),
});
export const renameSceneInputSchema = z.object({
  sceneId: z.number().int().positive(),
  name: z.string().trim().min(1).max(120),
});
export const duplicateSceneInputSchema = z.object({
  sceneId: z.number().int().positive(),
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .describe('Name of the copy; default "<name> copy".'),
  projectId: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('Project to copy into; default the same project.'),
  open: z.boolean().default(false).describe('Open the copy in the browser.'),
});
export const deleteSceneInputSchema = z.object({
  sceneId: z.number().int().positive(),
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .describe('The exact scene name from list_scenes, to confirm which scene to delete.'),
});
export const listTemplatesInputSchema = z.object({
  search: z
    .string()
    .trim()
    .max(120)
    .optional()
    .describe('Only templates whose name contains this.'),
});
export const saveAsTemplateInputSchema = z.object({
  sceneId: z.number().int().positive(),
  name: z.string().trim().min(1).max(120).describe('Template name shown in the template list.'),
});
/** The editor renames the scene it has open, so its next save keeps the new name. */
export const editorRenameSceneInputSchema = z.object({ name: renameSceneInputSchema.shape.name });

export const mcpToolNameSchema = z.enum([
  'get_app_status',
  'list_projects',
  'create_project',
  'update_project',
  'delete_project',
  'list_scenes',
  'create_scene',
  'open_scene',
  'rename_scene',
  'duplicate_scene',
  'delete_scene',
  'list_templates',
  'save_as_template',
  'get_scene',
  'render_camera',
  'fit_camera',
  'pixel_to_world',
  'check_scene',
  'apply_scene_operations',
  'set_mjcf',
  'place_object',
  'set_object_physics',
  'set_home_pose',
  'save_scene',
  'list_robots',
  'add_table',
  'detect_table',
  'add_scan_table',
  'clean_splat',
  'add_robot',
  'list_shared_robots',
  'import_robot',
  'get_robot_import_job',
  'list_assets',
  'add_asset',
  'list_images',
  'start_image_to_3d',
  'get_image_to_3d_job',
  'list_datasets',
  'get_dataset_frame',
  'get_dataset_state',
  'compare_with_dataset',
  'remove_dataset',
  'import_dataset',
  'simulate',
  'reset_simulation',
  'replay_dataset',
  'undo',
  'redo',
  'snapshot',
  'restore_snapshot',
  'list_revisions',
  'restore_revision',
  'get_skill',
  'get_replication',
  'propose_replication',
  'replay_episodes',
  'calibrate_physics',
  'apply_calibration',
]);
export type McpToolName = z.infer<typeof mcpToolNameSchema>;
export const MCP_TOOL_NAMES = mcpToolNameSchema.options;
/**
 * Agents need get_app_status to find what the user has open, and get_scene's revision before any
 * write, so neither can be hidden.
 */
export const REQUIRED_MCP_TOOLS: readonly McpToolName[] = ['get_app_status', 'get_scene'];
/**
 * Generation and robot import use the GPU or save to the project, and deletions cannot be undone,
 * so users opt in to exposing them.
 */
export const OPT_IN_MCP_TOOLS: readonly McpToolName[] = [
  'delete_project',
  'delete_scene',
  'start_image_to_3d',
  'import_robot',
];
export const DEFAULT_EXPOSED_TOOLS = MCP_TOOL_NAMES.filter(
  (name) => !OPT_IN_MCP_TOOLS.includes(name),
);
/**
 * Tools added after the settings file started recording which tools the user has seen. Settings
 * saved before that know every other tool; these join the defaults the first time they load.
 */
export const MCP_TOOLS_ADDED_WITH_KNOWN_TOOLS: readonly McpToolName[] = [
  'update_project',
  'delete_project',
  'rename_scene',
  'duplicate_scene',
  'delete_scene',
  'list_templates',
  'save_as_template',
  'set_mjcf',
  'redo',
  'list_revisions',
  'restore_revision',
];
export const MCP_TOOL_SUMMARIES: Record<McpToolName, string> = {
  get_app_status: 'See which projects and scenes the user has open in the browser.',
  list_projects: 'List the projects in the app.',
  create_project: 'Create a project.',
  update_project: 'Rename a project or change its description.',
  delete_project: 'Delete a project with all its scenes and imported robots.',
  list_scenes: 'List the scenes of a project.',
  create_scene: 'Create a scene in a project, empty or from a template, and open it.',
  open_scene: 'Open a scene in the browser so scene tools work on it.',
  rename_scene: 'Rename a scene.',
  duplicate_scene: 'Copy a saved scene, in the same or another project.',
  delete_scene: 'Delete a scene that is not open in an editor.',
  list_templates: 'List the scene templates new scenes can start from.',
  save_as_template: 'Save a copy of a saved scene as a template.',
  get_scene: 'Read the scene, node names, live poses, and revision.',
  render_camera: 'See an image from a scene camera or a free view, as recordings capture it.',
  fit_camera: 'Estimate a camera pose and lens from photo pixels of known points.',
  pixel_to_world: 'Find where photo pixels lie on the table, through a fitted camera.',
  check_scene: 'Find overlaps, falling objects, unreachable or unseen objects, and camera gaps.',
  apply_scene_operations: 'Add primitives, cameras, and lights; edit, delete, or duplicate nodes.',
  set_mjcf: 'Replace the whole MJCF source, like editing it in the MJCF panel.',
  place_object: 'Set an object down at a point, on a surface, or beside another object.',
  set_object_physics: 'Give an object its real-world size, mass, and friction.',
  set_home_pose: "Set the robot's reset pose, for example from a recording's first frame.",
  save_scene: 'Save the scene to the project.',
  list_robots: 'Browse the robot catalog, including imported USD and MJCF robots.',
  add_table: 'Add a fixed four-legged table.',
  detect_table: 'Find table tops in a scanned room and propose collision tables.',
  add_scan_table: 'Add a hidden collision table over a scanned table top.',
  clean_splat: 'Crop the scanned room and hide faint or floating Gaussians.',
  add_robot: 'Add a catalog robot, including imported ones, at a position and heading.',
  list_shared_robots: 'List USD or MJCF robot ZIPs shared with the agent for import.',
  import_robot: 'Convert a shared USD or MJCF robot ZIP into a catalog robot.',
  get_robot_import_job: 'Check robot import progress and the resulting robot.',
  list_assets: 'Browse library objects, including image-to-3D objects.',
  add_asset: 'Add a library object to the scene.',
  list_images: 'List images shared with the agent for image-to-3D.',
  start_image_to_3d: 'Generate a library object from a shared image on the GPU.',
  get_image_to_3d_job: 'Check image-to-3D progress and the resulting object.',
  list_datasets: 'List the shared real-robot recording (LeRobot v3): cameras, joints, episodes.',
  get_dataset_frame: "See a recording's camera frames at a moment of an episode.",
  get_dataset_state: "Read a recording's joint positions at a frame, and their range.",
  compare_with_dataset: "Score a scene camera's render against the recording's matching frame.",
  remove_dataset: 'Remove the shared recording so another one can be shared.',
  import_dataset: 'Import a LeRobot v3 recording zip from the server import folder.',
  simulate: 'Run physics forward, drive joints along a path, check task success, render frames.',
  reset_simulation: 'Put the simulation back at its reset pose.',
  replay_dataset: 'Preview a recorded episode on the robots in the editor (browser physics).',
  undo: 'Undo the last scene edits, like the editor undo button.',
  redo: 'Redo scene edits that were undone, like the editor redo button.',
  snapshot: 'Save, list, or delete named save points of the scene.',
  restore_snapshot: 'Go back to a named save point.',
  list_revisions: 'List the revisions the browser kept each time the scene was saved.',
  restore_revision: 'Go back to a saved revision of the scene.',
  get_skill: 'Read a workflow skill or one of its phases.',
  get_replication: 'Read the replication plan: confirmed facts, gate status, results.',
  propose_replication: 'Propose facts or a finished phase for the user to confirm.',
  replay_episodes: 'Replay recorded episodes on the scene on the server and score the tracking.',
  calibrate_physics: 'Tune robot or contact physics on the server so replays match the recording.',
  apply_calibration: 'Write tuned physics parameters into the scene.',
};
/** How the MCP dialog groups the tools; every tool belongs to exactly one group. */
export const MCP_TOOL_GROUPS: readonly { label: string; tools: readonly McpToolName[] }[] = [
  {
    label: 'Workspace',
    tools: [
      'get_app_status',
      'list_projects',
      'create_project',
      'update_project',
      'delete_project',
      'list_scenes',
      'create_scene',
      'open_scene',
      'rename_scene',
      'duplicate_scene',
      'delete_scene',
      'list_templates',
      'save_as_template',
    ],
  },
  {
    label: 'Scene editing',
    tools: [
      'get_scene',
      'apply_scene_operations',
      'set_mjcf',
      'place_object',
      'set_object_physics',
      'set_home_pose',
      'check_scene',
      'save_scene',
      'undo',
      'redo',
      'snapshot',
      'restore_snapshot',
      'list_revisions',
      'restore_revision',
    ],
  },
  { label: 'Cameras & vision', tools: ['render_camera', 'fit_camera', 'pixel_to_world'] },
  {
    label: 'Robots',
    tools: [
      'list_robots',
      'add_robot',
      'list_shared_robots',
      'import_robot',
      'get_robot_import_job',
    ],
  },
  {
    label: 'Tables & scans',
    tools: ['add_table', 'detect_table', 'add_scan_table', 'clean_splat'],
  },
  {
    label: 'Assets & image-to-3D',
    tools: ['list_assets', 'add_asset', 'list_images', 'start_image_to_3d', 'get_image_to_3d_job'],
  },
  {
    label: 'Recordings',
    tools: [
      'list_datasets',
      'get_dataset_frame',
      'get_dataset_state',
      'compare_with_dataset',
      'import_dataset',
      'remove_dataset',
    ],
  },
  {
    label: 'Simulation & calibration',
    tools: [
      'simulate',
      'reset_simulation',
      'replay_dataset',
      'replay_episodes',
      'calibrate_physics',
      'apply_calibration',
    ],
  },
  {
    label: 'Replication workflow',
    tools: ['get_skill', 'get_replication', 'propose_replication'],
  },
];
export const exposedToolsSchema = z.array(mcpToolNameSchema).max(MCP_TOOL_NAMES.length);

export const imageJobStartSchema = z.object({
  requestId: z
    .string()
    .uuid()
    .describe('Unique operation ID. Reuse only to retrieve the same job, never for a new one.'),
  imageId: z.string().uuid().describe('Image id from list_images.'),
  pipelineType: z
    .enum(IMAGE_TO_3D_PIPELINE_TYPES)
    .default('512')
    .describe('Quality: 512 is fastest; 1024, 1024_cascade, and 1536_cascade take longer.'),
  maxFaces: z
    .number()
    .int()
    .min(IMAGE_TO_3D_MIN_FACES)
    .max(IMAGE_TO_3D_MAX_FACES)
    .default(IMAGE_TO_3D_DEFAULT_FACES)
    .describe(
      'Maximum triangles in the generated object, 10,000 to 1,000,000. Lower is lighter in the browser; 200,000 is the default.',
    ),
});

export const imageJobInputSchema = z.object({
  jobId: z.string().uuid().describe('Job id from start_image_to_3d.'),
});

const datasetId = z.string().uuid().describe('Dataset id from list_datasets.');
const episode = z.number().int().min(0).default(0).describe('Episode index from list_datasets.');
const datasetTime = z
  .number()
  .min(0)
  .max(86_400)
  .default(0)
  .describe('Seconds from the start of the episode; 0 is the first frame (the start layout).');
const datasetCamera = z
  .string()
  .min(1)
  .max(128)
  .describe('Camera feature key from list_datasets, such as observation.images.front.');

export const datasetFrameInputSchema = z.object({
  datasetId,
  episode,
  time: datasetTime,
  cameras: z
    .array(datasetCamera)
    .min(1)
    .max(8)
    .optional()
    .describe('Cameras to return; all of them when omitted.'),
  share: z
    .boolean()
    .default(false)
    .describe('Also add the frames to the shared images (list_images), for image-to-3D.'),
});

export const removeDatasetInputSchema = z.object({ datasetId });

export const datasetStateInputSchema = z.object({
  datasetId,
  episode,
  frame: z.number().int().min(0).default(0).describe('Frame index in the episode; 0 is the start.'),
});

export const compareWithDatasetInputSchema = z.object({
  datasetId,
  episode,
  time: datasetTime,
  camera: name.describe('Scene camera from get_scene that should match the recording camera.'),
  datasetCamera,
});

export const setHomePoseInputSchema = saveInputSchema.extend({
  jointPositions: z
    .record(z.string().min(1).max(200), z.number().finite())
    .refine((value) => Object.keys(value).length > 0 && Object.keys(value).length <= 64, {
      message: 'Give 1 to 64 joint positions.',
    })
    .describe(
      'Joint name to value. Recorded names such as shoulder_pan.pos match the scene joint (or its namespaced robot_N__ copy).',
    ),
  unit: z
    .enum(HOME_POSE_UNITS)
    .default('so101-normalized')
    .describe(
      "so101-normalized: LeRobot's default SO-101 units (joints -100..100 over the joint range, gripper 0..100). degrees: LeRobot with use_degrees (gripper still 0..100). radians: scene units.",
    ),
  mapping: jointMappingSchema.optional(),
});

const successPredicateSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('contact'),
    a: name.describe('Body or site name.'),
    b: name.describe('Body or site name; contact with any body below it counts.'),
  }),
  z.object({ type: z.literal('no_contact'), a: name, b: name }),
  z.object({
    type: z.literal('distance'),
    a: name,
    b: name,
    max: z
      .number()
      .min(0)
      .max(100)
      .optional()
      .describe('Holds when the distance is at most this (m).'),
    min: z.number().min(0).max(100).optional(),
  }),
  z.object({
    type: z.literal('inside'),
    a: name.describe("Body or site whose origin must be inside b's colliding bounds."),
    b: name,
    margin: z.number().min(-1).max(1).default(0).describe('Required depth inside, meters.'),
  }),
  z.object({
    type: z.literal('lifted'),
    a: name,
    height: z.number().min(0).max(5).describe('Rise above its start height, meters.'),
  }),
  z.object({
    type: z.literal('aligned'),
    a: name,
    b: name,
    axisA: z.enum(['x', 'y', 'z']).default('z'),
    axisB: z.enum(['x', 'y', 'z']).default('z'),
    toleranceDegrees: z
      .number()
      .min(0)
      .max(90)
      .default(10)
      .describe('Largest angle between the axes, either direction (a cap on a pen: z to z).'),
  }),
]);

export const MAX_PATH_WAYPOINTS = 5000;
const MAX_SIMULATE_FRAMES = 8;
const waypointsSchema = z
  .array(
    z.object({
      time: z.number().min(0).max(3600).describe('Seconds from the start of the run.'),
      positions: z.array(z.number().finite()).min(1).max(64),
    }),
  )
  .min(1)
  .max(MAX_PATH_WAYPOINTS);

const simulateShape = {
  drive: z
    .enum(['auto', 'actuators', 'kinematic'])
    .default('auto')
    .describe(
      'auto: joints with a position actuator are driven through it (forces, realistic grasps), others are set directly. kinematic: set every driven joint directly (exact tracking, no motor limits).',
    ),
  track: z
    .array(name)
    .max(32)
    .optional()
    .describe(
      'Bodies or sites (such as a gripper site) to sample over time; free objects are always reported.',
    ),
  sampleEvery: z.number().min(0.001).max(10).default(0.1).describe('Sampling period, seconds.'),
  success: z
    .array(successPredicateSchema)
    .max(16)
    .optional()
    .describe(
      'Task success predicates, checked every 10 ms; success.ok needs all of them at the end.',
    ),
  frames: z
    .object({
      camera: name.describe('Scene camera from get_scene.'),
      count: z.number().int().min(1).max(MAX_SIMULATE_FRAMES).default(4),
      width: z.number().int().min(16).max(RENDER_CAMERA_MAX_SIZE).optional(),
      height: z.number().int().min(16).max(RENDER_CAMERA_MAX_SIZE).optional(),
    })
    .optional()
    .describe('Render this many evenly spaced frames of the run (start to end) as images.'),
  keepFinalState: z
    .boolean()
    .default(false)
    .describe(
      'Leave the scene at the end state (reset_simulation returns); by default the start state is restored.',
    ),
};

export const simulateInputSchema = z.object({
  seconds: z.number().min(0.001).max(60).default(2).describe('Simulated time to run.'),
  joints: z
    .object({
      names: z.array(z.string().min(1).max(200)).min(1).max(64),
      waypoints: waypointsSchema,
      referenceWaypoints: waypointsSchema
        .optional()
        .describe(
          'Recorded joint states (same names and unit) to compare the simulated joints with, such as observation.state when driving with actions.',
        ),
      unit: z.enum(HOME_POSE_UNITS).default('radians'),
      mapping: jointMappingSchema.optional(),
      ignoreUnmatched: z
        .boolean()
        .default(false)
        .describe('Skip names with no scene joint instead of failing.'),
    })
    .optional()
    .describe(
      'Joint targets: one waypoint holds a constant target; several form a path, interpolated linearly. Names match like set_home_pose.',
    ),
  ...simulateShape,
});

export const replayDatasetInputSchema = z.object({
  datasetId: z.string().uuid().describe('Dataset id from list_datasets.'),
  episode: z.number().int().min(0).default(0),
  source: z
    .enum(['action', 'state'])
    .default('action')
    .describe('Drive the robots with the recorded actions (commands) or observed joint states.'),
  start: z.number().min(0).max(86_400).default(0).describe('Episode time to start from, seconds.'),
  seconds: z
    .number()
    .min(0.01)
    .max(60)
    .optional()
    .describe('How much of the episode to replay (at most 60 s); the rest of it when omitted.'),
  speed: z.number().min(0.1).max(4).default(1).describe('Playback speed; 1 is real time.'),
  unit: z
    .enum(HOME_POSE_UNITS)
    .default('so101-normalized')
    .describe('Unit of the recorded values, as for set_home_pose.'),
  mapping: jointMappingSchema.optional(),
  ...simulateShape,
});

export const resetSimulationInputSchema = z.object({});

export const getSceneInputSchema = z.object({
  include: z
    .array(z.enum(['mjcf', 'nodes', 'robots', 'runtime']))
    .max(4)
    .optional()
    .describe(
      'Sections to return; default mjcf, nodes, and runtime. robots lists each arm: base pose, joints (range, axis), actuators, sites, and reach.',
    ),
  kinds: z
    .array(z.enum(['body', 'geom', 'joint', 'light', 'camera', 'site', 'sensor']))
    .max(7)
    .optional()
    .describe('Only nodes of these kinds.'),
  names: z
    .array(z.string().min(1).max(100))
    .max(50)
    .optional()
    .describe('Only nodes whose name contains one of these (case-insensitive).'),
});

export const undoInputSchema = saveInputSchema.extend({
  steps: z.number().int().min(1).max(20).default(1),
});

export const redoInputSchema = undoInputSchema;

/** Leaves room for the JSON-RPC envelope under the server's 256 KiB request limit. */
export const MAX_MJCF_LENGTH = 240_000;
export const setMjcfInputSchema = saveInputSchema.extend({
  mjcf: z
    .string()
    .min(1)
    .max(MAX_MJCF_LENGTH)
    .describe(
      'The complete new MJCF document (start from get_scene include mjcf). Asset files it names must already be in the scene.',
    ),
});

export const listRevisionsInputSchema = z.object({});
const revisionId = z.string().min(1).max(100).describe('Revision id from list_revisions.');
export const restoreRevisionInputSchema = saveInputSchema.extend({ revisionId });

export const snapshotInputSchema = z.object({
  action: z
    .enum(['save', 'list', 'delete'])
    .optional()
    .describe('Default: save when a name is given, else list.'),
  name: name.optional().describe('Save point name (save, delete).'),
});

export const restoreSnapshotInputSchema = saveInputSchema.extend({
  name: name.describe('Save point from snapshot.'),
});

export const importDatasetInputSchema = z.object({
  path: z
    .string()
    .min(1)
    .max(1024)
    .describe(
      'File inside the server import folder (importFolder from list_datasets): a LeRobot v3 dataset zip.',
    ),
});

export const getSkillInputSchema = z.object({
  name: z.enum(['replicate_scene', 'replicate_from_dataset']),
  phase: z
    .enum(['intake', 'facts', 'build', 'robot', 'contact', 'validate'])
    .optional()
    .describe('A phase of replicate_from_dataset; the overview when omitted.'),
});

/** The user confirms each gate in the editor; agents can only propose. */
export const REPLICATION_GATES = ['facts', 'build', 'robot', 'contact', 'validate'] as const;
export type ReplicationGate = (typeof REPLICATION_GATES)[number];
const episodeIndexes = z.array(z.number().int().min(0)).max(20);
const source = z.enum(['user', 'recording', 'estimated']).describe('Where a value came from.');

export const replicationFactsSchema = z.object({
  task: z.string().min(1).max(500).describe('The recorded task, in one sentence.'),
  datasets: z
    .array(z.object({ id: datasetId, name: z.string().min(1).max(200) }))
    .min(1)
    .max(MAX_SHARED_DATASETS),
  episodes: z.object({
    fit: episodeIndexes.min(1).describe('Episodes to build and calibrate from.'),
    holdout: episodeIndexes
      .default([])
      .describe('Episodes kept out of calibration, to validate it.'),
  }),
  unit: z.enum(HOME_POSE_UNITS).describe('Unit of the recorded joint values.'),
  mapping: jointMappingSchema.optional(),
  robots: z
    .array(
      z.object({
        recordedPrefix: z
          .string()
          .max(100)
          .describe('Prefix of this arm in the recorded names, such as left_; empty for one arm.'),
        sceneRobot: z.string().max(100).describe('Scene robot (instance prefix or root body).'),
        catalogRobot: z.string().max(200).optional(),
      }),
    )
    .min(1)
    .max(8),
  table: z
    .object({
      width: z.number().positive().max(10),
      depth: z.number().positive().max(10),
      height: z.number().positive().max(3),
      source,
    })
    .optional()
    .describe('Table top size and floor-to-top height, meters.'),
  objects: z
    .array(
      z.object({
        name,
        description: z.string().max(300),
        size: z.array(z.number().positive().max(10)).min(1).max(3).optional(),
        massKg: z.number().positive().max(1000).optional(),
        material: z.string().max(100).optional(),
        source,
      }),
    )
    .max(32),
  cameras: z
    .array(
      z.object({
        datasetCamera,
        sceneCamera: name,
        mounted: z.boolean().default(false),
      }),
    )
    .max(8),
  success: z
    .array(successPredicateSchema)
    .max(16)
    .default([])
    .describe('How to tell the task worked in simulation (needed for contact calibration).'),
  targets: z
    .object({
      jointRmseDeg: z.number().positive().max(45).default(2),
      jointRmseMm: z.number().positive().max(100).default(5),
      successRate: z.number().min(0).max(1).default(0.8),
      edgeF1: z.number().min(0).max(1).default(0.5),
    })
    .default({ jointRmseDeg: 2, jointRmseMm: 5, successRate: 0.8, edgeF1: 0.5 }),
  openQuestions: z.array(z.string().max(300)).max(20).default([]),
  notes: z.string().max(2000).optional(),
});
export type ReplicationFacts = z.infer<typeof replicationFactsSchema>;

export const proposeReplicationInputSchema = z.object({
  gate: z.enum(REPLICATION_GATES),
  facts: replicationFactsSchema
    .optional()
    .describe('Required for the facts gate; giving new facts later reopens every gate after it.'),
  summary: z
    .string()
    .min(1)
    .max(4000)
    .describe('What you did or found, and what the user should check before confirming.'),
});

const calibrationTarget = z.enum(['joint', 'actuator', 'geom', 'body']);
const calibrationField = z.enum([
  'damping',
  'armature',
  'frictionloss',
  'kp',
  'kv',
  'friction',
  'mass',
]);
const tunableParameterSchema = z
  .object({ target: calibrationTarget, name, field: calibrationField })
  .describe(
    'joint damping/armature/frictionloss, actuator kp/kv (position servos), geom friction (sliding), body mass.',
  );
export const calibrationParameterSchema = tunableParameterSchema.extend({
  value: z.number().finite().min(0),
  inertial: z
    .object({
      pos: vector,
      quat: z.tuple([z.number(), z.number(), z.number(), z.number()]),
      mass: z.number().positive(),
      diaginertia: vector,
    })
    .optional()
    .describe('For body mass: the full inertial to write, as calibrate_physics returns it.'),
});
export type CalibrationParameter = z.infer<typeof calibrationParameterSchema>;

const replayShape = {
  datasetId: datasetId.optional().describe('Default: the first dataset in the confirmed facts.'),
  source: z
    .enum(['action', 'state'])
    .default('action')
    .describe(
      'Drive the robots with the recorded actions (commands) or the observed joint states.',
    ),
  unit: z.enum(HOME_POSE_UNITS).optional().describe('Default: the unit in the confirmed facts.'),
  mapping: jointMappingSchema.optional().describe('Default: the mapping in the confirmed facts.'),
  success: z
    .array(successPredicateSchema)
    .max(16)
    .optional()
    .describe('Default: the success predicates in the confirmed facts.'),
  drive: z
    .enum(['auto', 'kinematic'])
    .default('auto')
    .describe('auto: joints with a position servo are driven through it; kinematic: set directly.'),
};

export const replayEpisodesInputSchema = z.object({
  ...replayShape,
  episodes: episodeIndexes
    .min(1)
    .optional()
    .describe('Default: the fit episodes in the confirmed facts.'),
  seconds: z.number().min(0.1).max(600).optional().describe('Replay only the first seconds.'),
  parameters: z
    .array(calibrationParameterSchema)
    .max(200)
    .optional()
    .describe('Try these physics values for this run only, without changing the scene.'),
});

export const calibratePhysicsInputSchema = z.object({
  ...replayShape,
  stage: z
    .enum(['robot', 'contact'])
    .describe(
      'robot: servo gains and joint damping/armature so the joints track the recording. contact: object mass and friction so the task ends as recorded (needs success predicates).',
    ),
  episodes: episodeIndexes.min(1).optional().describe('Default: the fit episodes in the facts.'),
  holdout: episodeIndexes.optional().describe('Default: the holdout episodes in the facts.'),
  tune: z
    .array(tunableParameterSchema)
    .max(200)
    .optional()
    .describe(
      'Parameters to tune; by default every servo and driven joint (robot) or object (contact).',
    ),
  objects: z
    .array(name)
    .max(32)
    .optional()
    .describe('Contact stage: objects to tune (default all).'),
  maxEvaluations: z.number().int().min(1).max(400).default(80),
});

export const applyCalibrationInputSchema = saveInputSchema.extend({
  parameters: z
    .array(calibrationParameterSchema)
    .min(1)
    .max(200)
    .describe('Parameters from calibrate_physics (name, field, value, and inertial for bodies).'),
});

export const exportSceneBundleInputSchema = z.object({ uploadId: z.string().uuid() });

export const editorSceneSchema = z.object({
  projectId: z.number().int().positive(),
  sceneId: z.number().int().positive(),
});
export type EditorScene = z.infer<typeof editorSceneSchema>;

export const commandSchema = z.discriminatedUnion('tool', [
  z.object({ tool: z.literal('get_scene'), input: getSceneInputSchema }),
  z.object({ tool: z.literal('render_camera'), input: renderCameraInputSchema }),
  z.object({ tool: z.literal('check_scene'), input: checkSceneInputSchema }),
  z.object({ tool: z.literal('list_robots'), input: listRobotsInputSchema }),
  z.object({ tool: z.literal('apply_scene_operations'), input: editInputSchema }),
  z.object({ tool: z.literal('place_object'), input: placeObjectInputSchema }),
  z.object({ tool: z.literal('set_object_physics'), input: objectPhysicsInputSchema }),
  z.object({ tool: z.literal('set_home_pose'), input: setHomePoseInputSchema }),
  z.object({ tool: z.literal('save_scene'), input: saveInputSchema }),
  z.object({ tool: z.literal('add_robot'), input: robotInputSchema }),
  z.object({ tool: z.literal('add_table'), input: tableInputSchema }),
  z.object({ tool: z.literal('detect_table'), input: detectTableInputSchema }),
  z.object({ tool: z.literal('add_scan_table'), input: scanTableInputSchema }),
  z.object({ tool: z.literal('clean_splat'), input: cleanSplatInputSchema }),
  z.object({ tool: z.literal('list_assets'), input: assetListInputSchema }),
  z.object({ tool: z.literal('add_asset'), input: assetInputSchema }),
  z.object({ tool: z.literal('simulate'), input: simulateInputSchema }),
  z.object({ tool: z.literal('reset_simulation'), input: resetSimulationInputSchema }),
  z.object({ tool: z.literal('undo'), input: undoInputSchema }),
  z.object({ tool: z.literal('redo'), input: redoInputSchema }),
  z.object({ tool: z.literal('snapshot'), input: snapshotInputSchema }),
  z.object({ tool: z.literal('restore_snapshot'), input: restoreSnapshotInputSchema }),
  z.object({ tool: z.literal('set_mjcf'), input: setMjcfInputSchema }),
  z.object({ tool: z.literal('list_revisions'), input: listRevisionsInputSchema }),
  z.object({ tool: z.literal('restore_revision'), input: restoreRevisionInputSchema }),
  z.object({ tool: z.literal('rename_scene'), input: editorRenameSceneInputSchema }),
  z.object({ tool: z.literal('apply_calibration'), input: applyCalibrationInputSchema }),
  z.object({ tool: z.literal('export_scene_bundle'), input: exportSceneBundleInputSchema }),
]);

export type SceneOperation = z.infer<typeof sceneOperationSchema>;
export type RenderCameraInput = z.infer<typeof renderCameraInputSchema>;
/** What the editor returns for `render_camera`; the server sends `image` as MCP image content. */
export interface RenderCameraResult {
  image: string;
  mimeType: 'image/png';
  width: number;
  height: number;
  camera: string | null;
  fovy: number;
  clipping: { near: number; far: number };
  splat: 'none' | 'hidden' | 'shown' | 'failed';
}
export type EditorCommand = z.infer<typeof commandSchema>;
export interface CommandResult {
  data?: unknown;
  error?: string;
}
export interface PendingCommand {
  id: string;
  remainingMs: number;
  command: EditorCommand;
}
