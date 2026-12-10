/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { sep } from 'node:path';
import { listMdFiles, readContent, writeContent } from './fileSystem.js';

export const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg']);

// encodeURIComponent leaves !'()* alone, and a bare parenthesis ends a markdown link early
function encodeSegment(segment) {
  return encodeURIComponent(segment).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function decodeSegment(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function toSlashes(relPath) {
  return relPath
    .split(sep)
    .join('/')
    .replace(/^\/+|\/+$/g, '');
}

// Percent-encodes each segment of a relative path, safe to put into markdown or HTML
export function encodeUrlPath(relPath) {
  return toSlashes(relPath).split('/').map(encodeSegment).join('/');
}

// The URL a file in the data dir is served at
export function filesUrl(relPath) {
  return '/files/' + encodeUrlPath(relPath);
}

// A /files/ URL as written in a note, in markdown (`![](...)`) or HTML (`src="..."`)
const FILES_URL = /\/files\/(?:\\.|[^\s"'<>\\])+/g;

// Markdown backslash escapes, e.g. the serializer writes `my\\_pic.png`
function unescapeMarkdown(text) {
  return text.replace(/\\([!-/:-@[-`{-~])/g, '$1');
}

function count(str, ch) {
  return str.split(ch).length - 1;
}

// Every /files/ URL in a note with the data-dir relative path it points to
function findFilesUrls(content) {
  const found = [];
  for (const match of content.matchAll(FILES_URL)) {
    let url = match[0];
    // The `)` closing a markdown link is not part of the URL
    while (url.endsWith(')') && count(url, '(') < count(url, ')')) url = url.slice(0, -1);
    const path = unescapeMarkdown(url.slice('/files/'.length)).split('/').map(decodeSegment).join('/');
    found.push({ index: match.index, url, path });
  }
  return found;
}

async function readNotes() {
  const notes = [];
  for (const path of await listMdFiles('')) {
    try {
      notes.push({ path, content: await readContent(path) });
    } catch {
      // vanished between listing and reading
    }
  }
  return notes;
}

// True when any note still links to the file, encoded or written as-is
export async function isFileReferenced(relPath) {
  const target = toSlashes(relPath);
  for (const { content } of await readNotes()) {
    // Written as-is, e.g. with spaces, so not a parseable link but still the note's text
    if (unescapeMarkdown(content).includes(`/files/${target}`)) return true;
    if (findFilesUrls(content).some((u) => u.path === target)) return true;
  }
  return false;
}

// After a file or folder moved from oldRel to newRel, point every /files/ link into it at the new place.
// Returns the notes that were rewritten.
export async function rewriteFileLinks(oldRel, newRel) {
  const from = toSlashes(oldRel);
  const to = toSlashes(newRel);
  const rewritten = [];
  for (const { path, content } of await readNotes()) {
    let next = '';
    let last = 0;
    let changed = false;
    for (const { index, url, path: target } of findFilesUrls(content)) {
      if (target !== from && !target.startsWith(from + '/')) continue;
      next += content.slice(last, index) + filesUrl(to + target.slice(from.length));
      last = index + url.length;
      changed = true;
    }
    if (!changed) continue;
    next += content.slice(last);
    await writeContent(path, next);
    rewritten.push({ path, content: next });
  }
  return rewritten;
}
