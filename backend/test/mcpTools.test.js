/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../src/config.js';
import { initSearch, search } from '../src/services/search.js';
import { closeDb } from '../src/services/db.js';
import { TOOLS, ToolInputError, isToolEnabled, toolStates } from '../src/services/mcpTools.js';

let tmpDir, outside;
const run = (name, args = {}) => TOOLS.find((tool) => tool.name === name).run(args);

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'nanowiki-mcp-tools-'));
  outside = mkdtempSync(join(tmpdir(), 'nanowiki-outside-'));
  config.dataDir = tmpDir;
  writeFileSync(join(tmpDir, 'readme.md'), '# Readme\nhello world');
  mkdirSync(join(tmpDir, 'notes/sub'), { recursive: true });
  writeFileSync(join(tmpDir, 'notes/a.md'), '# A');
  writeFileSync(join(tmpDir, 'notes/sub/b.md'), '# B');
  writeFileSync(join(tmpDir, 'notes/pic.png'), 'png');
  mkdirSync(join(tmpDir, '.hidden'));
  writeFileSync(join(tmpDir, '.hidden/x.md'), 'secret');
  writeFileSync(join(outside, 'secret.md'), 'outside');
  symlinkSync(join(outside, 'secret.md'), join(tmpDir, 'link.md'));
  symlinkSync(outside, join(tmpDir, 'out'));
  initSearch();
});

afterEach(() => {
  closeDb();
  rmSync(tmpDir, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

describe('list_pages', () => {
  it('lists folders and pages as flat paths, skipping dotfiles, symlinks and other files', async () => {
    expect(await run('list_pages')).toBe(
      ['notes/', 'notes/sub/', 'notes/sub/b.md', 'notes/a.md', 'readme.md'].join('\n'),
    );
  });

  it('lists only under folder', async () => {
    expect(await run('list_pages', { folder: 'notes/sub/' })).toBe('notes/sub/b.md');
  });

  it('says so when there are no pages', async () => {
    mkdirSync(join(tmpDir, 'empty'));
    expect(await run('list_pages', { folder: 'empty' })).toBe('(no pages)');
  });

  it('refuses a folder that does not exist', async () => {
    await expect(run('list_pages', { folder: 'nope' })).rejects.toThrow(/not found/i);
  });
});

describe('read_page and search_pages', () => {
  it('reads a page', async () => {
    expect(await run('read_page', { path: 'notes/a.md' })).toBe('# A');
  });

  it('adds .md when missing and accepts a leading slash', async () => {
    expect(await run('read_page', { path: '/notes/a' })).toBe('# A');
  });

  it('reports a missing page', async () => {
    await expect(run('read_page', { path: 'missing.md' })).rejects.toThrow(/Page not found: missing\.md/);
  });

  it('searches', async () => {
    const results = JSON.parse(await run('search_pages', { query: 'hello' }));
    expect(results).toEqual([expect.objectContaining({ path: 'readme.md' })]);
  });

  it('refuses an empty query', async () => {
    await expect(run('search_pages', { query: ' ' })).rejects.toBeInstanceOf(ToolInputError);
  });
});

describe('create_page and update_page', () => {
  it('creates a page with parent folders', async () => {
    expect(await run('create_page', { path: 'new/deep/page', content: '# New' })).toBe('Created new/deep/page.md');
    expect(readFileSync(join(tmpDir, 'new/deep/page.md'), 'utf8')).toBe('# New');
  });

  it('refuses to create an existing page', async () => {
    await expect(run('create_page', { path: 'readme.md', content: 'x' })).rejects.toThrow(/already exists/);
    expect(readFileSync(join(tmpDir, 'readme.md'), 'utf8')).toBe('# Readme\nhello world');
  });

  it('updates a page', async () => {
    expect(await run('update_page', { path: 'notes/a.md', content: '# A2' })).toBe('Updated notes/a.md');
    expect(readFileSync(join(tmpDir, 'notes/a.md'), 'utf8')).toBe('# A2');
  });

  it('refuses to update a missing page', async () => {
    await expect(run('update_page', { path: 'missing.md', content: 'x' })).rejects.toThrow(/Page not found/);
    expect(existsSync(join(tmpDir, 'missing.md'))).toBe(false);
  });

  it('refuses content that is not a string', async () => {
    await expect(run('create_page', { path: 'x.md', content: 5 })).rejects.toBeInstanceOf(ToolInputError);
  });

  it('writes update the search index right away', async () => {
    await run('create_page', { path: 'fresh.md', content: 'zebracorn' });
    expect(search('zebracorn')).toEqual([expect.objectContaining({ path: 'fresh.md' })]);
    await run('update_page', { path: 'fresh.md', content: 'unicornzebra' });
    expect(search('unicornzebra')).toEqual([expect.objectContaining({ path: 'fresh.md' })]);
  });
});

describe('path rules', () => {
  it.each([
    ['read_page', { path: '../x.md' }],
    ['read_page', { path: '.nanowiki.db' }],
    ['read_page', { path: '.git/config' }],
    ['read_page', { path: 'notes/.hidden/b.md' }],
    ['read_page', { path: '.hidden/x.md' }],
    ['read_page', { path: 'link.md' }],
    ['read_page', { path: 'out/secret.md' }],
    ['read_page', { path: '' }],
    ['read_page', { path: 'a//b.md' }],
    ['read_page', {}],
    ['list_pages', { folder: 'out' }],
    ['list_pages', { folder: '../' }],
    ['create_page', { path: 'out/new.md', content: 'x' }],
    ['update_page', { path: 'link.md', content: 'x' }],
  ])('%s %j is refused', async (tool, args) => {
    await expect(run(tool, args)).rejects.toBeInstanceOf(ToolInputError);
  });

  it('writes nothing outside the data dir', async () => {
    await run('create_page', { path: 'out/new.md', content: 'x' }).catch(() => {});
    await run('update_page', { path: 'link.md', content: 'x' }).catch(() => {});
    expect(existsSync(join(outside, 'new.md'))).toBe(false);
    expect(readFileSync(join(outside, 'secret.md'), 'utf8')).toBe('outside');
  });
});

describe('tool definitions', () => {
  it('has the five tools, read on and write off by default', () => {
    expect(toolStates({}).map(({ name, access, enabled }) => [name, access, enabled])).toEqual([
      ['list_pages', 'read', true],
      ['read_page', 'read', true],
      ['search_pages', 'read', true],
      ['create_page', 'write', false],
      ['update_page', 'write', false],
    ]);
  });

  it('follows overrides', () => {
    const create = TOOLS.find((tool) => tool.name === 'create_page');
    expect(isToolEnabled(create, { create_page: true })).toBe(true);
  });

  it('marks update_page destructive, create_page not', () => {
    const destructive = Object.fromEntries(TOOLS.map((tool) => [tool.name, tool.destructive]));
    expect(destructive).toMatchObject({ update_page: true, create_page: false });
  });
});
