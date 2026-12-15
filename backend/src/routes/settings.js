/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

// Settings page API. The Login switch lives in auth.js next to the passkeys it depends on.

import {
  getMcpSettings,
  isLoginEnabled,
  rotateMcpToken,
  setMcpEnabled,
  setMcpToolOverrides,
} from '../services/settings.js';
import { listPublicPasskeys, relyingParty } from '../services/passkeys.js';
import { TOOLS, toolStates } from '../services/mcpTools.js';

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function mcpState() {
  const { enabled, toolOverrides } = getMcpSettings();
  return { enabled, tools: toolStates(toolOverrides) };
}

function checkMcpBody(body) {
  if (!isPlainObject(body) || (body.enabled === undefined && body.tools === undefined)) {
    return 'Send "enabled" and/or "tools".';
  }
  if (body.enabled !== undefined && typeof body.enabled !== 'boolean') return '"enabled" must be true or false.';
  if (body.tools !== undefined) {
    if (!isPlainObject(body.tools)) return '"tools" must be an object of tool name to true or false.';
    for (const [name, value] of Object.entries(body.tools)) {
      if (!TOOLS.some((tool) => tool.name === name)) return `Unknown tool: ${name}`;
      if (typeof value !== 'boolean') return `Tool ${name} must be true or false.`;
    }
  }
  return null;
}

export default async function settingsRoutes(fastify) {
  fastify.get('/api/settings', async (req) => ({
    login: { enabled: isLoginEnabled() },
    mcp: mcpState(),
    passkeys: listPublicPasskeys(),
    currentPasskeyId: req.session?.passkeyId ?? null,
    rpId: relyingParty(req).rpID,
  }));

  fastify.put('/api/settings/mcp', async (req, reply) => {
    const problem = checkMcpBody(req.body);
    if (problem) return reply.status(400).send({ error: problem });
    const { enabled, tools } = req.body;
    if (tools) {
      // Only differences from the default are stored, so a tool's default can change later
      const overrides = { ...getMcpSettings().toolOverrides };
      for (const [name, value] of Object.entries(tools)) {
        if (value === TOOLS.find((tool) => tool.name === name).defaultEnabled) delete overrides[name];
        else overrides[name] = value;
      }
      setMcpToolOverrides(overrides);
    }
    if (enabled !== undefined) setMcpEnabled(enabled);
    return mcpState();
  });

  fastify.get('/api/settings/mcp/token', async () => ({ token: getMcpSettings().token }));

  fastify.post('/api/settings/mcp/token', async () => ({ token: rotateMcpToken() }));
}
