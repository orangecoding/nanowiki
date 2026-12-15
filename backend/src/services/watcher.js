/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { watch } from 'chokidar';
import { relative } from 'node:path';
import { lstat, readFile } from 'node:fs/promises';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { upsertIndex, removeIndex } from './search.js';

let watcher = null;
let ready = null;
const clients = new Set();
// relPath -> expiry timer. Every save restarts the window, otherwise the timer of an
// older autosave clears the mark of a newer one and our own write gets reported as
// an external change.
const recentlySaved = new Map();

export function markSaved(relPath) {
  clearTimeout(recentlySaved.get(relPath));
  recentlySaved.set(
    relPath,
    setTimeout(() => recentlySaved.delete(relPath), 5000),
  );
}

export function addClient(socket) {
  clients.add(socket);
  socket.on('close', () => clients.delete(socket));
}

function broadcast(event) {
  const msg = JSON.stringify(event);
  for (const client of clients) {
    if (client.readyState === 1) client.send(msg);
  }
}

/** Starts watching the data dir. Resolves once the initial scan is done. */
export function startWatcher() {
  if (watcher) return ready;
  watcher = watch(config.dataDir, {
    // Only folders and .md files matter. Skipping images and other assets keeps the
    // number of watched paths down on big wikis.
    ignored: (path, stats) => {
      const base = path.split('/').pop();
      if (base.startsWith('.')) return true;
      return Boolean(stats?.isFile()) && !base.endsWith('.md');
    },
    persistent: true,
    ignoreInitial: true,
    followSymlinks: false,
  });
  ready = new Promise((resolve) => watcher.once('ready', resolve));

  // Without a listener an 'error' event (EACCES, EMFILE, ...) would crash the process
  watcher.on('error', (err) => logger.error(`File watcher: ${err.message}`));

  // A symlinked page may point outside the wiki: the startup scan skips those, and so does this.
  // Resolves to false for a symlink or a file that is already gone.
  const indexPage = (abs, relPath) =>
    lstat(abs)
      .then(async (stats) => {
        if (!stats.isFile()) return false;
        upsertIndex(relPath, await readFile(abs, 'utf8'));
        return true;
      })
      .catch(() => false);

  watcher.on('add', (abs) => {
    if (!abs.endsWith('.md')) return;
    const relPath = relative(config.dataDir, abs);
    indexPage(abs, relPath).then((isPage) => {
      if (isPage) broadcast({ type: 'file:added', path: relPath });
    });
  });
  watcher.on('change', (abs) => {
    if (!abs.endsWith('.md')) return;
    const relPath = relative(config.dataDir, abs);
    indexPage(abs, relPath).then((isPage) => {
      if (isPage && !recentlySaved.has(relPath)) broadcast({ type: 'file:changed', path: relPath });
    });
  });
  watcher.on('unlink', (abs) => {
    if (!abs.endsWith('.md')) return;
    const relPath = relative(config.dataDir, abs);
    try {
      removeIndex(relPath);
    } catch {}
    broadcast({ type: 'file:deleted', path: relPath });
  });
  watcher.on('addDir', (abs) => {
    broadcast({ type: 'file:added', path: relative(config.dataDir, abs) + '/' });
  });
  watcher.on('unlinkDir', (abs) => {
    broadcast({ type: 'file:deleted', path: relative(config.dataDir, abs) + '/' });
  });
  return ready;
}

export async function stopWatcher() {
  if (watcher) {
    await watcher.close();
    watcher = null;
    ready = null;
  }
}
