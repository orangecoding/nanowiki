/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../src/config.js';
import { initSearch, search } from '../src/services/search.js';
import { closeDb } from '../src/services/db.js';
import { addClient, markSaved, startWatcher, stopWatcher } from '../src/services/watcher.js';

let tmpDir;
let events;

async function waitFor(check, timeout = 3000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error('timed out waiting for watcher');
    await new Promise((r) => setTimeout(r, 20));
  }
}

const paths = (type) => events.filter((e) => e.type === type).map((e) => e.path);

beforeEach(async () => {
  // os.tmpdir() is a symlink on macOS (/var -> /private/var), keep it that way on purpose
  tmpDir = mkdtempSync(join(tmpdir(), 'nanowiki-watch-'));
  config.dataDir = tmpDir;
  initSearch();
  events = [];
  addClient({ readyState: 1, send: (msg) => events.push(JSON.parse(msg)), on: () => {} });
  await startWatcher();
});

afterEach(async () => {
  await stopWatcher();
  closeDb();
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('watcher', () => {
  it('leaves a symlinked page out of the index, like the startup scan does', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'nanowiki-outside-'));
    writeFileSync(join(outside, 'secret.md'), 'zanzibarsecret outside the wiki');
    symlinkSync(join(outside, 'secret.md'), join(tmpDir, 'link.md'));
    writeFileSync(join(tmpDir, 'real.md'), 'realpagemarker');
    await waitFor(() => search('realpagemarker').length === 1);
    writeFileSync(join(outside, 'secret.md'), 'zanzibarsecret changed');
    await new Promise((r) => setTimeout(r, 300));
    expect(search('zanzibarsecret')).toEqual([]);
    expect(paths('file:added')).not.toContain('link.md');
    rmSync(outside, { recursive: true, force: true });
  });

  it('broadcasts and indexes new markdown files with data dir relative paths', async () => {
    mkdirSync(join(tmpDir, 'sub'));
    writeFileSync(join(tmpDir, 'sub', 'note.md'), 'zebrafinch');
    writeFileSync(join(tmpDir, 'sub', 'image.png'), 'not markdown');

    await waitFor(() => paths('file:added').includes('sub/note.md'));
    await waitFor(() => search('zebrafinch').length === 1);
    expect(paths('file:added')).toContain('sub/');
    expect(paths('file:added')).not.toContain('sub/image.png');
  });

  it('indexes every file of a folder copied in at once', async () => {
    const src = mkdtempSync(join(tmpdir(), 'nanowiki-src-'));
    for (let i = 0; i < 100; i++) writeFileSync(join(src, `b${i}.md`), `bulkword ${i}`);
    const { cpSync } = await import('node:fs');
    cpSync(src, join(tmpDir, 'bulk'), { recursive: true });
    rmSync(src, { recursive: true, force: true });

    // chokidar may report a fresh file twice (rename + change), so count unique paths
    await waitFor(() => new Set(paths('file:added').filter((p) => p.startsWith('bulk/b'))).size === 100);
    await waitFor(() => search('bulkword').length === 20); // search() caps at 20 hits
  });

  it('reports external edits but not our own saves', async () => {
    writeFileSync(join(tmpDir, 'page.md'), 'first');
    await waitFor(() => paths('file:added').includes('page.md'));

    markSaved('page.md');
    writeFileSync(join(tmpDir, 'page.md'), 'ownedit');
    await waitFor(() => search('ownedit').length === 1);

    // markSaved window still open, so this external edit is also swallowed. Leave it.
    // A different file shows the external path works:
    writeFileSync(join(tmpDir, 'other.md'), 'x');
    await waitFor(() => paths('file:added').includes('other.md'));
    writeFileSync(join(tmpDir, 'other.md'), 'external edit');
    await waitFor(() => paths('file:changed').includes('other.md'));

    expect(paths('file:changed')).not.toContain('page.md');
  });

  it('removes deleted files from the index', async () => {
    writeFileSync(join(tmpDir, 'gone.md'), 'vanishword');
    await waitFor(() => search('vanishword').length === 1);
    rmSync(join(tmpDir, 'gone.md'));
    await waitFor(() => paths('file:deleted').includes('gone.md'));
    await waitFor(() => search('vanishword').length === 0);
  });
});
