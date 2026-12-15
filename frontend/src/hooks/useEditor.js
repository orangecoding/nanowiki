/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import * as api from '../api.js';

// "/files/My%20Notes/my\_pic.png" as written in markdown -> "/files/My Notes/my_pic.png"
function decodeFilesUrl(url) {
  return url
    .replace(/\\([!-/:-@[-`{-~])/g, '$1')
    .split('/')
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    })
    .join('/');
}

// Local images a note shows, as decoded /files/ paths, so encoded and plain spellings compare equal
export function extractLocalImageUrls(markdown) {
  const urls = new Set();
  // Standard markdown images: ![alt](/files/...) or ![alt](/files/... "title")
  for (const m of markdown.matchAll(/!\[[^\]]*\]\((\/files\/[^)\s]+)/g)) {
    urls.add(decodeFilesUrl(m[1]));
  }
  // HTML img tags: <img src="/files/..." ...>
  for (const m of markdown.matchAll(/src="(\/files\/[^"]+)"/g)) {
    urls.add(decodeFilesUrl(m[1]));
  }
  return urls;
}

export function useEditor(filePath, { onError, onImageDelete } = {}) {
  const [content, setContentState] = useState('');
  const [dirty, setDirty] = useState(false);
  const [savedState, setSavedState] = useState('idle'); // 'idle' | 'saving' | 'saved'
  const saveTimer = useRef(null);
  const savedResetTimer = useRef(null);
  const latestPath = useRef(filePath);
  const onErrorRef = useRef(onError);
  const onImageDeleteRef = useRef(onImageDelete);
  const pendingSave = useRef(null);
  // Every image the open note showed since it was opened, and the ones its saved version still shows
  const sessionImages = useRef(new Set());
  const savedImages = useRef(new Set());
  // Images removed from the previously open note, deleted when the next note is left
  const orphans = useRef([]);

  useEffect(() => {
    onErrorRef.current = onError;
  });
  useEffect(() => {
    onImageDeleteRef.current = onImageDelete;
  });

  useEffect(() => {
    latestPath.current = filePath;
    clearTimeout(saveTimer.current);

    // An image removed from a note is deleted only after one more note was open, so cutting it
    // in one note and pasting it into the next keeps the file. Undo inside a note never loses it
    // either, and the server keeps every image that some note still links to.
    const removed = [...sessionImages.current].filter((url) => !savedImages.current.has(url));
    const due = orphans.current;
    orphans.current = removed;
    sessionImages.current = new Set();
    savedImages.current = new Set();
    if (due.length > 0) {
      Promise.resolve(pendingSave.current)
        .catch(() => {})
        .then(() => {
          for (const url of due) onImageDeleteRef.current?.(url);
        });
    }
  }, [filePath]);

  // Load content when file changes
  useEffect(() => {
    if (!filePath) {
      setContentState('');
      setDirty(false);
      return;
    }
    let current = true;
    api
      .getContent(filePath)
      .then((c) => {
        // A slower load of the previous note must not end up under this note's path
        if (!current) return;
        setContentState(c);
        setDirty(false);
        setSavedState('idle');
        savedImages.current = extractLocalImageUrls(c);
        sessionImages.current = new Set(savedImages.current);
      })
      .catch((err) => {
        if (current) onErrorRef.current?.(`Failed to load file: ${err.message ?? err}`);
      });
    return () => {
      current = false;
    };
  }, [filePath]);

  // Update title dirty indicator
  useEffect(() => {
    const base = 'NanoWiki';
    document.title = dirty ? `● ${base}` : base;
  }, [dirty]);

  const setContent = useCallback((newContent) => {
    setContentState(newContent);
    setDirty(true);

    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const path = latestPath.current;
      if (!path) return;
      setSavedState('saving');
      pendingSave.current = api.saveContent(path, newContent).then(
        () => {
          if (latestPath.current !== path) return;
          setDirty(false);
          setSavedState('saved');
          clearTimeout(savedResetTimer.current);
          savedResetTimer.current = setTimeout(() => setSavedState('idle'), 2000);
          savedImages.current = extractLocalImageUrls(newContent);
          for (const url of savedImages.current) sessionImages.current.add(url);
        },
        (err) => {
          if (latestPath.current === path) setSavedState('idle');
          onErrorRef.current?.(`Failed to save: ${err.message ?? err}`);
        },
      );
    }, 500);
  }, []);

  // A save refused while the session was gone (401) is tried again once the user signed back in
  const latest = useRef({ content, dirty });
  useEffect(() => {
    latest.current = { content, dirty };
  });
  useEffect(() => {
    const onSignedIn = () => {
      if (latest.current.dirty) setContent(latest.current.content);
    };
    window.addEventListener('nanowiki:signed-in', onSignedIn);
    return () => window.removeEventListener('nanowiki:signed-in', onSignedIn);
  }, [setContent]);

  useEffect(() => {
    return () => {
      clearTimeout(saveTimer.current);
      clearTimeout(savedResetTimer.current);
    };
  }, []);

  return { content, dirty, savedState, setContent };
}
