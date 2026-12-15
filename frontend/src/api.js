/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

let onUnauthorized = null;

/** Called when the server answers 401 because the session is gone; the app shows the login screen. */
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

// A 401 from the sign-in endpoints is a failed sign-in, which the login screen shows itself
function reportUnauthorized(url, status) {
  if (status === 401 && !url.startsWith('/api/auth/')) onUnauthorized?.();
}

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
    reportUnauthorized(url, res.status);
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
      reportUnauthorized('/api/images/', r.status);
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

export const getAuthStatus = () => request('/api/auth/status');

export const getSignInOptions = () => request('/api/auth/login/options', { method: 'POST' });

export const signIn = (response) => request('/api/auth/login', { method: 'POST', body: { response } });

export const signOut = () => request('/api/auth/logout', { method: 'POST' });

export const getSettings = () => request('/api/settings');

export const setLoginEnabled = (enabled) => request('/api/settings/login', { method: 'PUT', body: { enabled } });

export const updateMcpSettings = (patch) => request('/api/settings/mcp', { method: 'PUT', body: patch });

export const getMcpToken = () => request('/api/settings/mcp/token').then((r) => r.token);

export const rotateMcpToken = () => request('/api/settings/mcp/token', { method: 'POST' }).then((r) => r.token);

export const getPasskeyOptions = () => request('/api/passkeys/options', { method: 'POST' });

export const addPasskey = (name, response) => request('/api/passkeys', { method: 'POST', body: { name, response } });

export const deletePasskey = (id) => request(`/api/passkeys/${encodeURIComponent(id)}`, { method: 'DELETE' });
