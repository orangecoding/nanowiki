/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../src/config.js';
import { initDb, closeDb } from '../src/services/db.js';
import { initSearch } from '../src/services/search.js';
import {
  getSetting,
  setSettings,
  isLoginEnabled,
  setLoginEnabled,
  getMcpSettings,
  setMcpEnabled,
  setMcpToolOverrides,
  rotateMcpToken,
} from '../src/services/settings.js';

let tmpDir;
const extraDirs = [];

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'nanowiki-db-'));
  config.dataDir = tmpDir;
  initSearch();
});

afterEach(() => {
  closeDb();
  rmSync(tmpDir, { recursive: true, force: true });
  for (const dir of extraDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('settings storage', () => {
  it('keeps settings when the search index is rebuilt', () => {
    setLoginEnabled(true);
    closeDb();
    initSearch();
    expect(isLoginEnabled()).toBe(true);
  });

  it('reads defaults while the database is closed', () => {
    closeDb();
    expect(isLoginEnabled()).toBe(false);
    expect(getMcpSettings()).toEqual({ enabled: false, token: null, toolOverrides: {} });
  });

  it('creates the MCP token on first enable and keeps it after that', () => {
    setMcpEnabled(true);
    const { token } = getMcpSettings();
    expect(token).toMatch(/^nw_[\w-]{43}$/);
    setMcpEnabled(false);
    setMcpEnabled(true);
    expect(getMcpSettings()).toMatchObject({ enabled: true, token });
  });

  it('rotates the token', () => {
    setMcpEnabled(true);
    const old = getMcpSettings().token;
    const rotated = rotateMcpToken();
    expect(rotated).not.toBe(old);
    expect(getMcpSettings().token).toBe(rotated);
  });

  it('stores tool overrides and ignores broken JSON', () => {
    setMcpToolOverrides({ create_page: true });
    expect(getMcpSettings().toolOverrides).toEqual({ create_page: true });
    setSettings({ 'mcp.tools': '{broken' });
    expect(getMcpSettings().toolOverrides).toEqual({});
  });

  it('reopens the database when the data dir changes', () => {
    setSettings({ 'login.enabled': '1' });
    const otherDir = mkdtempSync(join(tmpdir(), 'nanowiki-db-other-'));
    extraDirs.push(otherDir);
    config.dataDir = otherDir;
    initDb();
    expect(getSetting('login.enabled')).toBeUndefined();
  });
});
