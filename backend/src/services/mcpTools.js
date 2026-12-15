/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

// The tools the MCP endpoint offers. They touch only Markdown pages: never a dotfile (the
// database with the MCP token lives in `.nanowiki.db`), never through a symlink, never
// outside the data dir.

import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config.js';
import { createFile, readContent, safePath, writeContent } from './fileSystem.js';
import { search, upsertIndex } from './search.js';

/** A refusal of the arguments themselves; the endpoint answers it as invalid params. */
export class ToolInputError extends Error {}

const PATH_HINT = 'Use a path relative to the wiki root, like notes/idea.md.';

/**
 * Checks a path from an agent and returns it relative to the data dir. Pages get `.md` appended
 * when it is missing; `allowRoot` lets an empty folder mean the whole wiki.
 */
async function checkPath(raw, { page = true, allowRoot = false } = {}) {
  if (raw === undefined && allowRoot) raw = '';
  if (typeof raw !== 'string') throw new ToolInputError(`Path must be a string. ${PATH_HINT}`);
  let rel = raw.trim().replace(/^\//, '');
  if (!page) rel = rel.replace(/\/$/, '');
  if (!rel) {
    if (allowRoot) return '';
    throw new ToolInputError(`Path must not be empty. ${PATH_HINT}`);
  }
  const segments = rel.split('/');
  if (segments.some((segment) => segment === '' || segment === '..')) {
    throw new ToolInputError(`Invalid path: ${raw}. ${PATH_HINT}`);
  }
  if (segments.some((segment) => segment.startsWith('.'))) {
    throw new ToolInputError(`Hidden files and folders are off limits: ${raw}`);
  }
  if (page && !rel.endsWith('.md')) rel += '.md';
  safePath(rel);
  // Every part that exists must be a real file or folder: a symlink could lead out of the wiki
  const parts = rel.split('/');
  for (let i = 1; i <= parts.length; i++) {
    let stat;
    try {
      stat = await fs.lstat(join(config.dataDir, ...parts.slice(0, i)));
    } catch (err) {
      if (err.code === 'ENOENT') break;
      throw err;
    }
    if (stat.isSymbolicLink()) throw new ToolInputError(`Symbolic links are not followed: ${raw}`);
  }
  return rel;
}

function requireString(value, name) {
  if (typeof value !== 'string') throw new ToolInputError(`${name} must be a string.`);
  return value;
}

// Folders first at every level, like the file tree, each as a full path; dotfiles and symlinks skipped
async function listUnder(rel) {
  const lines = [];
  const entries = await fs.readdir(join(config.dataDir, rel), { withFileTypes: true });
  const visible = entries
    .filter((entry) => !entry.name.startsWith('.') && !entry.isSymbolicLink())
    .sort((a, b) => a.name.localeCompare(b.name));
  const prefix = rel ? `${rel}/` : '';
  for (const entry of visible.filter((e) => e.isDirectory())) {
    lines.push(`${prefix}${entry.name}/`, ...(await listUnder(prefix + entry.name)));
  }
  for (const entry of visible.filter((e) => e.isFile() && e.name.endsWith('.md'))) {
    lines.push(prefix + entry.name);
  }
  return lines;
}

const pathProperty = { type: 'string', description: 'Page path relative to the wiki root, e.g. notes/idea.md.' };
const contentProperty = { type: 'string', description: 'The whole Markdown content of the page.' };

export const TOOLS = [
  {
    name: 'list_pages',
    title: 'List pages',
    description:
      'List the folders (ending in /) and Markdown pages of the wiki, one path per line. Give a folder to list only what is inside it.',
    access: 'read',
    defaultEnabled: true,
    destructive: false,
    inputSchema: {
      type: 'object',
      properties: {
        folder: { type: 'string', description: 'Folder relative to the wiki root. Empty for the whole wiki.' },
      },
      additionalProperties: false,
    },
    async run({ folder }) {
      const rel = await checkPath(folder, { page: false, allowRoot: true });
      const stat = await fs.stat(join(config.dataDir, rel)).catch(() => null);
      if (!stat?.isDirectory()) throw new ToolInputError(`Folder not found: ${folder}`);
      const lines = await listUnder(rel);
      return lines.length ? lines.join('\n') : '(no pages)';
    },
  },
  {
    name: 'read_page',
    title: 'Read a page',
    description: 'Read the Markdown content of one page.',
    access: 'read',
    defaultEnabled: true,
    destructive: false,
    inputSchema: {
      type: 'object',
      properties: { path: pathProperty },
      required: ['path'],
      additionalProperties: false,
    },
    async run({ path }) {
      const rel = await checkPath(path);
      try {
        return await readContent(rel);
      } catch (err) {
        if (err.code === 'ENOENT') throw new Error(`Page not found: ${rel}`, { cause: err });
        if (err.code === 'EISDIR') throw new Error(`Not a page but a folder: ${rel}`, { cause: err });
        throw err;
      }
    },
  },
  {
    name: 'search_pages',
    title: 'Search pages',
    description: 'Full-text search over all pages. Returns up to 20 matches with path and snippet.',
    access: 'read',
    defaultEnabled: true,
    destructive: false,
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Words to search for (SQLite FTS5 syntax).' } },
      required: ['query'],
      additionalProperties: false,
    },
    async run({ query }) {
      if (!requireString(query, 'query').trim()) throw new ToolInputError('query must not be empty.');
      return JSON.stringify(search(query), null, 2);
    },
  },
  {
    name: 'create_page',
    title: 'Create a page',
    description:
      'Create a new page with the given Markdown content. Missing folders are created. Fails if the page exists.',
    access: 'write',
    defaultEnabled: false,
    destructive: false,
    inputSchema: {
      type: 'object',
      properties: { path: pathProperty, content: contentProperty },
      required: ['path', 'content'],
      additionalProperties: false,
    },
    async run({ path, content }) {
      const rel = await checkPath(path);
      requireString(content, 'content');
      try {
        await createFile(rel, content);
      } catch (err) {
        if (err.code === 'EEXIST') {
          throw new Error(`Page already exists: ${rel}. Use update_page to change it.`, { cause: err });
        }
        throw err;
      }
      upsertIndex(rel, content);
      return `Created ${rel}`;
    },
  },
  {
    name: 'update_page',
    title: 'Update a page',
    description: 'Replace the whole content of an existing page. Read it first: everything not in content is lost.',
    access: 'write',
    defaultEnabled: false,
    destructive: true,
    inputSchema: {
      type: 'object',
      properties: { path: pathProperty, content: contentProperty },
      required: ['path', 'content'],
      additionalProperties: false,
    },
    async run({ path, content }) {
      const rel = await checkPath(path);
      requireString(content, 'content');
      const stat = await fs.stat(join(config.dataDir, rel)).catch(() => null);
      if (!stat?.isFile()) throw new Error(`Page not found: ${rel}. Use create_page to make a new one.`);
      await writeContent(rel, content);
      upsertIndex(rel, content);
      return `Updated ${rel}`;
    },
  },
];

export function isToolEnabled(tool, overrides) {
  return overrides[tool.name] ?? tool.defaultEnabled;
}

export function toolStates(overrides) {
  return TOOLS.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    access: tool.access,
    enabled: isToolEnabled(tool, overrides),
  }));
}
