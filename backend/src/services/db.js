/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

// `.nanowiki.db` in the data dir: the search index (rebuilt on every start, see search.js)
// and the state that must survive a restart: settings, passkeys and sessions.

import Database from 'better-sqlite3';
import { join } from 'node:path';
import { config } from '../config.js';

let db = null;
let openPath = null;

/** Opens the database of the current data dir. Reopens when the data dir changed (tests switch it). */
export function initDb() {
  const path = join(config.dataDir, '.nanowiki.db');
  if (db && openPath === path) return;
  closeDb();
  db = new Database(path);
  openPath = path;
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS passkeys (
      id TEXT PRIMARY KEY,
      public_key BLOB NOT NULL,
      counter INTEGER NOT NULL,
      transports TEXT NOT NULL,
      rp_id TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_used_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      passkey_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
  `);
}

/** The open database, or null when none is open (tests that build the app without one). */
export function getDb() {
  return db;
}

export function closeDb() {
  if (db) {
    db.close();
    db = null;
    openPath = null;
  }
}
