/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

async function request(url, opts = {}) {
  const hasBody = !!opts.body;
  const hasOpts = opts.method || hasBody || opts.headers;
  const fetchOpts = hasOpts
    ? {
        headers: hasBody ? { 'Content-Type': 'application/json', ...opts.headers } : (opts.headers ?? {}),
        ...opts,
        body: hasBody ? JSON.stringify(opts.body) : undefined,
      }
    : undefined;
  const res = await (fetchOpts ? fetch(url, fetchOpts) : fetch(url));
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw Object.assign(new Error(err.error ?? 'Request failed'), { status: res.status });
  }
  if (res.status === 204) return null;
  return res.json();
}

// File and folder names may contain '#', '?', '%' or spaces, so every path segment is encoded
const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');

export const getFiles = () => request('/api/files');

export const createEntry = (type, path) => request('/api/files', { method: 'POST', body: { type, path } });

export const renameEntry = (path, newPath) =>
  request(`/api/files/${encodePath(path)}`, { method: 'PUT', body: { newPath } });

export const deleteEntry = (path) => request(`/api/files/${encodePath(path)}`, { method: 'DELETE' });

export const getContent = (path) => request(`/api/content/${encodePath(path)}`).then((r) => r.content);

export const saveContent = (path, content) =>
  request(`/api/content/${encodePath(path)}`, { method: 'PUT', body: { content } });

export function uploadImage(mdPath, file) {
  const fd = new FormData();
  fd.append('file', file);
  return fetch(`/api/images/${encodePath(mdPath)}`, { method: 'POST', body: fd }).then(async (r) => {
    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      throw new Error(err.error ?? `Upload failed: ${r.status}`);
    }
    return r.json();
  });
}

export const searchFiles = (q) => request(`/api/search?q=${encodeURIComponent(q)}`);

let _version;
export const getVersion = () => (_version ??= request('/api/version').then((r) => r.version));

// filesPath is a decoded image path like "/files/sub dir/image.png"
export const deleteImage = (filesPath) => {
  const relPath = filesPath.replace(/^\/files\//, '');
  return request(`/api/images/${encodePath(relPath)}`, { method: 'DELETE' });
};

export const getLlmConfig = () => request('/api/llm/config');

export const rewriteWithLlm = (markdown, tone, style) =>
  request('/api/llm/rewrite', { method: 'POST', body: { markdown, tone, style } });
