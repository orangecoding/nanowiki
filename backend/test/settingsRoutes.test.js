/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../src/config.js';
import { build } from '../src/server.js';
import { initSearch } from '../src/services/search.js';
import { closeDb } from '../src/services/db.js';
import { getSetting, setLoginEnabled } from '../src/services/settings.js';

let tmpDir, app;

const call = (method, url, payload) => app.inject({ method, url, payload, headers: { host: 'localhost:3000' } });

beforeEach(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'nanowiki-settings-'));
  config.dataDir = tmpDir;
  initSearch();
  app = await build();
});

afterEach(async () => {
  await app.close();
  closeDb();
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('GET /api/settings', () => {
  it('returns defaults and no token', async () => {
    const res = await call('GET', '/api/settings');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      login: { enabled: false },
      mcp: { enabled: false },
      passkeys: [],
      currentPasskeyId: null,
      rpId: 'localhost',
    });
    expect(body.mcp.tools.map((tool) => [tool.name, tool.enabled])).toEqual([
      ['list_pages', true],
      ['read_page', true],
      ['search_pages', true],
      ['create_page', false],
      ['update_page', false],
    ]);
    expect(JSON.stringify(body)).not.toMatch(/token/);
  });

  it('needs a session while Login is on', async () => {
    setLoginEnabled(true);
    expect((await call('GET', '/api/settings')).statusCode).toBe(401);
    expect((await call('GET', '/api/settings/mcp/token')).statusCode).toBe(401);
    expect((await call('PUT', '/api/settings/mcp', { enabled: true })).statusCode).toBe(401);
  });
});

describe('PUT /api/settings/mcp', () => {
  it('enabling MCP creates a token', async () => {
    expect((await call('GET', '/api/settings/mcp/token')).json()).toEqual({ token: null });
    const res = await call('PUT', '/api/settings/mcp', { enabled: true });
    expect(res.json()).toMatchObject({ enabled: true });
    expect((await call('GET', '/api/settings/mcp/token')).json().token).toMatch(/^nw_/);
  });

  it('stores only overrides that differ from the default', async () => {
    const on = await call('PUT', '/api/settings/mcp', { tools: { create_page: true } });
    expect(on.json().tools.find((tool) => tool.name === 'create_page').enabled).toBe(true);
    expect(JSON.parse(getSetting('mcp.tools'))).toEqual({ create_page: true });
    await call('PUT', '/api/settings/mcp', { tools: { create_page: false, read_page: true } });
    expect(JSON.parse(getSetting('mcp.tools'))).toEqual({});
  });

  it.each([
    [{ enabled: 'yes' }],
    [{ tools: { delete_all: true } }],
    [{ tools: { read_page: 1 } }],
    [{}],
    [{ tools: [] }],
  ])('rejects %j', async (payload) => {
    expect((await call('PUT', '/api/settings/mcp', payload)).statusCode).toBe(400);
  });
});

describe('the MCP token', () => {
  const ping = (token) =>
    app.inject({
      method: 'POST',
      url: '/mcp',
      payload: { jsonrpc: '2.0', id: 1, method: 'ping' },
      headers: { authorization: `Bearer ${token}` },
    });

  it('rotating makes the old token fail on /mcp at once', async () => {
    await call('PUT', '/api/settings/mcp', { enabled: true });
    const old = (await call('GET', '/api/settings/mcp/token')).json().token;
    expect((await ping(old)).statusCode).toBe(200);
    const rotated = (await call('POST', '/api/settings/mcp/token')).json().token;
    expect(rotated).not.toBe(old);
    expect((await ping(old)).statusCode).toBe(401);
    expect((await ping(rotated)).statusCode).toBe(200);
  });
});
