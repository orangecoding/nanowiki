/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../src/config.js';

let tmpDir;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'nanowiki-test-'));
  config.dataDir = tmpDir;
});

afterAll(() => {
  if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
});

describe('build()', () => {
  it('starts and returns 200 on GET /api/files', async () => {
    const { build } = await import('../src/server.js');
    const app = await build();
    const res = await app.inject({ method: 'GET', url: '/api/files' });
    expect(res.statusCode).toBe(200);
    await app.close();
  });

  const frontendBuilt = existsSync(new URL('../../frontend/dist/index.html', import.meta.url));
  it.skipIf(!frontendBuilt)('serves index.html for unknown page routes (SPA fallback)', async () => {
    const { build } = await import('../src/server.js');
    const app = await build();
    const res = await app.inject({ method: 'GET', url: '/some/deep/route', headers: { accept: 'text/html' } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    await app.close();
  });

  it.skipIf(!frontendBuilt)('answers 404 for missing assets instead of index.html', async () => {
    const { build } = await import('../src/server.js');
    const app = await build();
    const res = await app.inject({ method: 'GET', url: '/assets/gone-123.js', headers: { accept: '*/*' } });
    expect(res.statusCode).toBe(404);
    await app.close();
  });
});
