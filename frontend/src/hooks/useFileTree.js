/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import * as api from '../api.js';

export function useFileTree({ onError, showConfirm, showPrompt, onCreated } = {}) {
  const [tree, setTree] = useState([]);
  const inFlight = useRef(null);
  const followUp = useRef(null);

  // One tree request at a time. Calls that come in while one is running (a burst of
  // watcher events, e.g. a folder copied into the wiki) share a single follow-up
  // request, so the tree ends up current without one full reload per event and
  // without an older response overwriting a newer one.
  const refresh = useCallback(() => {
    const load = () =>
      api
        .getFiles()
        .then(setTree, (err) => onError?.(`Failed to load files: ${err.message}`))
        .finally(() => {
          inFlight.current = null;
        });

    if (!inFlight.current) return (inFlight.current = load());
    followUp.current ??= inFlight.current.then(() => {
      followUp.current = null;
      return (inFlight.current = load());
    });
    return followUp.current;
  }, [onError]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const create = useCallback(
    async (type, parentPath) => {
      const label = type === 'folder' ? 'Folder name:' : 'File name:';
      const name = showPrompt ? await showPrompt(label) : prompt(label);
      if (!name) return;
      const path = parentPath ? `${parentPath}/${name}` : name;
      try {
        await api.createEntry(type, path);
        await refresh();
        if (parentPath) onCreated?.(parentPath);
        const normalizedPath = type === 'file' && !path.endsWith('.md') ? path + '.md' : path;
        return normalizedPath;
      } catch (err) {
        onError?.(`Failed to create ${type}: ${err.message}`);
      }
    },
    [refresh, onError, showPrompt, onCreated],
  );

  const rename = useCallback(
    async (path, newPath) => {
      try {
        await api.renameEntry(path, newPath);
        await refresh();
      } catch (err) {
        onError?.(`Failed to rename: ${err.message}`);
      }
    },
    [refresh, onError],
  );

  const remove = useCallback(
    async (path) => {
      const ok = showConfirm ? await showConfirm(`Delete "${path}"?`) : confirm(`Delete "${path}"?`);
      if (!ok) return;
      try {
        await api.deleteEntry(path);
        await refresh();
      } catch (err) {
        onError?.(`Failed to delete: ${err.message}`);
      }
    },
    [refresh, onError, showConfirm],
  );

  const move = useCallback(
    async (path, targetFolderPath) => {
      const name = path.split('/').pop();
      const newPath = targetFolderPath ? `${targetFolderPath}/${name}` : name;
      if (newPath === path) return;
      try {
        await api.renameEntry(path, newPath);
        await refresh();
      } catch (err) {
        onError?.(`Failed to move: ${err.message}`);
      }
    },
    [refresh, onError],
  );

  return { tree, refresh, create, rename, remove, move };
}
