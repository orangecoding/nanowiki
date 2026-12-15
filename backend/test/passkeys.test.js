/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../src/config.js';
import { build } from '../src/server.js';
import { initSearch } from '../src/services/search.js';
import { closeDb } from '../src/services/db.js';
import { isLoginEnabled, setLoginEnabled } from '../src/services/settings.js';
import { resetRateLimits } from '../src/services/rateLimit.js';
import { trackSocket } from '../src/services/sessions.js';
import { createSoftAuthenticator } from './helpers/softAuthenticator.js';

const LOCAL = { host: 'localhost:3000', origin: 'http://localhost:3000', rpId: 'localhost' };
const REMOTE = { host: 'wiki.example.com', origin: 'https://wiki.example.com', rpId: 'wiki.example.com' };

let tmpDir, app;

const authenticatorFor = (site) => createSoftAuthenticator({ rpId: site.rpId, origin: site.origin });
const tokenOf = (res) => /nw_session=([^;]*)/.exec(res.headers['set-cookie'] ?? '')?.[1];

function call(method, url, { site = LOCAL, token, payload, headers = {} } = {}) {
  return app.inject({
    method,
    url,
    payload,
    headers: { host: site.host, ...(token ? { cookie: `nw_session=${token}` } : {}), ...headers },
  });
}

async function register(authenticator, { site = LOCAL, name = 'Laptop', token } = {}) {
  const options = await call('POST', '/api/passkeys/options', { site, token });
  const response = authenticator.register(options.json());
  const res = await call('POST', '/api/passkeys', { site, token, payload: { name, response } });
  return { res, token: tokenOf(res) };
}

async function signIn(authenticator, { site = LOCAL, overrides, headers } = {}) {
  const options = await call('POST', '/api/auth/login/options', { site, headers });
  if (options.statusCode !== 200) return options;
  const response = authenticator.sign(options.json(), overrides);
  return call('POST', '/api/auth/login', { site, headers, payload: { response } });
}

beforeEach(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'nanowiki-passkeys-'));
  config.dataDir = tmpDir;
  config.trustProxy = false;
  resetRateLimits();
  initSearch();
  app = await build();
});

afterEach(async () => {
  await app.close();
  closeDb();
  config.trustProxy = false;
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('registering and signing in', () => {
  it('registers a passkey and signs this browser in', async () => {
    const { res, token } = await register(authenticatorFor(LOCAL));
    expect(res.statusCode).toBe(201);
    expect(token).toBeTruthy();
    expect(res.json().passkey).toMatchObject({ name: 'Laptop', rpId: 'localhost', lastUsedAt: null });
    const status = await call('GET', '/api/auth/status', { token });
    expect(status.json().authenticated).toBe(true);
  });

  it('signs in with a registered passkey', async () => {
    const authenticator = authenticatorFor(LOCAL);
    await register(authenticator);
    const res = await signIn(authenticator);
    expect(res.statusCode).toBe(200);
    expect(tokenOf(res)).toBeTruthy();
  });

  it('refuses a passkey of another host', async () => {
    const remote = authenticatorFor(REMOTE);
    await register(remote, { site: REMOTE });
    const options = await call('POST', '/api/auth/login/options');
    const response = remote.sign(options.json());
    const res = await call('POST', '/api/auth/login', { payload: { response } });
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toMatch(/wiki\.example\.com/);
  });

  it('refuses an unknown passkey', async () => {
    const res = await signIn(authenticatorFor(LOCAL));
    expect(res.statusCode).toBe(401);
  });

  it('refuses a reused challenge', async () => {
    const authenticator = authenticatorFor(LOCAL);
    await register(authenticator);
    const options = await call('POST', '/api/auth/login/options');
    const response = authenticator.sign(options.json());
    expect((await call('POST', '/api/auth/login', { payload: { response } })).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/login', { payload: { response } })).statusCode).toBe(401);
  });

  it('refuses a response without user verification', async () => {
    const authenticator = authenticatorFor(LOCAL);
    await register(authenticator);
    const res = await signIn(authenticator, { overrides: { userVerified: false } });
    expect(res.statusCode).toBe(401);
  });

  it('refuses a name over 64 characters', async () => {
    const { res } = await register(authenticatorFor(LOCAL), { name: 'x'.repeat(65) });
    expect(res.statusCode).toBe(400);
  });

  it('refuses the same authenticator twice', async () => {
    const authenticator = authenticatorFor(LOCAL);
    await register(authenticator);
    const { res } = await register(authenticator, { name: 'Again' });
    expect(res.statusCode).toBe(409);
  });
});

describe('the Login switch', () => {
  it('needs a passkey session for this host to switch on', async () => {
    const without = await call('PUT', '/api/settings/login', { payload: { enabled: true } });
    expect(without.statusCode).toBe(409);
    expect(without.json().error).toBe('Sign in with a passkey for this address first.');

    const { token: remoteToken } = await register(authenticatorFor(REMOTE), { site: REMOTE });
    const otherHost = await call('PUT', '/api/settings/login', { token: remoteToken, payload: { enabled: true } });
    expect(otherHost.statusCode).toBe(409);

    const { token } = await register(authenticatorFor(LOCAL));
    const res = await call('PUT', '/api/settings/login', { token, payload: { enabled: true } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ enabled: true });
    expect(isLoginEnabled()).toBe(true);
  });

  it('closes live updates opened without a session when it switches on', async () => {
    const socket = () => ({ close: vi.fn(), on: () => {} });
    const anonymous = socket();
    const signedIn = socket();
    trackSocket(null, anonymous);
    trackSocket('a-session-hash', signedIn);
    const { token } = await register(authenticatorFor(LOCAL));
    await call('PUT', '/api/settings/login', { token, payload: { enabled: true } });
    expect(anonymous.close).toHaveBeenCalled();
    expect(signedIn.close).not.toHaveBeenCalled();
  });

  it('refuses a value that is not a boolean', async () => {
    const res = await call('PUT', '/api/settings/login', { payload: { enabled: 'yes' } });
    expect(res.statusCode).toBe(400);
  });

  it('switches off with a session', async () => {
    const { token } = await register(authenticatorFor(LOCAL));
    setLoginEnabled(true);
    const res = await call('PUT', '/api/settings/login', { token, payload: { enabled: false } });
    expect(res.json()).toEqual({ enabled: false });
  });
});

describe('removing passkeys', () => {
  it('keeps the last passkey for this host while Login is on', async () => {
    const { res, token } = await register(authenticatorFor(LOCAL));
    setLoginEnabled(true);
    const del = await call('DELETE', `/api/passkeys/${res.json().passkey.id}`, { token });
    expect(del.statusCode).toBe(409);
  });

  it('allows it when another passkey of this host exists', async () => {
    const { res: first } = await register(authenticatorFor(LOCAL));
    const { token } = await register(authenticatorFor(LOCAL), { name: 'Phone' });
    setLoginEnabled(true);
    const del = await call('DELETE', `/api/passkeys/${first.json().passkey.id}`, { token });
    expect(del.statusCode).toBe(204);
  });

  it('allows removing the last passkey of another host', async () => {
    const { res: remote } = await register(authenticatorFor(REMOTE), { site: REMOTE });
    const { token } = await register(authenticatorFor(LOCAL));
    setLoginEnabled(true);
    const del = await call('DELETE', `/api/passkeys/${remote.json().passkey.id}`, { token });
    expect(del.statusCode).toBe(204);
  });

  it('removing a passkey ends its sessions', async () => {
    const { res: first, token: firstToken } = await register(authenticatorFor(LOCAL));
    const { token } = await register(authenticatorFor(LOCAL), { name: 'Phone' });
    setLoginEnabled(true);
    await call('DELETE', `/api/passkeys/${first.json().passkey.id}`, { token });
    expect((await call('GET', '/api/files', { token: firstToken })).statusCode).toBe(401);
    expect((await call('GET', '/api/files', { token })).statusCode).toBe(200);
  });

  it('clears the cookie when the own passkey goes', async () => {
    const { res, token } = await register(authenticatorFor(LOCAL));
    const del = await call('DELETE', `/api/passkeys/${res.json().passkey.id}`, { token });
    expect(del.statusCode).toBe(204);
    expect(del.headers['set-cookie']).toMatch(/Max-Age=0/);
  });

  it('answers 404 for an unknown passkey', async () => {
    expect((await call('DELETE', '/api/passkeys/nope')).statusCode).toBe(404);
  });
});

describe('rate limits', () => {
  it('locks a client out after 5 failed sign-ins', async () => {
    const stranger = authenticatorFor(LOCAL);
    for (let i = 0; i < 5; i++) expect((await signIn(stranger)).statusCode).toBe(401);
    const res = await call('POST', '/api/auth/login/options');
    expect(res.statusCode).toBe(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('counts clients behind a proxy separately with TRUST_PROXY', async () => {
    await app.close();
    config.trustProxy = true;
    app = await build();
    const stranger = authenticatorFor(LOCAL);
    const a = { 'x-forwarded-for': '203.0.113.1' };
    for (let i = 0; i < 5; i++) await signIn(stranger, { headers: a });
    expect((await call('POST', '/api/auth/login/options', { headers: a })).statusCode).toBe(429);
    const b = { 'x-forwarded-for': '203.0.113.2' };
    expect((await call('POST', '/api/auth/login/options', { headers: b })).statusCode).toBe(200);
  });

  it('a successful sign-in clears the failures', async () => {
    const owner = authenticatorFor(LOCAL);
    await register(owner);
    const stranger = authenticatorFor(LOCAL);
    for (let i = 0; i < 4; i++) await signIn(stranger);
    expect((await signIn(owner)).statusCode).toBe(200);
    for (let i = 0; i < 4; i++) await signIn(stranger);
    expect((await call('POST', '/api/auth/login/options')).statusCode).toBe(200);
  });

  it('refuses more than 20 sign-in calls in the window', async () => {
    for (let i = 0; i < 20; i++) expect((await call('POST', '/api/auth/login/options')).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/login/options')).statusCode).toBe(429);
  });

  it('caps pending challenges per client at 5', async () => {
    const owner = authenticatorFor(LOCAL);
    await register(owner);
    const first = (await call('POST', '/api/auth/login/options')).json();
    for (let i = 0; i < 5; i++) await call('POST', '/api/auth/login/options');
    const res = await call('POST', '/api/auth/login', { payload: { response: owner.sign(first) } });
    expect(res.statusCode).toBe(401);
  });
});
