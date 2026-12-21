// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export const MCP_SERVER_NAME = 'scene-builder';

/** Copy-ready prompt for any coding agent. It embeds the token. */
export function renderAgentPrompt(url: string, token: string): string {
  return [
    `Connect to the Physical AI Scene Builder MCP server and use its tools.`,
    ``,
    `- Transport: Streamable HTTP`,
    `- URL: ${url}`,
    `- Header: Authorization: Bearer ${token}`,
    `- Server name: ${MCP_SERVER_NAME}`,
    ``,
    `Add it to your MCP configuration, keeping the token out of files that are shared or committed.`,
    `Once connected, call get_app_status first to see what the user has open.`,
  ].join('\n');
}
