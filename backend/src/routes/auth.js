/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { logger } from '../logger.js';
import { isLoginEnabled, setLoginEnabled } from '../services/settings.js';
import {
  clearSessionCookie,
  closeSocketsWithoutSession,
  createSession,
  deleteSession,
  setSessionCookie,
} from '../services/sessions.js';
import {
  addPasskeyFromResponse,
  createRegistrationOptions,
  createSignInOptions,
  getPasskey,
  relyingParty,
  removePasskey,
  verifySignIn,
} from '../services/passkeys.js';
import { clientIdentity, sendTooManyRequests, signInLockout, signInWindow } from '../services/rateLimit.js';

// The sign-in endpoints are public, so they count against the client's window and lockout
function refuseOverLimit(req, reply) {
  const id = clientIdentity(req);
  const now = Date.now();
  const locked = signInLockout.retryAfterMs(id, now);
  if (locked > 0) return sendTooManyRequests(reply, locked);
  const hit = signInWindow.hit(id, now);
  if (hit.tripped) logger.warn(`Sign-in rate limit reached for ${id}`);
  if (!hit.allowed) return sendTooManyRequests(reply, hit.retryAfterMs);
  return null;
}

export default async function authRoutes(fastify) {
  fastify.get('/api/auth/status', async (req) => ({
    loginEnabled: isLoginEnabled(),
    authenticated: Boolean(req.session),
  }));

  fastify.post('/api/auth/login/options', async (req, reply) => {
    return refuseOverLimit(req, reply) ?? createSignInOptions(req);
  });

  fastify.post('/api/auth/login', async (req, reply) => {
    const refused = refuseOverLimit(req, reply);
    if (refused) return refused;
    const id = clientIdentity(req);
    const result = await verifySignIn(req, req.body?.response);
    if (!result.ok) {
      logger.warn(`Passkey sign-in failed from ${id}: ${result.reason}`);
      const { tripped } = signInLockout.fail(id, Date.now());
      if (tripped) logger.warn(`Sign-in locked for 15 minutes after repeated failures: ${id}`);
      return reply.status(401).send({ error: result.reason });
    }
    signInLockout.clear(id);
    signInWindow.clear(id);
    const { token } = createSession(result.passkey.id);
    setSessionCookie(req, reply, token);
    return { ok: true };
  });

  fastify.post('/api/auth/logout', async (req, reply) => {
    if (req.session) deleteSession(req.session.tokenHash);
    clearSessionCookie(req, reply);
    return reply.status(204).send();
  });

  fastify.post('/api/passkeys/options', async (req) => createRegistrationOptions(req));

  // Registering verifies the user on the authenticator, so it signs this browser in as well
  fastify.post('/api/passkeys', async (req, reply) => {
    const result = await addPasskeyFromResponse(req, req.body ?? {});
    if (!result.ok) return reply.status(result.status).send({ error: result.error });
    const { token } = createSession(result.passkey.id);
    setSessionCookie(req, reply, token);
    return reply.status(201).send({ passkey: result.passkey });
  });

  fastify.delete('/api/passkeys/:id', async (req, reply) => {
    const own = req.session?.passkeyId === req.params.id;
    const result = removePasskey(req, req.params.id);
    if (!result.ok) return reply.status(result.status).send({ error: result.error });
    if (own) clearSessionCookie(req, reply);
    return reply.status(204).send();
  });

  // Switching on needs a session made with a passkey of this host: proof that one works here,
  // so the switch cannot lock the owner out
  fastify.put('/api/settings/login', async (req, reply) => {
    const { enabled } = req.body ?? {};
    if (typeof enabled !== 'boolean') return reply.status(400).send({ error: '"enabled" must be true or false.' });
    if (enabled) {
      const passkey = req.session && getPasskey(req.session.passkeyId);
      if (!passkey || passkey.rpId !== relyingParty(req).rpID) {
        return reply.status(409).send({ error: 'Sign in with a passkey for this address first.' });
      }
    }
    setLoginEnabled(enabled);
    if (enabled) closeSocketsWithoutSession();
    return { enabled };
  });
}
