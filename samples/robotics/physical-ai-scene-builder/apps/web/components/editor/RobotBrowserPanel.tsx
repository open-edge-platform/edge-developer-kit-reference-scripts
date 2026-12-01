// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

'use client';

import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Bot, FileUp, Plus, Search, Trash2 } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { Button, Panel, PanelBody, PanelHeader } from '@mujoco-studio/ui';

import { deleteRobot, listRobots, type RobotSummary } from '@/lib/scenes/api';
import type { RobotImportResult } from '@/lib/scenes/robotImportApi';
import { RobotUploadDialog } from './RobotUploadDialog';

const ROBOT_TAGS = [
  'all',
  'so101',
  'desktop-arm',
  'fixed-base',
  'floating-base',
  'imported',
] as const;
type RobotTag = (typeof ROBOT_TAGS)[number];

export function RobotBrowserPanel({
  projectId,
  onAddToScene,
}: {
  projectId?: number;
  onAddToScene: (robot: RobotSummary) => Promise<unknown>;
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [tag, setTag] = useState<RobotTag>('all');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [imported, setImported] = useState<RobotImportResult | null>(null);
  const deferredSearch = useDeferredValue(search.trim());
  const addToScene = useMutation({
    mutationFn: (robot: RobotSummary) => onAddToScene(robot),
  });
  const refreshRobots = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['robots'] }),
      queryClient.invalidateQueries({ queryKey: ['robot-mesh-ids'] }),
    ]);
  const removeRobot = useMutation({
    mutationFn: (robot: RobotSummary) => deleteRobot(robot.id),
    onSuccess: refreshRobots,
  });
  const robots = useInfiniteQuery({
    queryKey: ['robots', deferredSearch, tag, projectId],
    queryFn: ({ pageParam }) =>
      listRobots({
        page: pageParam,
        search: deferredSearch,
        tag: tag === 'all' ? '' : tag,
        projectId,
      }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => (lastPage.hasNextPage ? lastPage.nextPage : undefined),
    retry: false,
  });
  const robotList = robots.data?.pages.flatMap((page) => page.docs) ?? [];

  return (
    <Panel className="min-h-0 w-72 flex-1 shrink-0 border-r border-border">
      <PanelHeader title="Robots" />
      <PanelBody className="p-3">
        <div className="space-y-2">
          <Button
            type="button"
            variant="primary"
            className="w-full"
            disabled={projectId === undefined}
            title={projectId === undefined ? 'Open a project to upload a robot.' : undefined}
            onClick={() => {
              setImported(null);
              setUploadOpen(true);
            }}
          >
            <FileUp />
            Upload robot
          </Button>
          {imported && (
            <div role="status" className="space-y-1 text-[11px] text-muted-foreground">
              <p>
                Imported {imported.robot.name}: {imported.summary.bodies} bodies,{' '}
                {imported.summary.joints} joints, {imported.summary.actuators} actuators.
              </p>
              {imported.warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search robots"
              aria-label="Search robots"
              className="h-8 w-full border border-border bg-surface-raised py-1 pl-8 pr-2 text-xs text-foreground outline-none placeholder:text-muted focus:border-accent"
            />
          </div>
          <label className="block text-[11px] text-muted">
            Filter tag
            <select
              value={tag}
              onChange={(event) => setTag(event.target.value as RobotTag)}
              className="mt-1 h-8 w-full border border-border bg-surface-raised px-2 text-xs text-foreground outline-none focus:border-accent"
            >
              {ROBOT_TAGS.map((value) => (
                <option key={value} value={value}>
                  {value === 'all' ? 'All tags' : value}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-4 space-y-2">
          {robots.isLoading && <p className="text-xs text-muted">Loading robots…</p>}
          {robots.isError && <p className="text-xs text-danger">{robots.error.message}</p>}
          {!robots.isLoading && !robots.isError && robotList.length === 0 && (
            <div className="border border-dashed border-border px-3 py-8 text-center">
              <Bot className="mx-auto size-5 text-muted" />
              <p className="mt-3 text-xs text-muted-foreground">No robots found.</p>
            </div>
          )}
          {robotList.map((robot) => (
            <article key={robot.id} className="border border-border bg-surface-raised p-3">
              <div className="flex items-start gap-2">
                <div className="flex size-9 shrink-0 items-center justify-center border border-border bg-surface text-accent">
                  <Bot className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-xs font-medium text-foreground">{robot.name}</h2>
                  <p className="mt-0.5 truncate text-[11px] text-muted">
                    {robot.manufacturer ?? 'Unknown manufacturer'}
                  </p>
                </div>
                {robot.projectId !== null && (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    title="Delete robot"
                    aria-label={`Delete ${robot.name}`}
                    disabled={removeRobot.isPending}
                    onClick={() => {
                      if (window.confirm(`Delete ${robot.name} from this project?`)) {
                        removeRobot.mutate(robot);
                      }
                    }}
                  >
                    <Trash2 className="text-danger" />
                  </Button>
                )}
              </div>
              {robot.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1">
                  {robot.tags
                    .filter((value) => value !== 'seed:so101')
                    .map((value) => (
                      <span
                        key={value}
                        className="border border-border px-1.5 py-0.5 text-[10px] text-muted"
                      >
                        {value}
                      </span>
                    ))}
                </div>
              )}
              <Button
                className="mt-3 w-full"
                size="sm"
                variant="primary"
                disabled={addToScene.isPending}
                onClick={() => addToScene.mutate(robot)}
              >
                <Plus />
                {addToScene.isPending && addToScene.variables?.id === robot.id
                  ? 'Adding robot'
                  : 'Add to scene'}
              </Button>
              {addToScene.isError && addToScene.variables?.id === robot.id && (
                <p className="mt-2 text-[11px] text-danger">{addToScene.error.message}</p>
              )}
              {removeRobot.isError && removeRobot.variables?.id === robot.id && (
                <p className="mt-2 text-[11px] text-danger">{removeRobot.error.message}</p>
              )}
            </article>
          ))}
          {robots.hasNextPage && (
            <Button
              className="w-full"
              disabled={robots.isFetchingNextPage}
              onClick={() => robots.fetchNextPage()}
            >
              {robots.isFetchingNextPage ? 'Loading robots' : 'Load more'}
            </Button>
          )}
        </div>
      </PanelBody>
      {uploadOpen && projectId !== undefined && (
        <RobotUploadDialog
          projectId={projectId}
          onClose={() => setUploadOpen(false)}
          onImported={async (result) => {
            setImported(result);
            await refreshRobots();
          }}
        />
      )}
    </Panel>
  );
}
