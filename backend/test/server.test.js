/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../src/config.js';

let tmpDir, app;

beforeEach(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'nanowiki-test-'));
  config.dataDir = tmpDir;
  const { build } = await import('../src/server.js');
  app = await build();
});

afterEach(async () => {
  await app.close();
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('build()', () => {
  it('starts and returns 200 on GET /api/files', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/files' });
    expect(res.statusCode).toBe(200);
  });

  const frontendBuilt = existsSync(new URL('../../frontend/dist/index.html', import.meta.url));
  it.skipIf(!frontendBuilt)('serves index.html for unknown page routes (SPA fallback)', async () => {
    const res = await app.inject({ method: 'GET', url: '/some/deep/route', headers: { accept: 'text/html' } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
  });

  it.skipIf(!frontendBuilt)('answers 404 for missing assets instead of index.html', async () => {
    const res = await app.inject({ method: 'GET', url: '/assets/gone-123.js', headers: { accept: '*/*' } });
    expect(res.statusCode).toBe(404);
  });
});
