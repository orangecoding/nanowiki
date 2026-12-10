/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

beforeEach(() => {
  global.fetch = vi.fn();
});

describe('api', () => {
  it('getFiles returns parsed JSON', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => [{ type: 'file', name: 'readme.md', path: 'readme.md' }],
    });
    const { getFiles } = await import('../src/api.js?' + Date.now());
    const result = await getFiles();
    expect(result[0].name).toBe('readme.md');
    expect(fetch).toHaveBeenCalledWith('/api/files');
  });

  it('getContent returns content string', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ content: '# Hello' }),
    });
    const { getContent } = await import('../src/api.js?' + Date.now() + 1);
    const content = await getContent('readme.md');
    expect(content).toBe('# Hello');
  });

  it('encodes every path segment so #, ? and % reach the right entry', async () => {
    global.fetch.mockResolvedValue({ ok: true, status: 204, json: async () => ({}) });
    const api = await import('../src/api.js?' + Date.now() + 2);
    await api.deleteEntry('C#');
    await api.renameEntry('My Notes/Why?.md', 'x.md');
    await api.saveContent('100% done.md', '');
    await api.uploadImage('C#/tips.md', new Blob(['x']));
    await api.deleteImage('/files/My Notes/a b#1.png');
    expect(fetch.mock.calls.map((c) => c[0])).toEqual([
      '/api/files/C%23',
      '/api/files/My%20Notes/Why%3F.md',
      '/api/content/100%25%20done.md',
      '/api/images/C%23/tips.md',
      '/api/images/My%20Notes/a%20b%231.png',
    ]);
  });

  it('reports the server error of a failed upload', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 413,
      json: async () => ({ error: 'Image is larger than 10 MB' }),
    });
    const { uploadImage } = await import('../src/api.js?' + Date.now() + 3);
    await expect(uploadImage('a.md', new Blob(['x']))).rejects.toThrow('Image is larger than 10 MB');
  });
});
