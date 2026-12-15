/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

// Key-value settings in `.nanowiki.db`:
//   login.enabled  '1' or '0'
//   mcp.enabled    '1' or '0'
//   mcp.token      the MCP bearer token, in plain text so Settings can show and copy it
//   mcp.tools      JSON object tool name -> boolean, only tools that differ from their default,
//                  so a tool added later starts with its own default
// A missing key is the default (everything off). Reads work without an open database.

import crypto from 'node:crypto';
import { getDb } from './db.js';

// Recognisable in logs and secret scanners
const TOKEN_PREFIX = 'nw_';

export function getSetting(key) {
  return getDb()?.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value;
}

export function setSettings(values) {
  const db = getDb();
  if (!db) throw new Error('Database is not open');
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  db.transaction(() => {
    for (const [key, value] of Object.entries(values)) upsert.run(key, value);
  })();
}

export function isLoginEnabled() {
  return getSetting('login.enabled') === '1';
}

export function setLoginEnabled(enabled) {
  setSettings({ 'login.enabled': enabled ? '1' : '0' });
}

function generateToken() {
  return TOKEN_PREFIX + crypto.randomBytes(32).toString('base64url');
}

export function getMcpSettings() {
  let overrides = {};
  try {
    overrides = JSON.parse(getSetting('mcp.tools') ?? '{}');
  } catch {
    // A broken value falls back to the tool defaults
  }
  return {
    enabled: getSetting('mcp.enabled') === '1',
    token: getSetting('mcp.token') || null,
    toolOverrides: overrides && typeof overrides === 'object' && !Array.isArray(overrides) ? overrides : {},
  };
}

/** Turning MCP on the first time creates the token; later toggles keep it. */
export function setMcpEnabled(enabled) {
  const values = { 'mcp.enabled': enabled ? '1' : '0' };
  if (enabled && !getSetting('mcp.token')) values['mcp.token'] = generateToken();
  setSettings(values);
}

export function setMcpToolOverrides(overrides) {
  setSettings({ 'mcp.tools': JSON.stringify(overrides) });
}

/** The old token stops working with the next request. */
export function rotateMcpToken() {
  const token = generateToken();
  setSettings({ 'mcp.token': token });
  return token;
}
