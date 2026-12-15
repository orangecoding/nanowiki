/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

// Sign-in sessions. The cookie carries a random token; the database keeps only its SHA-256, so a
// copy of `.nanowiki.db` signs nobody in. A session lives as long as its row is not expired and the
// passkey it was made with still exists.

import crypto from 'node:crypto';
import { getDb } from './db.js';
import { isLoginEnabled } from './settings.js';

const COOKIE = 'nw_session';
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

// What anyone may call while Login is on: the login screen needs these before it has a session
const PUBLIC_ROUTES = new Set([
  'GET /api/version',
  'GET /api/auth/status',
  'POST /api/auth/login/options',
  'POST /api/auth/login',
]);

// tokenHash -> open WebSockets, closed when the session ends
const sockets = new Map();

const hashToken = (token) => crypto.createHash('sha256').update(token, 'utf8').digest('hex');

export function createSession(passkeyId, now = Date.now()) {
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  const token = crypto.randomBytes(32).toString('base64url');
  const session = { tokenHash: hashToken(token), passkeyId, createdAt: now, expiresAt: now + TTL_MS };
  db.prepare('INSERT INTO sessions (token_hash, passkey_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    session.tokenHash,
    passkeyId,
    session.createdAt,
    session.expiresAt,
  );
  return { token, session };
}

function tokenFromCookie(header) {
  for (const part of (header ?? '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === COOKIE) return value.join('=') || null;
  }
  return null;
}

export function readSession(req) {
  const db = getDb();
  const token = tokenFromCookie(req.headers.cookie);
  if (!db || !token) return null;
  const row = db
    .prepare(
      `SELECT s.token_hash, s.passkey_id, s.created_at, s.expires_at FROM sessions s
       JOIN passkeys p ON p.id = s.passkey_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(hashToken(token), Date.now());
  if (!row) return null;
  return { tokenHash: row.token_hash, passkeyId: row.passkey_id, createdAt: row.created_at, expiresAt: row.expires_at };
}

function closeSockets(tokenHash) {
  for (const socket of sockets.get(tokenHash) ?? []) socket.close();
  sockets.delete(tokenHash);
}

export function deleteSession(tokenHash) {
  getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  closeSockets(tokenHash);
}

export function deleteSessionsOfPasskey(passkeyId) {
  const db = getDb();
  const rows = db.prepare('SELECT token_hash FROM sessions WHERE passkey_id = ?').all(passkeyId);
  db.prepare('DELETE FROM sessions WHERE passkey_id = ?').run(passkeyId);
  for (const row of rows) closeSockets(row.token_hash);
}

/** Live update sockets by session; `null` holds the ones opened without a session (Login off). */
export function trackSocket(tokenHash, socket) {
  if (!sockets.has(tokenHash)) sockets.set(tokenHash, new Set());
  sockets.get(tokenHash).add(socket);
  socket.on('close', () => {
    const open = sockets.get(tokenHash);
    open?.delete(socket);
    if (open?.size === 0) sockets.delete(tokenHash);
  });
}

/** Login just went on: sockets opened without a session must not keep getting live updates. */
export function closeSocketsWithoutSession() {
  for (const socket of sockets.get(null) ?? []) socket.close();
  sockets.delete(null);
}

// Secure everywhere but localhost: other hosts need HTTPS for passkeys anyway, also when a proxy
// terminates TLS and this server only sees plain HTTP
function cookieAttributes(req, maxAgeSeconds) {
  const local = req.hostname === 'localhost' || req.hostname.endsWith('.localhost');
  return `Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${local ? '' : '; Secure'}`;
}

export function setSessionCookie(req, reply, token) {
  reply.header('set-cookie', `${COOKIE}=${token}; ${cookieAttributes(req, TTL_MS / 1000)}`);
}

export function clearSessionCookie(req, reply) {
  reply.header('set-cookie', `${COOKIE}=; ${cookieAttributes(req, 0)}`);
}

const isGuardedRoute = (route) => route.startsWith('/api/') || route.startsWith('/files/') || route === '/ws';

// Browsers mark where a request comes from in Sec-Fetch-Site, whatever a proxy does to Host. Another
// site (or a sibling subdomain) must not change anything here: rotate the MCP token, burn the
// sign-in rate limit, write pages. Clients without the header (old browsers, scripts) pass.
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const FOREIGN_SITES = new Set(['cross-site', 'same-site']);
const isForeignWrite = (req, route) =>
  route.startsWith('/api/') && !READ_METHODS.has(req.method) && FOREIGN_SITES.has(req.headers['sec-fetch-site']);

/**
 * onRequest hook. Refuses writes from other sites, then always attaches the session (Settings
 * needs it with Login off too). While Login is on, API, data files and the WebSocket need one.
 * Checks the matched route, never the raw URL, so a percent-encoded spelling cannot slip past. The
 * SPA and its assets stay public so the login screen can load; /mcp has its own token.
 */
export async function authGuard(req, reply) {
  const route = req.routeOptions?.url;
  if (route && isForeignWrite(req, route)) return reply.status(403).send({ error: 'Cross-site request refused' });
  req.session = readSession(req);
  if (!isLoginEnabled()) return;
  if (!route || !isGuardedRoute(route) || PUBLIC_ROUTES.has(`${req.method} ${route}`)) return;
  if (!req.session) return reply.status(401).send({ error: 'Login required' });
}
