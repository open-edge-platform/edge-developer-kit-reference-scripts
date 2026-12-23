// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';

import { requestOrigin } from '../http/requestOrigin';
import {
  appStatus,
  createProject,
  createScene,
  deleteProject,
  deleteScene,
  duplicateScene,
  listProjects,
  listScenes,
  listTemplates,
  openScene,
  renameStoredScene,
  saveAsTemplate,
  updateProject,
} from './appTools';
import { dispatchCommand, editorScene, exposedTools, openSceneIds } from './bridge';
import {
  appStatusInputSchema,
  applyCalibrationInputSchema,
  assetInputSchema,
  assetListInputSchema,
  calibratePhysicsInputSchema,
  checkSceneInputSchema,
  compareWithDatasetInputSchema,
  createProjectInputSchema,
  createSceneInputSchema,
  datasetFrameInputSchema,
  datasetStateInputSchema,
  deleteProjectInputSchema,
  deleteSceneInputSchema,
  detectTableInputSchema,
  duplicateSceneInputSchema,
  fitCameraInputSchema,
  getSkillInputSchema,
  listRevisionsInputSchema,
  listTemplatesInputSchema,
  proposeReplicationInputSchema,
  redoInputSchema,
  renameSceneInputSchema,
  replayEpisodesInputSchema,
  restoreRevisionInputSchema,
  saveAsTemplateInputSchema,
  scanTableInputSchema,
  cleanSplatInputSchema,
  pixelToWorldInputSchema,
  editInputSchema,
  getSceneInputSchema,
  importDatasetInputSchema,
  MAX_PATH_WAYPOINTS,
  removeDatasetInputSchema,
  replayDatasetInputSchema,
  resetSimulationInputSchema,
  restoreSnapshotInputSchema,
  setMjcfInputSchema,
  simulateInputSchema,
  snapshotInputSchema,
  undoInputSchema,
  updateProjectInputSchema,
  imageJobInputSchema,
  imageJobStartSchema,
  importRobotInputSchema,
  listRobotsInputSchema,
  listProjectsInputSchema,
  listScenesInputSchema,
  objectPhysicsInputSchema,
  openSceneInputSchema,
  placeObjectInputSchema,
  RENDER_CAMERA_MAX_SIZE,
  renderCameraInputSchema,
  robotImportJobInputSchema,
  robotInputSchema,
  saveInputSchema,
  setHomePoseInputSchema,
  tableInputSchema,
  type EditorCommand,
  type McpToolName,
  type RenderCameraResult,
  type ReplicationFacts,
} from './contracts';
import { fitCamera, pixelToWorld } from './cameraFit';
import {
  compareWithFrame,
  datasetFrames,
  datasetImportFolder,
  datasetRoot,
  datasetTrajectory,
  importDatasetFromFolder,
  listDatasets,
  removeDataset,
} from './datasets';
import { getImageJob, listImages, shareImage, startImageJob } from './imageJobs';
import { getRobotImportJob, listSharedRobots, startRobotImport } from './robotImports';
import { runReplayWorker } from './replay';
import {
  describeReplication,
  proposeReplication,
  readReplication,
  recordRun,
  requireGate,
  targetCheck,
  type ReplicationPlan,
} from './replication';
import {
  MCP_SKILLS,
  readSkill,
  readSkillPhase,
  REPLICATION_PHASES,
  skillPrompt,
  type McpSkillName,
} from './skills';

/** Episodes list_datasets shows per dataset; episodeSummary covers the rest. */
const LISTED_EPISODES = 10;

/** Argument mistakes the editor would reject, caught before the round trip to the browser tab. */
export function argumentProblem(command: EditorCommand): string | null {
  if (command.tool === 'render_camera') {
    const { camera, view } = command.input;
    if ((camera === undefined) === (view === undefined)) {
      return 'Give exactly one of camera (a scene camera name) or view (a free view).';
    }
  }
  if (command.tool === 'place_object') {
    const { at, on, beside } = command.input;
    if ([at, on, beside].filter((value) => value !== undefined).length !== 1) {
      return 'Give exactly one of at, on, or beside.';
    }
  }
  if (command.tool === 'set_object_physics') {
    const input = command.input;
    if (input.largestDimension !== undefined && input.scale !== undefined) {
      return 'Give largestDimension or scale, not both.';
    }
    if (
      [
        input.category,
        input.collision,
        input.largestDimension,
        input.scale,
        input.mass,
        input.friction,
      ].every((value) => value === undefined)
    ) {
      return 'Give at least one of category, collision, largestDimension, scale, mass, or friction.';
    }
  }
  if (command.tool === 'snapshot') {
    const { action, name } = command.input;
    if ((action === 'delete' || action === 'save') && !name) {
      return `Give a name to ${action} a save point.`;
    }
  }
  return null;
}

/** Tools that change the scene; while a replication plan waits for its facts, they are refused. */
const SCENE_EDITS: ReadonlySet<EditorCommand['tool']> = new Set([
  'apply_scene_operations',
  'place_object',
  'set_object_physics',
  'set_home_pose',
  'add_table',
  'add_scan_table',
  'clean_splat',
  'add_robot',
  'add_asset',
  'undo',
  'redo',
  'restore_snapshot',
  'set_mjcf',
  'restore_revision',
]);

export async function handleMcpRequest(request: Request, editorToken: string): Promise<Response> {
  const server = new McpServer(
    { name: 'physical-ai-scene-builder', version: '0.1.2' },
    {
      instructions:
        'You control the Physical AI Scene Builder app the user has open in the browser. Call get_app_status first: it shows the scene editor the user is working in. To work elsewhere, use list_projects/create_project, list_scenes/create_scene, and open_scene; scene tools always act on the active scene editor. Author the scene in that editor. First call get_scene. Coordinates are MuJoCo Z-up in meters, mass in kg. Read the compiler angle unit and existing MJCF. Use add_table for fixed four-legged tables and list_robots/add_robot for catalog robots such as SO101 or robots already imported from USD or MJCF, and list_assets/add_asset for saved library objects, including image-to-3D generated objects. To bring in a new USD or MJCF robot the user shared as a ZIP, call list_shared_robots, import_robot, poll get_robot_import_job, then add_robot with the new robot id and a position. To generate a new object from an image, call list_images, start_image_to_3d, poll get_image_to_3d_job until it finishes, then add_asset with its libraryAssetId. Position the robot root on the tabletop using apply_scene_operations after reading get_scene. In a scanned room (splat backdrop), call detect_table and add_scan_table so objects have a table to rest on; scan surfaces do not collide by themselves. Use place_object to set objects down on tables or beside each other instead of computing heights, and set_object_physics to give generated objects their real-world size and mass. To check your work, call render_camera for a scene camera (or a free view) and compare the image with the photo the user shared; it shows exactly what recordings capture. Before save_scene, call check_scene and fix its errors (overlaps, falling or unreachable objects). Use small atomic batches, inspect the returned revision after every edit, and save_scene when finished. Do not claim physical reachability from compilation alone: check it with check_scene, then simulate (drive joints along a path and test success predicates) or replay_dataset (drive the robots with a recording). The browser must stay open in Build mode; if it reloads, MCP reconnects with the same token. undo reverses agent edits, and snapshot/restore_snapshot keep named save points. To recreate a photographed workspace for a task, first read the skill resource skill://replicate-scene and follow it. To recreate the workspace of real robot recordings (LeRobot v3 datasets the user shared; see list_datasets) and calibrate its physics, call get_replication and follow skill://replicate-from-dataset (also get_skill): it runs in phases, and the user confirms each one in the editor before the next.',
    },
  );
  const exposed = exposedTools(editorToken);
  // Hidden tools are never registered, so they are absent from tools/list and calls fail as unknown.
  const expose = (name: McpToolName) => exposed.has(name);
  const failure = (error: unknown) => ({
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
      },
    ],
    isError: true,
  });
  // Image-to-3D runs on the server for minutes, outside the browser command relay and its timeout.
  const local = async (run: () => unknown) => {
    try {
      return { content: [{ type: 'text' as const, text: JSON.stringify(await run()) }] };
    } catch (error) {
      return failure(error);
    }
  };
  const execute = async (command: EditorCommand) => {
    const invalid = argumentProblem(command);
    if (invalid) return failure(new Error(invalid));
    if (SCENE_EDITS.has(command.tool)) {
      const scene = editorScene(editorToken);
      try {
        requireGate(scene && (await readReplication(scene)), 'facts', 'Editing the scene');
      } catch (error) {
        return failure(error);
      }
    }
    const result = await dispatchCommand(editorToken, command);
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(result.error ? { error: result.error } : result.data),
        },
      ],
      isError: Boolean(result.error),
    };
  };
  /** Runs `simulate` in the editor; rendered frames come back as image content. */
  const simulate = async (input: z.infer<typeof simulateInputSchema>, extra?: object) => {
    const result = await dispatchCommand(editorToken, { tool: 'simulate', input });
    if (result.error) return failure(new Error(result.error));
    const { frames, ...details } = result.data as {
      frames: (RenderCameraResult & { time: number })[];
      stable?: boolean;
      steps?: number;
    };
    const unstable =
      details.stable === false
        ? {
            warning: `The simulation became unstable after ${details.steps ?? '?'} steps and stopped early, so these results cover only the start of the run. Run check_scene and fix overlaps, extreme masses, or objects inside the robot first.`,
          }
        : {};
    return {
      ...(details.stable === false ? { isError: true } : {}),
      content: [
        ...frames.map((frame) => ({
          type: 'image' as const,
          data: frame.image,
          mimeType: frame.mimeType,
        })),
        {
          type: 'text' as const,
          text: JSON.stringify({
            ...unstable,
            ...extra,
            ...details,
            frames: frames.map(({ image: _image, ...frame }) => frame),
          }),
        },
      ],
    };
  };
  if (expose('get_app_status'))
    server.registerTool(
      'get_app_status',
      {
        description:
          'See whether MCP is on, which scene editors the user has open in the browser (project and scene ids), and which one is active. Scene tools act on the active editor.',
        inputSchema: appStatusInputSchema,
        annotations: { readOnlyHint: true },
      },
      () => local(() => appStatus()),
    );
  if (expose('list_projects'))
    server.registerTool(
      'list_projects',
      {
        description: 'List projects (most recently updated first) with their ids.',
        inputSchema: listProjectsInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) => local(() => listProjects(input)),
    );
  if (expose('create_project'))
    server.registerTool(
      'create_project',
      {
        description: 'Create a project; returns its id for create_scene.',
        inputSchema: createProjectInputSchema,
      },
      (input) => local(() => createProject(input)),
    );
  if (expose('update_project'))
    server.registerTool(
      'update_project',
      {
        description: 'Rename a project or change its description (an empty string clears it).',
        inputSchema: updateProjectInputSchema,
        annotations: { idempotentHint: true },
      },
      (input) => local(() => updateProject(input)),
    );
  if (expose('delete_project'))
    server.registerTool(
      'delete_project',
      {
        description:
          'Permanently delete a project with all its scenes, imported robots, and private uploads. Give its exact name to confirm. Refused while any of its scenes is open in the browser. Ask the user before calling it: it cannot be undone.',
        inputSchema: deleteProjectInputSchema,
        annotations: { destructiveHint: true },
      },
      (input) => local(() => deleteProject(input)),
    );
  if (expose('list_scenes'))
    server.registerTool(
      'list_scenes',
      {
        description: 'List the scenes of a project (most recently updated first) with their ids.',
        inputSchema: listScenesInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) => local(() => listScenes(input)),
    );
  if (expose('create_scene'))
    server.registerTool(
      'create_scene',
      {
        description:
          'Create a scene in a project, empty (a floor plane) or as a copy of a template from list_templates, and, by default, open it in the browser so scene tools work on it.',
        inputSchema: createSceneInputSchema,
      },
      (input, extra) => local(() => createScene(input, extra.signal)),
    );
  if (expose('open_scene'))
    server.registerTool(
      'open_scene',
      {
        description:
          "Open a saved scene in the user's browser tab and wait until its editor is ready, so scene tools act on it. The user's tab leaves the page it was on.",
        inputSchema: openSceneInputSchema,
      },
      (input, extra) => local(() => openScene(input.sceneId, extra.signal)),
    );
  if (expose('rename_scene'))
    server.registerTool(
      'rename_scene',
      {
        description:
          'Rename a scene. A scene open in the active editor is renamed there too, so its next save keeps the name; one open in another tab is refused.',
        inputSchema: renameSceneInputSchema,
        annotations: { idempotentHint: true },
      },
      async ({ sceneId, name }) => {
        if (editorScene(editorToken)?.sceneId === sceneId)
          return execute({ tool: 'rename_scene', input: { name } });
        if (openSceneIds().includes(sceneId))
          return failure(
            new Error(
              'The scene is open in another browser tab. Ask the user to switch to it, then try again.',
            ),
          );
        return local(() => renameStoredScene(sceneId, name));
      },
    );
  if (expose('duplicate_scene'))
    server.registerTool(
      'duplicate_scene',
      {
        description:
          'Copy the last saved version of a scene (MJCF, scanned backdrop, uploads) into the same or another project. Call save_scene first to include unsaved editor changes.',
        inputSchema: duplicateSceneInputSchema,
      },
      (input, extra) => local(() => duplicateScene(input, extra.signal)),
    );
  if (expose('delete_scene'))
    server.registerTool(
      'delete_scene',
      {
        description:
          'Permanently delete a scene and its runtime data. Give its exact name to confirm. Refused while the scene is open in the browser. Ask the user before calling it: it cannot be undone.',
        inputSchema: deleteSceneInputSchema,
        annotations: { destructiveHint: true },
      },
      (input) => local(() => deleteScene(input)),
    );
  if (expose('list_templates'))
    server.registerTool(
      'list_templates',
      {
        description: 'List scene templates (by name) for create_scene templateId.',
        inputSchema: listTemplatesInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) => local(() => listTemplates(input)),
    );
  if (expose('save_as_template'))
    server.registerTool(
      'save_as_template',
      {
        description:
          'Save a copy of the last saved version of a scene as a template, like Save as template in the editor. Call save_scene first to include unsaved changes.',
        inputSchema: saveAsTemplateInputSchema,
      },
      (input) => local(() => saveAsTemplate(input)),
    );
  if (expose('get_scene'))
    server.registerTool(
      'get_scene',
      {
        description:
          'Read the attached working scene, MJCF, node names, current revision, and editor status. Includes unsaved changes. Compiled body and camera nodes include their live position, quaternion [w, x, y, z], and column-major worldMatrix in MuJoCo Z-up coordinates; use these live poses rather than assuming the robot is at zero joint angles when positioning cameras. include picks sections (mjcf, nodes, robots, runtime; default mjcf, nodes, runtime), kinds and names filter nodes. robots lists each robot: base (fixed arm or floating quadruped/humanoid), base pose, joints (axis, range, value), actuators, sites, tool site, and reach (arms only). runtime reports the browser MuJoCo heap and mesh counts.',
        inputSchema: getSceneInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) => execute({ tool: 'get_scene', input }),
    );
  if (expose('render_camera'))
    server.registerTool(
      'render_camera',
      {
        description:
          "Render a PNG image of the working scene from a named scene camera (exactly what that camera records: resolution, field of view, clipping, MuJoCo lighting, and the scanned room backdrop) or from a free view (position, target, fovy). Use it to compare the scene with the user's photo and to check placements. Renders take a few seconds; the editor tab must be visible.",
        inputSchema: renderCameraInputSchema,
        annotations: { readOnlyHint: true },
      },
      async (input) => {
        const invalid = argumentProblem({ tool: 'render_camera', input });
        if (invalid) return failure(new Error(invalid));
        const result = await dispatchCommand(editorToken, { tool: 'render_camera', input });
        if (result.error) {
          return {
            content: [{ type: 'text' as const, text: JSON.stringify({ error: result.error }) }],
            isError: true,
          };
        }
        const { image, mimeType, ...details } = result.data as RenderCameraResult;
        return {
          content: [
            { type: 'image' as const, data: image, mimeType },
            { type: 'text' as const, text: JSON.stringify(details) },
          ],
        };
      },
    );
  if (expose('fit_camera'))
    server.registerTool(
      'fit_camera',
      {
        description:
          'Estimate the camera that took a photo from where known world points appear in it, such as the table-top corners (after add_table or add_scan_table) and optionally the robot base. When some corners are outside the photo, add lines: a table edge (its two world corners) and any two pixels along it in the photo; 2 corners plus 2 edge lines are enough. Returns a world position, target, and fovy ready for add_camera or aim_camera, the per-point (and per-line) pixel error (a few pixels is a good fit; large errors mean a mismatched point order or table size), rollDegrees (the photo tilt a level camera leaves out), and a warning for an ambiguous or implausible lens. Pass fovy when the lens is known. Pure calculation: it does not change the scene.',
        inputSchema: fitCameraInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) => local(() => fitCamera(input)),
    );
  if (expose('pixel_to_world'))
    server.registerTool(
      'pixel_to_world',
      {
        description:
          "Where photo pixels lie on a horizontal surface, through the camera fit_camera returned: each pixel's ray meets z = planeZ (the table top). Use it to place objects where the photo shows them (place_object at the returned X, Y). A pixel above the horizon returns null. Pure calculation.",
        inputSchema: pixelToWorldInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) => local(() => pixelToWorld(input)),
    );
  if (expose('check_scene'))
    server.registerTool(
      'check_scene',
      {
        description:
          "Check the working scene for problems that make data generation fail: objects starting inside other geometry, objects that fall or slide when simulated for settleSeconds (the scene is restored afterwards), objects beyond or near the edge of a robot arm's reach, arms without a tool site (their reach cannot be measured), objects no camera sees, and missing or unnamed cameras. graspApproach any accepts side grasps; sharedPoints checks where several arms must meet (handovers, assembly). allowContacts lists intended contact (stacking, a part seated in a fixture) that is not reported as an overlap. Each issue has a level (error or warning), the node name, and a fix you can apply with the scene tools. ok is false when any error remains. It checks the scene, not the task: use simulate or replay_dataset for that.",
        inputSchema: checkSceneInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) => execute({ tool: 'check_scene', input }),
    );
  if (expose('apply_scene_operations'))
    server.registerTool(
      'apply_scene_operations',
      {
        description:
          'Add dynamic objects or fixed furniture, world cameras (add_camera; move and re-aim an existing one in place with aim_camera), body-mounted cameras (add_mounted_camera), lights, and open-top containers (add_container: a tray or round bowl with a placement target, named container for pick-and-place; resize_container changes its size in place); edit attributes; delete or duplicate existing named nodes. Mounted camera position and quaternion are in the named parent body local frame, so the camera follows the robot link. Sizes use native MuJoCo conventions, NOT full dimensions. One atomic compile-before-commit batch and undo entry. Returns the new revision and the names of created and removed nodes (new bodies may get an asset_ prefix or a _2 suffix).',
        inputSchema: editInputSchema,
        annotations: { destructiveHint: true, idempotentHint: true },
      },
      (input) => execute({ tool: 'apply_scene_operations', input }),
    );
  if (expose('set_mjcf'))
    server.registerTool(
      'set_mjcf',
      {
        description:
          'Replace the whole working MJCF document, like editing the source in the MJCF panel: for edits the other tools do not cover (sensors, sites, joints, materials, includes, options). Start from get_scene include mjcf and keep everything you do not mean to change; the generated splat backdrop body stays locked. The document must compile, or nothing changes. One undo entry; save_scene afterwards.',
        inputSchema: setMjcfInputSchema,
        annotations: { destructiveHint: true, idempotentHint: true },
      },
      (input) => execute({ tool: 'set_mjcf', input }),
    );
  if (expose('place_object'))
    server.registerTool(
      'place_object',
      {
        description:
          'Move a top-level object and set it down resting on whatever is below it (found by casting rays under its footprint; the splat backdrop is ignored). Give exactly one of: at (world X, Y), on (a body or world geom such as a scan table; its centre plus offset), or beside (another object, a world X, Y direction, and a gap). yaw sets an upright orientation in degrees. Reports the support it rests on. One undo entry; returns the new revision.',
        inputSchema: placeObjectInputSchema,
        annotations: { destructiveHint: false, idempotentHint: true },
      },
      (input) => execute({ tool: 'place_object', input }),
    );
  if (expose('set_object_physics'))
    server.registerTool(
      'set_object_physics',
      {
        description:
          "Set an object's real-world physics: largestDimension (meters) or scale resizes it uniformly while keeping its bottom on its support (meshes get a copy of their own, so other objects keep their size); mass (kg) is spread over its colliding geoms; friction sets sliding (or [sliding, torsional, rolling]) friction. category (cube, mug, plate, ...) fills in a typical size, mass, and friction for whatever you leave out; prefer a size measured from the photo. collision box or cylinder replaces a mesh object's collision mesh with a fitted primitive (steadier grasps; cylinder for mugs, cans, bottles), mesh restores it. Returns the resulting dimensions and mass.",
        inputSchema: objectPhysicsInputSchema,
        annotations: { destructiveHint: false, idempotentHint: true },
      },
      (input) => execute({ tool: 'set_object_physics', input }),
    );
  if (expose('set_home_pose'))
    server.registerTool(
      'set_home_pose',
      {
        description:
          "Set the robot's reset pose (Simulate > Reset and Evaluate's Scene reset pose start there; saved with the scene) and move the arm to it, so renders show the arm as recorded. Give recorded joint values, such as get_dataset_state returns, and their unit. Names like shoulder_pan.pos match the scene joint or its namespaced robot_N__ copy; mapping maps other names (prefixes such as left_ -> robot_2_3__, exact joints) and scales values (a 0-1 gripper onto finger travel). Values outside a joint's range are rejected, which usually means the wrong unit. Returns the new revision.",
        inputSchema: setHomePoseInputSchema,
        annotations: { destructiveHint: false, idempotentHint: true },
      },
      (input) => execute({ tool: 'set_home_pose', input }),
    );
  if (expose('save_scene'))
    server.registerTool(
      'save_scene',
      {
        description:
          'Save the current compiled scene and assets to the project. Read get_scene first and use its revision.',
        inputSchema: saveInputSchema,
        annotations: { destructiveHint: false, idempotentHint: true },
      },
      (input) => execute({ tool: 'save_scene', input }),
    );
  if (expose('list_robots'))
    server.registerTool(
      'list_robots',
      {
        description:
          'Browse the robot catalog before adding a robot: the built-in SO-101 and the USD and MJCF robots imported into this project. Each entry has its id, format (built-in, usd, mjcf), and base (floating or fixed, for imports). Filter with format. Paginated, 24 robots per page.',
        inputSchema: listRobotsInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) => execute({ tool: 'list_robots', input }),
    );
  if (expose('add_table'))
    server.registerTool(
      'add_table',
      {
        description:
          'Add a fixed four-legged table as one body and undo entry. Dimensions are FULL width, depth, and floor-to-tabletop height in meters (not MuJoCo half-extents). Position is the floor-level center. topThickness must be less than height; two leg widths must fit within width and depth. Default tabletop is at Z=0.75. Returns the new revision and the table body name in created.',
        inputSchema: tableInputSchema,
        annotations: { destructiveHint: false, idempotentHint: true },
      },
      (input) => execute({ tool: 'add_table', input }),
    );
  if (expose('detect_table'))
    server.registerTool(
      'detect_table',
      {
        description:
          'Find flat table tops in the scanned room (splat backdrop) from its heightfield and propose collision tables: centre, size, yaw (degrees, from the table edges), top height, area, fill (how much of the rectangle is scanned surface), flatness, and distance from the robot. With a robot, only surface within workspaceRadius of its base is used and proposals nearest the robot come first. Scans of dark or shiny tops have holes, so check a proposal with render_camera before add_scan_table. Read-only.',
        inputSchema: detectTableInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) =>
        input.minHeight >= input.maxHeight
          ? failure(
              new Error(
                `minHeight (${input.minHeight} m) must be below maxHeight (${input.maxHeight} m).`,
              ),
            )
          : execute({ tool: 'detect_table', input }),
    );
  if (expose('add_scan_table'))
    server.registerTool(
      'add_scan_table',
      {
        description:
          'Add a hidden collision table (a scan_table box, invisible in camera images) whose top is at top, centred on center with size and yaw, so objects rest on the scanned table. Use the values from detect_table. One undo entry; returns the new revision.',
        inputSchema: scanTableInputSchema,
        annotations: { destructiveHint: false, idempotentHint: true },
      },
      (input) => execute({ tool: 'add_scan_table', input }),
    );
  if (expose('clean_splat'))
    server.registerTool(
      'clean_splat',
      {
        description:
          "Clean up the scanned room (splat backdrop): crop it to a world box or 'tables' (the scan tables plus a margin), hide faint Gaussians (minOpacity), and removeFloaters. Omitted fields keep their current setting. Camera renders, collision, and recordings all use the result. Returns the cleanup (body-frame crop) and how many visible Gaussians it hides. One undo entry.",
        inputSchema: cleanSplatInputSchema,
        annotations: { destructiveHint: false, idempotentHint: true },
      },
      (input) => execute({ tool: 'clean_splat', input }),
    );
  if (expose('add_robot'))
    server.registerTool(
      'add_robot',
      {
        description:
          'Add a catalog robot (built-in or imported from USD or MJCF) using the editor asset download and namespacing workflow. position is the robot root in world meters and yaw its heading in degrees; without them it goes to the origin or the first scanned table top. A floating-base robot (a quadruped or humanoid) rests on that Z; a fixed-base arm has its root there. Returns bodyName, the created node names, and the new revision.',
        inputSchema: robotInputSchema,
        annotations: { destructiveHint: false, idempotentHint: true },
      },
      (input) => execute({ tool: 'add_robot', input }),
    );
  if (expose('list_shared_robots'))
    server.registerTool(
      'list_shared_robots',
      {
        description:
          'List the USD or MJCF robot ZIPs shared with you for import. The user shares one from the editor MCP dialog (Share robot ZIP). If your client has a shell and the user gives you the MCP token, you can also upload one with: curl -H "Authorization: Bearer <token>" -H "Content-Type: application/zip" -H "X-Robot-Name: robot.zip" --data-binary @robot.zip <uploadUrl>. The ZIP holds one robot (a USD robot such as go2.usd with its layers, or one MuJoCo MJCF model folder), at most 1 GB, and lasts only for this MCP connection. Then call import_robot.',
        inputSchema: z.object({}),
        annotations: { readOnlyHint: true },
      },
      () =>
        local(() => ({
          robots: listSharedRobots(editorToken),
          uploadUrl: `${requestOrigin(request)}/api/mcp/robots`,
        })),
    );
  if (expose('import_robot'))
    server.registerTool(
      'import_robot',
      {
        description:
          'Convert a shared USD or MJCF robot ZIP (list_shared_robots) into a robot of the current project. Returns a job immediately; conversion takes seconds to minutes, so poll get_robot_import_job. The robot is then listed by list_robots and added to the scene with add_robot. It is saved to the project, not the scene.',
        inputSchema: importRobotInputSchema,
        annotations: { destructiveHint: false, idempotentHint: true },
      },
      (input) => local(() => startRobotImport(editorToken, input)),
    );
  if (expose('get_robot_import_job'))
    server.registerTool(
      'get_robot_import_job',
      {
        description:
          'Read a robot import job: status (running, succeeded, failed), stage, error, and when succeeded the robot (id, name), its summary (bodies, joints, actuators, floatingBase) and the converter warnings (for example joints that start away from zero, or content that was not converted). Pass robot.id to add_robot.',
        inputSchema: robotImportJobInputSchema,
        annotations: { readOnlyHint: true },
      },
      ({ jobId }) => local(() => getRobotImportJob(editorToken, jobId)),
    );
  if (expose('list_assets'))
    server.registerTool(
      'list_assets',
      {
        description:
          'Browse saved library objects: image-to-3D generated objects, uploaded meshes, saved primitives, and custom shapes. Paginated, 24 per page. Only objects with placeable=true can be added.',
        inputSchema: assetListInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) => execute({ tool: 'list_assets', input }),
    );
  if (expose('add_asset'))
    server.registerTool(
      'add_asset',
      {
        description:
          'Add a saved library object from list_assets using the editor Asset Browser workflow. Position is the object origin in world coordinates (default [0, 0, 0.5]). Returns the created node names and the new revision.',
        inputSchema: assetInputSchema,
        annotations: { destructiveHint: false, idempotentHint: true },
      },
      (input) => execute({ tool: 'add_asset', input }),
    );
  if (expose('list_images'))
    server.registerTool(
      'list_images',
      {
        description:
          'List images shared with you for image-to-3D. The user shares images from the editor MCP dialog. If your client has a shell and the user gives you the MCP token, you can also upload one with: curl -H "Authorization: Bearer <token>" -F image=@photo.png <uploadUrl>. Images are PNG, JPEG, or WebP up to 20 MB and last only for this MCP connection.',
        inputSchema: z.object({}),
        annotations: { readOnlyHint: true },
      },
      () =>
        local(() => ({
          images: listImages(editorToken),
          uploadUrl: `${requestOrigin(request)}/api/mcp/images`,
        })),
    );
  if (expose('start_image_to_3d'))
    server.registerTool(
      'start_image_to_3d',
      {
        description:
          'Start generating a textured library object from a shared image with TRELLIS.2. Returns a job immediately; generation takes minutes. Poll get_image_to_3d_job every 10-30 seconds. Requires the user to have started the image-to-3D service. One generation runs at a time.',
        inputSchema: imageJobStartSchema,
        annotations: { destructiveHint: false, idempotentHint: true },
      },
      (input) => local(() => startImageJob(editorToken, input)),
    );
  if (expose('get_image_to_3d_job'))
    server.registerTool(
      'get_image_to_3d_job',
      {
        description:
          'Read an image-to-3D job: status (running, succeeded, failed), current stage, recent logs, and error. When succeeded, call add_asset with libraryAssetId to place the object.',
        inputSchema: imageJobInputSchema,
        annotations: { readOnlyHint: true },
      },
      ({ jobId }) => local(() => getImageJob(editorToken, jobId)),
    );
  if (expose('list_datasets'))
    server.registerTool(
      'list_datasets',
      {
        description:
          'List the real robot recordings the user shared: LeRobot v3 datasets, with fps, robot type, cameras (key, size), joint names, and episodes (length, task). The user shares them from the editor MCP dialog. If your client has a shell and the user gives you the MCP token, you can also upload one with: curl -H "Authorization: Bearer <token>" -H "Content-Type: application/zip" --data-binary @recording.zip <uploadUrl>; without a shell, import_dataset reads files the user put in importFolder. Up to 3 at a time (remove_dataset frees a slot); they last for this MCP connection, including editor reloads.',
        inputSchema: z.object({}),
        annotations: { readOnlyHint: true },
      },
      () =>
        local(() => ({
          datasets: listDatasets(editorToken).map(({ episodes, ...dataset }) => {
            const lengths = episodes.map((episode) => episode.durationSeconds);
            return {
              ...dataset,
              episodeSummary: episodes.length
                ? {
                    count: episodes.length,
                    indexes: `${episodes[0].index}-${episodes.at(-1)!.index}`,
                    shortestSeconds: Math.min(...lengths),
                    longestSeconds: Math.max(...lengths),
                    tasks: [...new Set(episodes.flatMap((episode) => episode.tasks))].slice(0, 10),
                  }
                : null,
              // A long recording would flood the reply; the first few show the shape.
              episodes: episodes.slice(0, LISTED_EPISODES),
              ...(episodes.length > LISTED_EPISODES
                ? { episodesOmitted: episodes.length - LISTED_EPISODES }
                : {}),
            };
          }),
          uploadUrl: `${requestOrigin(request)}/api/mcp/datasets`,
          importFolder: datasetImportFolder(),
        })),
    );
  if (expose('get_dataset_frame'))
    server.registerTool(
      'get_dataset_frame',
      {
        description:
          "Return the recording's camera images at a moment of an episode (time 0 is the start layout to rebuild), with their pixel sizes and the joint state at that frame. Use them like photos: fit_camera with table-corner pixels, pixel_to_world for object footprints. share adds them to list_images for image-to-3D. Takes a few seconds.",
        inputSchema: datasetFrameInputSchema,
        annotations: { readOnlyHint: true },
      },
      async (input) => {
        try {
          const frames = await datasetFrames(editorToken, input);
          const trajectory = await datasetTrajectory(
            editorToken,
            input.datasetId,
            frames.episode,
          ).catch(() => null);
          const shared = input.share
            ? frames.cameras.map(
                (camera) =>
                  shareImage(
                    editorToken,
                    new File(
                      [new Uint8Array(camera.png)],
                      `episode-${frames.episode}-${camera.name}-${frames.time}s.png`,
                      { type: 'image/png' },
                    ),
                    'agent',
                  ).id,
              )
            : [];
          const row = trajectory?.state?.[Math.min(frames.frameIndex, trajectory.frames - 1)];
          return {
            content: [
              ...frames.cameras.map((camera) => ({
                type: 'image' as const,
                data: camera.png.toString('base64'),
                mimeType: 'image/png',
              })),
              {
                type: 'text' as const,
                text: JSON.stringify({
                  episode: frames.episode,
                  time: frames.time,
                  frameIndex: frames.frameIndex,
                  ...(frames.note ? { note: frames.note } : {}),
                  cameras: frames.cameras.map(({ png: _png, ...camera }, index) => ({
                    ...camera,
                    ...(shared[index] ? { sharedImageId: shared[index] } : {}),
                  })),
                  ...(trajectory && row
                    ? { state: { names: trajectory.stateNames, values: row } }
                    : {}),
                }),
              },
            ],
          };
        } catch (error) {
          return failure(error);
        }
      },
    );
  if (expose('get_dataset_state'))
    server.registerTool(
      'get_dataset_state',
      {
        description:
          "Read the recorded joint state (observation.state) and action at a frame of an episode (frame 0 is the start pose), with each joint's range over the episode. LeRobot SO-101 recordings are in so101-normalized units (joints -100..100 over the calibrated range, gripper 0..100) unless recorded with use_degrees. Pass the state to set_home_pose to start the simulated robot where the real one started.",
        inputSchema: datasetStateInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) =>
        local(async () => {
          const trajectory = await datasetTrajectory(editorToken, input.datasetId, input.episode);
          if (!trajectory.state) throw new Error('This recording has no observation.state.');
          if (input.frame >= trajectory.frames) {
            throw new Error(
              `Episode ${input.episode} has ${trajectory.frames} frames; use frame 0-${trajectory.frames - 1}.`,
            );
          }
          const pair = (names: string[], values: number[] | undefined) =>
            values ? Object.fromEntries(names.map((name, index) => [name, values[index]])) : null;
          return {
            episode: trajectory.episode,
            frame: input.frame,
            frames: trajectory.frames,
            fps: trajectory.fps,
            time: trajectory.timestamps[input.frame],
            state: pair(trajectory.stateNames, trajectory.state[input.frame]),
            action: pair(trajectory.actionNames, trajectory.action?.[input.frame]),
            stateRange: trajectory.stateRange
              ? {
                  min: pair(trajectory.stateNames, trajectory.stateRange.min),
                  max: pair(trajectory.stateNames, trajectory.stateRange.max),
                }
              : null,
          };
        }),
    );
  if (expose('compare_with_dataset'))
    server.registerTool(
      'compare_with_dataset',
      {
        description:
          "Render a scene camera at the recording camera's size and score it against the recorded frame: edgeF1 (0-1, how well edges line up), edge precision and recall, meanAbsDifference, and brightnessRatio (render over real; above 1 means the render is brighter). Returns one image: [real | render | overlay], where real edges are red, rendered edges cyan, and matching edges white. Set the reset pose from the same frame first (set_home_pose) so the arm matches. The editor tab must be visible.",
        inputSchema: compareWithDatasetInputSchema,
        annotations: { readOnlyHint: true },
      },
      async (input) => {
        try {
          const frames = await datasetFrames(editorToken, {
            datasetId: input.datasetId,
            episode: input.episode,
            time: input.time,
            cameras: [input.datasetCamera],
          });
          const [frame] = frames.cameras;
          const scale = Math.min(1, RENDER_CAMERA_MAX_SIZE / Math.max(frame.width, frame.height));
          const rendered = await dispatchCommand(editorToken, {
            tool: 'render_camera',
            input: {
              camera: input.camera,
              width: Math.max(16, Math.round(frame.width * scale)),
              height: Math.max(16, Math.round(frame.height * scale)),
              hideSplat: false,
            },
          });
          if (rendered.error) throw new Error(rendered.error);
          const render = rendered.data as RenderCameraResult;
          const { metrics, review } = await compareWithFrame(
            editorToken,
            input.datasetId,
            frame.png,
            Buffer.from(render.image, 'base64'),
          );
          return {
            content: [
              { type: 'image' as const, data: review.toString('base64'), mimeType: 'image/png' },
              {
                type: 'text' as const,
                text: JSON.stringify({
                  camera: input.camera,
                  datasetCamera: input.datasetCamera,
                  episode: frames.episode,
                  time: frames.time,
                  frameIndex: frames.frameIndex,
                  fovy: render.fovy,
                  ...metrics,
                }),
              },
            ],
          };
        } catch (error) {
          return failure(error);
        }
      },
    );
  if (expose('remove_dataset'))
    server.registerTool(
      'remove_dataset',
      {
        description:
          'Remove the shared recording and delete its files, so another one can be shared. The user can also remove it in the editor MCP dialog.',
        inputSchema: removeDatasetInputSchema,
        annotations: { destructiveHint: true, idempotentHint: true },
      },
      ({ datasetId }) =>
        local(async () => {
          if (!listDatasets(editorToken).some((dataset) => dataset.id === datasetId)) {
            throw new Error('No shared dataset has that id; see list_datasets.');
          }
          await removeDataset(editorToken, datasetId);
          return { removed: datasetId };
        }),
    );
  if (expose('import_dataset'))
    server.registerTool(
      'import_dataset',
      {
        description:
          'Import a recording that is already on the server: a LeRobot v3 dataset zip. path is relative to importFolder (see list_datasets); nothing outside it can be read. Takes up to a few minutes.',
        inputSchema: importDatasetInputSchema,
        annotations: { destructiveHint: false },
      },
      ({ path }) => local(() => importDatasetFromFolder(editorToken, path)),
    );
  if (expose('simulate'))
    server.registerTool(
      'simulate',
      {
        description:
          "Run the scene's physics forward for seconds (gravity, contacts, motors) from its current state, optionally driving joints: joints.names with waypoints (time, positions) is a path interpolated linearly; one waypoint holds constant targets. Names, unit, and mapping work like set_home_pose. Joints with a position actuator are driven through it (drive auto), others are set directly. Returns object start/end poses, sampled positions of tracked bodies or sites, contact events (which bodies touched, when), per-joint tracking error, final joint positions, and success: predicates (contact, no_contact, distance, inside, lifted, aligned) with when each first held. frames renders evenly spaced camera images of the run. The start state is restored afterwards unless keepFinalState. Use it to test whether a task can actually be done; a long run with frames takes up to two minutes.",
        inputSchema: simulateInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) => simulate(input),
    );
  if (expose('reset_simulation'))
    server.registerTool(
      'reset_simulation',
      {
        description:
          'Put the simulation back at its reset state: the saved home pose (set_home_pose) or the model defaults, with objects at their authored poses. Use after simulate with keepFinalState.',
        inputSchema: resetSimulationInputSchema,
        annotations: { idempotentHint: true },
      },
      (input) => execute({ tool: 'reset_simulation', input }),
    );
  if (expose('replay_dataset'))
    server.registerTool(
      'replay_dataset',
      {
        description:
          "Drive the scene's robots with a recorded episode: its actions (default) or observed joint states, from start for seconds of the recording, at speed. unit and mapping map recorded joints onto scene joints like set_home_pose (prefixes for bimanual recordings, transforms for grippers); recorded joints with no scene joint are skipped and listed. Set the start pose first (set_home_pose from frame 0). Returns everything simulate does, plus per-joint referenceRmsError: how far the simulated joints drift from the recorded observation.state. Add success predicates to check the task, frames to see it.",
        inputSchema: replayDatasetInputSchema,
        annotations: { readOnlyHint: true },
      },
      async (input) => {
        try {
          const { datasetId, episode, source, start, seconds, speed, unit, mapping, ...options } =
            input;
          const trajectory = await datasetTrajectory(editorToken, datasetId, episode);
          const rows = source === 'action' ? trajectory.action : trajectory.state;
          const names = source === 'action' ? trajectory.actionNames : trajectory.stateNames;
          if (!rows?.length) {
            throw new Error(
              `This recording has no ${source === 'action' ? 'action' : 'observation.state'}; use source ${source === 'action' ? 'state' : 'action'}.`,
            );
          }
          const end = start + (seconds ?? Infinity);
          const frames = trajectory.timestamps.flatMap((time, index) =>
            time >= start && time <= end && rows[index] ? [index] : [],
          );
          if (!frames.length) {
            throw new Error(
              `No frames between ${start} s and ${end} s; the episode lasts ${trajectory.timestamps.at(-1) ?? 0} s.`,
            );
          }
          const stride = Math.ceil(frames.length / MAX_PATH_WAYPOINTS);
          const picked = frames.filter((_, index) => index % stride === 0);
          const t0 = trajectory.timestamps[picked[0]];
          const waypoints = (table: number[][]) =>
            picked.map((index) => ({
              time: (trajectory.timestamps[index] - t0) / speed,
              positions: table[index],
            }));
          // The observed states show where the real arm actually went, to compare the sim with.
          const sameNames =
            trajectory.state && trajectory.stateNames.join() === names.join()
              ? trajectory.state
              : null;
          const duration = (trajectory.timestamps[picked.at(-1)!] - t0) / speed;
          if (duration > 60) {
            throw new Error(
              `That is ${duration.toFixed(1)} s of simulation; replay at most 60 s at a time (set seconds or speed).`,
            );
          }
          return simulate(
            {
              ...options,
              seconds: Math.max(duration, 0.01),
              joints: {
                names,
                waypoints: waypoints(rows),
                ...(sameNames && source === 'action'
                  ? { referenceWaypoints: waypoints(sameNames) }
                  : {}),
                unit,
                mapping,
                ignoreUnmatched: true,
              },
            },
            {
              recording: {
                episode,
                source,
                start: t0,
                frames: picked.length,
                everyNthFrame: stride,
                fps: trajectory.fps,
                speed,
              },
            },
          );
        } catch (error) {
          return failure(error);
        }
      },
    );
  if (expose('undo'))
    server.registerTool(
      'undo',
      {
        description:
          'Undo the last steps scene edits (agent or user), exactly like the editor undo button. Each agent tool call that changes the scene is one step. Returns the new revision.',
        inputSchema: undoInputSchema,
        annotations: { destructiveHint: true },
      },
      (input) => execute({ tool: 'undo', input }),
    );
  if (expose('redo'))
    server.registerTool(
      'redo',
      {
        description:
          'Redo steps that undo reverted, exactly like the editor redo button. A new edit after undo clears what can be redone. Returns the new revision.',
        inputSchema: redoInputSchema,
        annotations: { destructiveHint: true },
      },
      (input) => execute({ tool: 'redo', input }),
    );
  if (expose('snapshot'))
    server.registerTool(
      'snapshot',
      {
        description:
          'Named save points of the working scene (MJCF and home pose), kept in the editor tab: save one before a risky batch, list them, or delete one. Up to 10. restore_snapshot goes back to one.',
        inputSchema: snapshotInputSchema,
        annotations: { destructiveHint: false },
      },
      (input) => execute({ tool: 'snapshot', input }),
    );
  if (expose('restore_snapshot'))
    server.registerTool(
      'restore_snapshot',
      {
        description:
          'Go back to a named save point from snapshot (one undo entry, not saved to the project until save_scene). Read get_scene first for the revision.',
        inputSchema: restoreSnapshotInputSchema,
        annotations: { destructiveHint: true, idempotentHint: true },
      },
      (input) => execute({ tool: 'restore_snapshot', input }),
    );
  if (expose('list_revisions'))
    server.registerTool(
      'list_revisions',
      {
        description:
          "List the open scene's revisions (newest first): the browser keeps one each time the scene is saved, as the editor Revisions panel shows.",
        inputSchema: listRevisionsInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) => execute({ tool: 'list_revisions', input }),
    );
  if (expose('restore_revision'))
    server.registerTool(
      'restore_revision',
      {
        description:
          'Go back to a revision from list_revisions: its MJCF, name, and home pose (one undo entry, not saved until save_scene). Read get_scene first for the revision.',
        inputSchema: restoreRevisionInputSchema,
        annotations: { destructiveHint: true, idempotentHint: true },
      },
      (input) => execute({ tool: 'restore_revision', input }),
    );
  const replicationContext = async () => {
    const scene = editorScene(editorToken);
    return { scene, plan: scene ? await readReplication(scene) : null };
  };
  /** The dataset to read: given, else the facts' first; matched by name after a re-share. */
  const replicationDataset = (plan: ReplicationPlan | null, datasetId?: string): string => {
    const shared = listDatasets(editorToken);
    const wanted = datasetId ?? plan?.facts.datasets[0]?.id;
    if (!wanted) throw new Error('Give datasetId (see list_datasets).');
    if (shared.some((dataset) => dataset.id === wanted)) return wanted;
    const name = plan?.facts.datasets.find((dataset) => dataset.id === wanted)?.name;
    const byName = name ? shared.find((dataset) => dataset.name === name) : undefined;
    if (byName) return byName.id;
    throw new Error(
      name
        ? `Dataset '${name}' is not shared any more. Ask the user to share it again (MCP > Share recording).`
        : 'Unknown datasetId. Call list_datasets for the shared dataset.',
    );
  };
  const replayConfig = (
    plan: ReplicationPlan | null,
    input: {
      source: 'action' | 'state';
      drive: 'auto' | 'kinematic';
      unit?: ReplicationFacts['unit'];
      mapping?: ReplicationFacts['mapping'];
      success?: ReplicationFacts['success'];
    },
  ) => ({
    source: input.source,
    drive: input.drive,
    unit: input.unit ?? plan?.facts.unit ?? 'so101-normalized',
    mapping: input.mapping ?? plan?.facts.mapping ?? {},
    success: input.success ?? plan?.facts.success ?? [],
  });
  if (expose('get_skill'))
    server.registerTool(
      'get_skill',
      {
        description:
          'Read a workflow skill: replicate_scene (from photos) or replicate_from_dataset (from robot recordings, with physics calibration). For replicate_from_dataset give phase (intake, facts, build, robot, contact, validate) to read that phase; get_replication says which phase is next.',
        inputSchema: getSkillInputSchema,
        annotations: { readOnlyHint: true },
      },
      ({ name, phase }) =>
        local(async () => {
          if (phase && name !== 'replicate_from_dataset') {
            throw new Error('Only replicate_from_dataset has phases.');
          }
          return {
            name,
            phase: phase ?? null,
            text: phase ? await readSkillPhase(phase) : await readSkill(name),
          };
        }),
    );
  if (expose('get_replication'))
    server.registerTool(
      'get_replication',
      {
        description:
          "Read the replication plan of the open scene: the facts the user confirmed (task, datasets, episodes, unit, joint mapping, robots, table, objects, cameras, success predicates, targets), each gate (facts, build, robot, contact, validate) as open, proposed, or confirmed, the user's feedback on a phase they sent back, and recent replay and calibration runs. next says which phase to work on. Call it at the start of every session.",
        inputSchema: z.object({}),
        annotations: { readOnlyHint: true },
      },
      () =>
        local(async () => {
          const { scene, plan } = await replicationContext();
          if (!scene) {
            return {
              plan: null,
              next: 'Save the scene once (save_scene) so its replication plan has a home, then follow get_skill replicate_from_dataset phase intake.',
            };
          }
          return describeReplication(plan);
        }),
    );
  if (expose('propose_replication'))
    server.registerTool(
      'propose_replication',
      {
        description:
          'Finish a phase of the replication workflow: propose its gate for the user to confirm in the editor (MCP > Replicate). gate facts needs facts and creates or replaces the plan (every later gate reopens); later gates need the previous one confirmed. summary is what the user reads before confirming: what you did, the numbers against the targets, what is estimated, and what to check. Then stop and ask the user to review; you cannot confirm a gate yourself.',
        inputSchema: proposeReplicationInputSchema,
        annotations: { destructiveHint: false },
      },
      (input) =>
        local(async () => {
          const scene = editorScene(editorToken);
          if (!scene) throw new Error('Save the scene once (save_scene) before proposing a plan.');
          if (input.facts) {
            const shared = listDatasets(editorToken);
            const ids = new Set(shared.map((dataset) => dataset.id));
            const missing = input.facts.datasets.filter((dataset) => !ids.has(dataset.id));
            if (missing.length) {
              throw new Error(
                `Datasets ${missing.map((dataset) => dataset.name).join(', ')} are not shared; use ids from list_datasets.`,
              );
            }
            const used = shared.filter((dataset) =>
              input.facts!.datasets.some((wanted) => wanted.id === dataset.id),
            );
            const recorded = (episode: number) =>
              used.some((dataset) =>
                dataset.episodesTruncated
                  ? episode < dataset.totalEpisodes
                  : dataset.episodes.some((entry) => entry.index === episode),
              );
            const { fit, holdout = [] } = input.facts.episodes;
            const unknown = [...fit, ...holdout].filter((episode) => !recorded(episode));
            if (unknown.length) {
              throw new Error(
                `Episodes ${[...new Set(unknown)].join(', ')} are not in the shared recordings; see list_datasets.`,
              );
            }
            const both = fit.filter((episode) => holdout.includes(episode));
            if (both.length) {
              throw new Error(
                `Episodes ${both.join(', ')} are in both fit and holdout; a holdout episode must not be fitted.`,
              );
            }
            const cameraKeys = new Set(
              used.flatMap((dataset) => dataset.cameras.map((c) => c.key)),
            );
            const badCameras = input.facts.cameras.filter(
              (camera) => !cameraKeys.has(camera.datasetCamera),
            );
            if (badCameras.length) {
              throw new Error(
                `Dataset cameras ${badCameras.map((camera) => camera.datasetCamera).join(', ')} are not in the recordings; use one of ${[...cameraKeys].join(', ')}.`,
              );
            }
          }
          const plan = await proposeReplication(scene, input);
          return {
            ...describeReplication(plan),
            ...targetCheck(plan, input.gate),
            message: `Proposed the ${input.gate} gate. Ask the user to review and confirm it in the editor (MCP > Replicate), then wait.`,
          };
        }),
    );
  if (expose('replay_episodes'))
    server.registerTool(
      'replay_episodes',
      {
        description:
          "Replay recorded episodes on the scene in native MuJoCo on the server (the editor's current scene, unsaved edits included). Each episode starts from its recorded first state; the recorded actions (or observed states) drive the robots through their position servos, or set joints directly where there is none. Returns per episode: joint tracking against the recorded observation.state (RMSE and max per joint, degrees or mm), success predicates (whether each holds at the end and when it first held), object start, end, and lift, body contacts, and unmatched recorded names; plus a summary over episodes and the runId whose trajectories the editor can show. Defaults (dataset, episodes, unit, mapping, success) come from the confirmed facts. parameters tries physics values for this run only. Takes seconds to minutes.",
        inputSchema: replayEpisodesInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) =>
        local(async () => {
          const { scene, plan } = await replicationContext();
          requireGate(plan, 'facts', 'Replaying');
          const datasetId = replicationDataset(plan, input.datasetId);
          const episodes = input.episodes ?? plan?.facts.episodes.fit;
          if (!episodes?.length) throw new Error('Give episodes to replay.');
          const { runId, result } = await runReplayWorker(
            editorToken,
            'replay',
            datasetRoot(editorToken, datasetId, episodes),
            episodes,
            {
              ...replayConfig(plan, input),
              ...(input.seconds ? { seconds: input.seconds } : {}),
              parameters: input.parameters ?? [],
            },
          );
          if (scene && plan) {
            await recordRun(scene, {
              runId,
              kind: 'replay',
              at: new Date().toISOString(),
              episodes,
              summary: result.summary,
            });
          }
          return { runId, datasetId, targets: plan?.facts.targets ?? null, ...result };
        }),
    );
  if (expose('calibrate_physics'))
    server.registerTool(
      'calibrate_physics',
      {
        description:
          "Tune the scene's physics on the server so replays match the recordings, without changing the scene. stage robot tunes position-servo kp and kv and driven-joint damping and armature to minimize joint tracking error; stage contact tunes object mass and geom friction so episodes end in success (needs success predicates), then by tracking. A coordinate search over the fit episodes (maxEvaluations replays of them); holdout episodes are scored before and after. Returns the changed parameters (from, value; bodies include the inertial to write), fit and holdout summaries before and after, and a runId. Then apply_calibration with the parameters. Changes smaller than about 1% of the tracking error are not proposed, and values that hit the search bound (x0.5 or x2 of the start) are flagged. When the scene has a replication plan, the robot stage needs its build gate confirmed and the contact stage its robot gate; without a plan it runs on any scene. Takes minutes.",
        inputSchema: calibratePhysicsInputSchema,
        annotations: { readOnlyHint: true },
      },
      (input) =>
        local(async () => {
          const { scene, plan } = await replicationContext();
          requireGate(
            plan,
            input.stage === 'robot' ? 'build' : 'robot',
            `Calibrating ${input.stage} physics`,
          );
          const datasetId = replicationDataset(plan, input.datasetId);
          const episodes = input.episodes ?? plan?.facts.episodes.fit;
          const holdout = input.holdout ?? plan?.facts.episodes.holdout ?? [];
          if (!episodes?.length) throw new Error('Give episodes to fit.');
          const { runId, result } = await runReplayWorker(
            editorToken,
            'calibrate',
            datasetRoot(editorToken, datasetId, [...episodes, ...holdout]),
            episodes,
            {
              ...replayConfig(plan, input),
              stage: input.stage,
              holdout,
              maxEvaluations: input.maxEvaluations,
              ...(input.tune ? { tune: input.tune } : {}),
              ...(input.objects ? { objects: input.objects } : {}),
            },
          );
          if (scene && plan) {
            await recordRun(scene, {
              runId,
              kind: 'calibrate',
              stage: input.stage,
              at: new Date().toISOString(),
              episodes,
              summary: { fit: result.fit, holdout: result.holdout },
            });
          }
          return {
            runId,
            ...result,
            next: 'If fit and holdout improved, call apply_calibration with parameters, then replay_episodes to confirm.',
          };
        }),
    );
  if (expose('apply_calibration'))
    server.registerTool(
      'apply_calibration',
      {
        description:
          'Write tuned physics values from calibrate_physics into the scene MJCF: joint damping, armature, frictionloss; position-servo kp and kv; geom sliding friction; body mass (with its inertial). One undo entry; read get_scene first for the revision and save_scene afterwards.',
        inputSchema: applyCalibrationInputSchema,
        annotations: { destructiveHint: false, idempotentHint: true },
      },
      async (input) => {
        try {
          const { plan } = await replicationContext();
          const contact = input.parameters.some(
            (parameter) => parameter.target === 'geom' || parameter.target === 'body',
          );
          requireGate(plan, contact ? 'robot' : 'build', 'Applying calibration');
        } catch (error) {
          return failure(error);
        }
        return execute({ tool: 'apply_calibration', input });
      },
    );
  // Skills are guidance, not commands, so they are offered whatever tools are exposed.
  for (const promptName of Object.keys(MCP_SKILLS) as McpSkillName[]) {
    const skill = MCP_SKILLS[promptName];
    server.registerPrompt(
      promptName,
      {
        title: skill.title,
        description: skill.description,
        argsSchema: {
          task: z
            .string()
            .max(500)
            .optional()
            .describe('What the robot should do, in one sentence.'),
          photos: z.string().max(500).optional().describe(skill.photosArgument),
        },
      },
      async ({ task, photos }) => ({
        description: skill.description,
        messages: [
          {
            role: 'user' as const,
            content: {
              type: 'text' as const,
              text: skillPrompt(await readSkill(promptName), task, photos, skill.missingInput),
            },
          },
        ],
      }),
    );
    server.registerResource(
      skill.file,
      `skill://${skill.file}`,
      { title: skill.title, description: skill.description, mimeType: 'text/markdown' },
      async (uri) => ({
        contents: [{ uri: uri.href, mimeType: 'text/markdown', text: await readSkill(promptName) }],
      }),
    );
  }
  for (const phase of REPLICATION_PHASES) {
    const file = MCP_SKILLS.replicate_from_dataset.file;
    server.registerResource(
      `${file}-${phase}`,
      `skill://${file}/phases/${phase}`,
      {
        title: `Replicate from recordings: ${phase} phase`,
        description: `The ${phase} phase of the replicate-from-dataset workflow.`,
        mimeType: 'text/markdown',
      },
      async (uri) => ({
        contents: [{ uri: uri.href, mimeType: 'text/markdown', text: await readSkillPhase(phase) }],
      }),
    );
  }
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: 256 * 1024,
  });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally {
    await server.close();
  }
}
