/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

// Passkey sign-in (WebAuthn), modelled on pm2-hawkeye.
//
// The relying party is the host the wiki is opened on (`req.hostname`, which follows
// X-Forwarded-Host when TRUST_PROXY is on). Taking it from the request is safe: the browser binds
// every passkey to the site that created it, so a page on another host never gets a signature
// from it, whatever Host header reaches this server. A passkey keeps its host (`rp_id`) and only
// signs in there.
//
// Every passkey is discoverable and verifies the user (PIN, fingerprint, face), so sign-in needs
// no username. Challenges are kept in memory, single use, for five minutes.

import crypto from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { getDb } from './db.js';
import { isLoginEnabled } from './settings.js';
import { clientIdentity } from './rateLimit.js';
import { deleteSessionsOfPasskey } from './sessions.js';

const CEREMONY_TTL_MS = 5 * 60_000;
const MAX_PENDING = 10_000;
// Keeps one client from pushing everybody else's challenges out
const MAX_PENDING_PER_CLIENT = 5;
const MAX_NAME_LENGTH = 64;
const RP_NAME = 'NanoWiki';
// One owner per wiki: a fixed user handle, no personal data in it
const USER_ID = new Uint8Array(crypto.createHash('sha256').update('nanowiki', 'utf8').digest());

// challenge -> { kind, rpID, identity, expiresAt }. Same TTL for all, so insertion order is expiry order.
const pending = new Map();

/** Host passkeys are bound to, and the origins a ceremony may come from (plain HTTP only on localhost). */
export function relyingParty(req) {
  const rpID = req.hostname;
  const origins = [`https://${req.host}`];
  if (rpID === 'localhost' || rpID.endsWith('.localhost')) origins.push(`http://${req.host}`);
  return { rpID, origins };
}

function rememberChallenge(challenge, kind, req, rpID) {
  const now = Date.now();
  const identity = clientIdentity(req);
  for (const [key, entry] of pending) {
    if (entry.expiresAt > now) break;
    pending.delete(key);
  }
  const own = [...pending].filter(([, entry]) => entry.identity === identity);
  for (const [key] of own.slice(0, own.length - MAX_PENDING_PER_CLIENT + 1)) pending.delete(key);
  while (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value);
  pending.set(challenge, { kind, rpID, identity, expiresAt: now + CEREMONY_TTL_MS });
}

function takeChallenge(challenge, kind, rpID) {
  const entry = pending.get(challenge);
  pending.delete(challenge);
  return Boolean(entry && entry.kind === kind && entry.rpID === rpID && entry.expiresAt > Date.now());
}

function toPasskey(row) {
  if (!row) return null;
  return {
    id: row.id,
    publicKey: new Uint8Array(row.public_key),
    counter: row.counter,
    transports: JSON.parse(row.transports),
    rpId: row.rp_id,
    name: row.name,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  };
}

export function getPasskey(id) {
  return toPasskey(getDb().prepare('SELECT * FROM passkeys WHERE id = ?').get(id));
}

function listPasskeys() {
  return getDb().prepare('SELECT * FROM passkeys ORDER BY created_at, rowid').all().map(toPasskey);
}

/** A passkey as Settings shows it, without the key. */
function publicPasskey({ id, name, rpId, createdAt, lastUsedAt }) {
  return { id, name, rpId, createdAt, lastUsedAt };
}

export function listPublicPasskeys() {
  return listPasskeys().map(publicPasskey);
}

function checkName(name) {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim();
  // eslint-disable-next-line no-control-regex -- control characters are what is refused here
  if (!trimmed || trimmed.length > MAX_NAME_LENGTH || /[\u0000-\u001f\u007f-\u009f]/.test(trimmed)) return null;
  return trimmed;
}

export async function createRegistrationOptions(req) {
  const { rpID } = relyingParty(req);
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID,
    userID: USER_ID,
    userName: RP_NAME,
    userDisplayName: RP_NAME,
    attestationType: 'none',
    timeout: CEREMONY_TTL_MS,
    // So one authenticator is not added twice for this host
    excludeCredentials: listPasskeys()
      .filter((passkey) => passkey.rpId === rpID)
      .map((passkey) => ({ id: passkey.id, transports: passkey.transports })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  rememberChallenge(options.challenge, 'register', req, rpID);
  return options;
}

export async function addPasskeyFromResponse(req, { name, response }) {
  const checkedName = checkName(name);
  if (!checkedName) {
    return { ok: false, status: 400, error: `Give the passkey a name of 1 to ${MAX_NAME_LENGTH} characters.` };
  }
  const { rpID, origins } = relyingParty(req);
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: (challenge) => takeChallenge(challenge, 'register', rpID),
      expectedOrigin: origins,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
  } catch (error) {
    return { ok: false, status: 400, error: `The passkey could not be verified: ${error.message}` };
  }
  if (!verification.verified) return { ok: false, status: 400, error: 'The passkey could not be verified.' };

  const { credential } = verification.registrationInfo;
  if (getPasskey(credential.id)) return { ok: false, status: 409, error: 'This passkey is already added.' };
  getDb()
    .prepare(
      `INSERT INTO passkeys (id, public_key, counter, transports, rp_id, name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      credential.id,
      Buffer.from(credential.publicKey),
      credential.counter,
      JSON.stringify(credential.transports ?? []),
      rpID,
      checkedName,
      Date.now(),
    );
  return { ok: true, passkey: publicPasskey(getPasskey(credential.id)) };
}

/** No passkeys listed, so the browser offers every passkey it holds for this host. */
export async function createSignInOptions(req) {
  const { rpID } = relyingParty(req);
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: 'required',
    timeout: CEREMONY_TTL_MS,
  });
  rememberChallenge(options.challenge, 'signin', req, rpID);
  return options;
}

export async function verifySignIn(req, response) {
  const id = response && typeof response === 'object' ? response.id : undefined;
  if (typeof id !== 'string' || !/^[\w-]{1,1024}$/.test(id))
    return { ok: false, reason: 'Malformed passkey response.' };

  const { rpID, origins } = relyingParty(req);
  const passkey = getPasskey(id);
  if (!passkey) return { ok: false, reason: 'This passkey is not known here. It may have been removed.' };
  if (passkey.rpId !== rpID) {
    return {
      ok: false,
      reason: `This passkey belongs to ${passkey.rpId}. Open NanoWiki there, or add a passkey for this address.`,
    };
  }

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: (challenge) => takeChallenge(challenge, 'signin', rpID),
      expectedOrigin: origins,
      expectedRPID: rpID,
      credential: {
        id: passkey.id,
        publicKey: passkey.publicKey,
        counter: passkey.counter,
        transports: passkey.transports,
      },
      requireUserVerification: true,
    });
  } catch (error) {
    return { ok: false, reason: `The passkey could not be verified: ${error.message}` };
  }
  if (!verification.verified) return { ok: false, reason: 'The passkey could not be verified.' };

  getDb()
    .prepare('UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?')
    .run(verification.authenticationInfo.newCounter, Date.now(), passkey.id);
  return { ok: true, passkey };
}

/**
 * While Login is on, the last passkey of the current host stays: a passkey of another host
 * cannot sign in here, so removing it would lock the owner out of this address.
 */
export function removePasskey(req, id) {
  const passkey = getPasskey(id);
  if (!passkey) return { ok: false, status: 404, error: 'No such passkey.' };
  if (isLoginEnabled()) {
    const { rpID } = relyingParty(req);
    const forHost = listPasskeys().filter((other) => other.rpId === rpID).length;
    if (passkey.rpId === rpID && forHost === 1) {
      return {
        ok: false,
        status: 409,
        error: 'This is the last passkey for this address. Add another one or turn Login off first.',
      };
    }
  }
  getDb().prepare('DELETE FROM passkeys WHERE id = ?').run(id);
  deleteSessionsOfPasskey(id);
  return { ok: true };
}
