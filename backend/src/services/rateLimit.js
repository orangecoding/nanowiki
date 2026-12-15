/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

// In-memory limits for what anyone on the internet can call without a session: the passkey
// sign-in and the MCP endpoint without a valid token. A restart clears them. Every map is
// bounded, so a flood of addresses cannot grow memory without end.

const MAX_IDENTITIES = 10_000;
const MINUTE = 60_000;

function setBounded(map, key, value) {
  map.delete(key); // re-insert so the map stays ordered oldest first
  if (map.size >= MAX_IDENTITIES) map.delete(map.keys().next().value);
  map.set(key, value);
}

function expandIpv6(ip) {
  const [head, tail] = ip.split('%')[0].split('::');
  const headParts = head ? head.split(':') : [];
  const tailParts = tail ? tail.split(':') : [];
  const fill = tail === undefined ? [] : Array(8 - headParts.length - tailParts.length).fill('0');
  return [...headParts, ...fill, ...tailParts].map((group) => parseInt(group, 16).toString(16));
}

/**
 * Who a request counts against: its address, or for IPv6 the /64 prefix, since one host usually
 * owns a whole /64 and could rotate through it. Behind a proxy `req.ip` is the proxy unless
 * TRUST_PROXY is set.
 */
export function clientIdentity(req) {
  const ip = req.ip ?? 'unknown';
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  if (!ip.includes(':')) return ip;
  return `${expandIpv6(ip).slice(0, 4).join(':')}::/64`;
}

/** At most `max` hits per identity in a fixed window of `windowMs`. */
export function createWindow({ max, windowMs }) {
  const entries = new Map();
  return {
    hit(id, now) {
      let entry = entries.get(id);
      if (!entry || entry.endsAt <= now) {
        entry = { count: 0, endsAt: now + windowMs, refused: false };
        setBounded(entries, id, entry);
      }
      if (entry.count >= max) {
        const tripped = !entry.refused;
        entry.refused = true;
        return { allowed: false, retryAfterMs: entry.endsAt - now, tripped };
      }
      entry.count += 1;
      return { allowed: true, retryAfterMs: 0, tripped: false };
    },
    clear(id) {
      entries.delete(id);
    },
  };
}

/** `maxFailures` within `windowMs` lock an identity out for `lockMs`. */
export function createLockout({ maxFailures, windowMs, lockMs }) {
  const entries = new Map();
  return {
    retryAfterMs(id, now) {
      const entry = entries.get(id);
      return entry ? Math.max(0, entry.lockedUntil - now) : 0;
    },
    fail(id, now) {
      let entry = entries.get(id);
      if (!entry || entry.startedAt + windowMs <= now) {
        entry = { failures: 0, startedAt: now, lockedUntil: entry?.lockedUntil ?? 0 };
      }
      entry.failures += 1;
      setBounded(entries, id, entry);
      if (entry.failures < maxFailures) return { lockedMs: 0, tripped: false };
      const tripped = entry.lockedUntil <= now;
      entry.lockedUntil = now + lockMs;
      return { lockedMs: lockMs, tripped };
    },
    clear(id) {
      entries.delete(id);
    },
  };
}

export let signInWindow;
export let signInLockout;
export let mcpRefusalWindow;

/** Fresh limiters; also what tests call between cases. */
export function resetRateLimits() {
  signInWindow = createWindow({ max: 20, windowMs: 15 * MINUTE });
  signInLockout = createLockout({ maxFailures: 5, windowMs: 15 * MINUTE, lockMs: 15 * MINUTE });
  mcpRefusalWindow = createWindow({ max: 20, windowMs: 15 * MINUTE });
}

resetRateLimits();

export function sendTooManyRequests(reply, retryAfterMs) {
  reply.header('retry-after', String(Math.max(1, Math.ceil(retryAfterMs / 1000))));
  return reply.status(429).send({ error: 'Too many requests. Try again later.' });
}
