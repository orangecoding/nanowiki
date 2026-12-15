/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../src/config.js';
import { build } from '../src/server.js';
import { initSearch } from '../src/services/search.js';
import { closeDb } from '../src/services/db.js';
import { getMcpSettings, setMcpEnabled, setMcpToolOverrides } from '../src/services/settings.js';
import { resetRateLimits } from '../src/services/rateLimit.js';

let tmpDir, app, token;

function post(body, { auth = token, headers = {} } = {}) {
  return app.inject({
    method: 'POST',
    url: '/mcp',
    payload: body,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(auth ? { authorization: `Bearer ${auth}` } : {}),
      ...headers,
    },
  });
}

let nextId = 1;
const request = (method, params) => post({ jsonrpc: '2.0', id: nextId++, method, params });
const callTool = (name, args) => request('tools/call', { name, arguments: args });

beforeEach(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'nanowiki-mcp-'));
  config.dataDir = tmpDir;
  writeFileSync(join(tmpDir, 'readme.md'), '# Readme');
  resetRateLimits();
  initSearch();
  setMcpEnabled(true);
  token = getMcpSettings().token;
  app = await build();
});

afterEach(async () => {
  await app.close();
  closeDb();
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('access', () => {
  it('answers 404 while off', async () => {
    setMcpEnabled(false);
    expect((await request('ping')).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/mcp' })).statusCode).toBe(404);
  });

  it('refuses a missing, malformed or wrong token with 401', async () => {
    const cases = [
      [{ auth: null }, /missing/],
      [{ auth: null, headers: { authorization: 'Basic abc' } }, /Malformed/],
      [{ auth: 'nw_wrong' }, /Invalid MCP token/],
    ];
    for (const [opts, message] of cases) {
      const res = await post({ jsonrpc: '2.0', id: 1, method: 'ping' }, opts);
      expect(res.statusCode).toBe(401);
      expect(res.headers['www-authenticate']).toBe('Bearer realm="nanowiki"');
      expect(res.json().error).toMatch(message);
    }
  });

  it('answers 429 after 20 refusals from one client', async () => {
    for (let i = 0; i < 20; i++) expect((await post({}, { auth: 'nw_wrong' })).statusCode).toBe(401);
    const res = await post({}, { auth: 'nw_wrong' });
    expect(res.statusCode).toBe(429);
    expect((await request('ping')).statusCode).toBe(200);
  });

  it('refuses a foreign Origin and lets a same-host Origin through', async () => {
    const foreign = await post(
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      { headers: { origin: 'https://evil.example' } },
    );
    expect(foreign.statusCode).toBe(403);
    const same = await post({ jsonrpc: '2.0', id: 1, method: 'ping' }, { headers: { origin: 'http://localhost:80' } });
    expect(same.statusCode).toBe(200);
    // Behind a TLS proxy: https origin, Host without port
    const proxied = await post(
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      { headers: { origin: 'https://wiki.example.com', host: 'wiki.example.com' } },
    );
    expect(proxied.statusCode).toBe(200);
    const otherPort = await post(
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      { headers: { origin: 'http://localhost:8080' } },
    );
    expect(otherPort.statusCode).toBe(403);
  });

  it('answers 405 for GET', async () => {
    const res = await app.inject({ method: 'GET', url: '/mcp', headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(405);
    expect(res.headers.allow).toBe('POST');
  });

  it('ignores the session guard', async () => {
    const { setLoginEnabled } = await import('../src/services/settings.js');
    setLoginEnabled(true);
    expect((await request('ping')).statusCode).toBe(200);
  });
});

describe('protocol', () => {
  it('initialize echoes a supported version and falls back to the newest', async () => {
    const res = await request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 't', version: '1' },
    });
    expect(res.json().result).toMatchObject({
      protocolVersion: '2025-06-18',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'nanowiki' },
    });
    expect(res.json().result.instructions).toMatch(/list_pages/);
    const old = await request('initialize', { protocolVersion: '1999-01-01' });
    expect(old.json().result.protocolVersion).toBe('2025-11-25');
  });

  it('answers notifications with 202 and an empty body', async () => {
    const res = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(res.statusCode).toBe(202);
    expect(res.body).toBe('');
  });

  it('answers ping', async () => {
    expect((await request('ping')).json()).toMatchObject({ jsonrpc: '2.0', result: {} });
  });

  it('refuses a batch with -32600', async () => {
    const res = await post([{ jsonrpc: '2.0', id: 1, method: 'ping' }]);
    expect(res.json().error.code).toBe(-32600);
  });

  it('answers an unknown method with -32601', async () => {
    expect((await request('resources/list')).json().error.code).toBe(-32601);
  });
});

describe('tools', () => {
  const names = async () => (await request('tools/list')).json().result.tools.map((tool) => tool.name);

  it('tools/list shows only enabled tools with annotations', async () => {
    expect(await names()).toEqual(['list_pages', 'read_page', 'search_pages']);
    const [list] = (await request('tools/list')).json().result.tools;
    expect(list).toMatchObject({
      name: 'list_pages',
      inputSchema: { type: 'object' },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    });
  });

  it('follows overrides on the next request', async () => {
    setMcpToolOverrides({ create_page: true, update_page: true, read_page: false });
    expect(await names()).toEqual(['list_pages', 'search_pages', 'create_page', 'update_page']);
    const update = (await request('tools/list')).json().result.tools.find((tool) => tool.name === 'update_page');
    expect(update.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
  });

  it('refuses a tool switched off on the next call', async () => {
    expect((await callTool('read_page', { path: 'readme.md' })).json().result).toBeDefined();
    setMcpToolOverrides({ read_page: false });
    expect((await callTool('read_page', { path: 'readme.md' })).json().error.code).toBe(-32602);
  });

  it('refuses write tools while they are off', async () => {
    expect((await callTool('create_page', { path: 'x.md', content: 'x' })).json().error.code).toBe(-32602);
  });

  it('tools/call read_page returns the text', async () => {
    const res = await callTool('read_page', { path: 'readme.md' });
    expect(res.json().result).toEqual({ content: [{ type: 'text', text: '# Readme' }] });
  });

  it('a missing page returns isError', async () => {
    const res = await callTool('read_page', { path: 'missing.md' });
    expect(res.json().result).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: expect.stringMatching(/not found/) }],
    });
  });

  it('a refused path returns -32602', async () => {
    expect((await callTool('read_page', { path: '.nanowiki.db' })).json().error.code).toBe(-32602);
  });

  it('create_page through MCP writes the file', async () => {
    setMcpToolOverrides({ create_page: true });
    const res = await callTool('create_page', { path: 'notes/new', content: '# New' });
    expect(res.json().result.content[0].text).toBe('Created notes/new.md');
    expect(readFileSync(join(tmpDir, 'notes/new.md'), 'utf8')).toBe('# New');
  });
});
