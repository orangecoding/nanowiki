/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { config } from '../src/config.js';
import { build } from '../src/server.js';
import { initSearch } from '../src/services/search.js';
import { closeDb, getDb } from '../src/services/db.js';
import { setLoginEnabled } from '../src/services/settings.js';
import { resetRateLimits } from '../src/services/rateLimit.js';
import { createSession, deleteSession, deleteSessionsOfPasskey, trackSocket } from '../src/services/sessions.js';

let tmpDir, app;

function insertPasskey(id, rpId = 'localhost') {
  getDb()
    .prepare(
      `INSERT INTO passkeys (id, public_key, counter, transports, rp_id, name, created_at)
       VALUES (?, ?, 0, '[]', ?, 'Test', ?)`,
    )
    .run(id, Buffer.alloc(1), rpId, Date.now());
}

function signedIn(passkeyId = 'pk1') {
  insertPasskey(passkeyId);
  return createSession(passkeyId);
}

const cookie = (token) => ({ cookie: `other=1; nw_session=${token}` });

beforeEach(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'nanowiki-sessions-'));
  config.dataDir = tmpDir;
  initSearch();
  app = await build();
});

afterEach(async () => {
  await app.close();
  closeDb();
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('cross-site requests', () => {
  const from = (site) => ({ 'sec-fetch-site': site, 'content-type': 'text/plain' });

  it('refuses a cross-site or same-site write, also with Login off', async () => {
    for (const site of ['cross-site', 'same-site']) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/settings/mcp/token',
        headers: from(site),
        payload: '',
      });
      expect(res.statusCode, site).toBe(403);
      expect(res.json(), site).toEqual({ error: 'Cross-site request refused' });
    }
  });

  it('lets same-origin writes and cross-site reads through', async () => {
    const write = await app.inject({ method: 'POST', url: '/api/settings/mcp/token', headers: from('same-origin') });
    expect(write.statusCode).toBe(200);
    const read = await app.inject({ method: 'GET', url: '/api/files', headers: from('cross-site') });
    expect(read.statusCode).toBe(200);
  });

  it('does not count refused cross-site sign-ins against the owner', async () => {
    resetRateLimits();
    setLoginEnabled(true);
    for (let i = 0; i < 25; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: from('cross-site'),
        payload: '{}',
      });
      expect(res.statusCode).toBe(403);
    }
    const own = await app.inject({ method: 'POST', url: '/api/auth/login/options' });
    expect(own.statusCode).toBe(200);
    resetRateLimits();
  });
});

describe('guard', () => {
  it('leaves everything open while Login is off', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/files' });
    expect(res.statusCode).toBe(200);
  });

  it('refuses API, files and ws without a session while Login is on', async () => {
    writeFileSync(join(tmpDir, 'a.md'), '# a');
    setLoginEnabled(true);
    for (const url of ['/api/files', '/files/a.md', '/ws', '/api/content/a.md']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(401);
      expect(res.json(), url).toEqual({ error: 'Login required' });
    }
  });

  // injectWS never settles on a refused upgrade, so this goes through a real listener
  it('refuses a real WebSocket upgrade without a session and accepts one with it', async () => {
    setLoginEnabled(true);
    await app.listen({ port: 0, host: '127.0.0.1' });
    const url = `ws://127.0.0.1:${app.server.address().port}/ws`;
    const upgrade = (headers) =>
      new Promise((resolve) => {
        const ws = new WebSocket(url, { headers });
        ws.on('unexpected-response', (req, res) => {
          req.destroy();
          resolve(res.statusCode);
        });
        ws.on('open', () => {
          ws.terminate();
          resolve('open');
        });
      });
    expect(await upgrade({})).toBe(401);
    const { token } = signedIn();
    expect(await upgrade(cookie(token))).toBe('open');
  });

  it('keeps the public endpoints open', async () => {
    setLoginEnabled(true);
    expect((await app.inject({ method: 'GET', url: '/api/version' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/auth/status' })).statusCode).toBe(200);
  });

  it('does not let a percent-encoded path past the guard', async () => {
    setLoginEnabled(true);
    const res = await app.inject({ method: 'GET', url: '/%61pi/files' });
    expect(res.statusCode).not.toBe(200);
  });

  it('accepts a valid session cookie', async () => {
    setLoginEnabled(true);
    const { token } = signedIn();
    const res = await app.inject({ method: 'GET', url: '/api/files', headers: cookie(token) });
    expect(res.statusCode).toBe(200);
  });

  it('refuses an expired session', async () => {
    setLoginEnabled(true);
    insertPasskey('pk1');
    const { token } = createSession('pk1', Date.now() - 31 * 24 * 3600 * 1000);
    const res = await app.inject({ method: 'GET', url: '/api/files', headers: cookie(token) });
    expect(res.statusCode).toBe(401);
  });

  it('refuses a session whose passkey is gone', async () => {
    setLoginEnabled(true);
    const { token } = signedIn();
    getDb().prepare('DELETE FROM passkeys').run();
    const res = await app.inject({ method: 'GET', url: '/api/files', headers: cookie(token) });
    expect(res.statusCode).toBe(401);
  });
});

describe('status and logout', () => {
  it('status reports Login and the session', async () => {
    setLoginEnabled(true);
    const { token } = signedIn();
    const anonymous = await app.inject({ method: 'GET', url: '/api/auth/status' });
    expect(anonymous.json()).toEqual({ loginEnabled: true, authenticated: false });
    const res = await app.inject({ method: 'GET', url: '/api/auth/status', headers: cookie(token) });
    expect(res.json()).toEqual({ loginEnabled: true, authenticated: true });
  });

  it('logout deletes the session and clears the cookie', async () => {
    setLoginEnabled(true);
    const { token } = signedIn();
    const res = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: cookie(token) });
    expect(res.statusCode).toBe(204);
    expect(res.headers['set-cookie']).toMatch(/^nw_session=; .*Max-Age=0/);
    const after = await app.inject({ method: 'GET', url: '/api/files', headers: cookie(token) });
    expect(after.statusCode).toBe(401);
  });

  it('sets Secure except on localhost', async () => {
    const remote = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { host: 'wiki.example.com' },
    });
    expect(remote.headers['set-cookie']).toMatch(/; Secure/);
    expect(remote.headers['set-cookie']).toMatch(/HttpOnly; SameSite=Strict/);
    const local = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { host: 'localhost:3000' } });
    expect(local.headers['set-cookie']).not.toMatch(/Secure/);
  });
});

describe('socket tracking', () => {
  function fakeSocket() {
    const handlers = {};
    return { close: vi.fn(), on: (event, fn) => (handlers[event] = fn), emit: (event) => handlers[event]?.() };
  }

  it('closes tracked sockets when their session is deleted', () => {
    const { session } = signedIn();
    const socket = fakeSocket();
    trackSocket(session.tokenHash, socket);
    deleteSession(session.tokenHash);
    expect(socket.close).toHaveBeenCalled();
  });

  it('closes the sockets of every session of a removed passkey', () => {
    const { session } = signedIn();
    const socket = fakeSocket();
    trackSocket(session.tokenHash, socket);
    deleteSessionsOfPasskey('pk1');
    expect(socket.close).toHaveBeenCalled();
  });

  it('forgets a socket once it closed by itself', () => {
    const { session } = signedIn();
    const socket = fakeSocket();
    trackSocket(session.tokenHash, socket);
    socket.emit('close');
    deleteSession(session.tokenHash);
    expect(socket.close).not.toHaveBeenCalled();
  });
});
