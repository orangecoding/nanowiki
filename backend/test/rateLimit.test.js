/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, afterEach } from 'vitest';
import { config, parseTrustProxy } from '../src/config.js';
import { build } from '../src/server.js';
import { clientIdentity, createLockout, createWindow } from '../src/services/rateLimit.js';

const MIN = 60_000;

describe('createWindow', () => {
  it('allows 20 hits and refuses the 21st with retryAfterMs > 0', () => {
    const w = createWindow({ max: 20, windowMs: 15 * MIN });
    for (let i = 0; i < 20; i++) expect(w.hit('a', 1000).allowed).toBe(true);
    const refused = w.hit('a', 2000);
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterMs).toBe(15 * MIN - 1000);
  });

  it('reports tripped once per window', () => {
    const w = createWindow({ max: 1, windowMs: MIN });
    w.hit('a', 0);
    expect(w.hit('a', 1).tripped).toBe(true);
    expect(w.hit('a', 2).tripped).toBe(false);
  });

  it('starts a new window after windowMs', () => {
    const w = createWindow({ max: 1, windowMs: MIN });
    w.hit('a', 0);
    expect(w.hit('a', 10).allowed).toBe(false);
    expect(w.hit('a', MIN).allowed).toBe(true);
  });

  it('keeps clients apart and forgets one on clear', () => {
    const w = createWindow({ max: 1, windowMs: MIN });
    w.hit('a', 0);
    expect(w.hit('b', 0).allowed).toBe(true);
    w.clear('a');
    expect(w.hit('a', 1).allowed).toBe(true);
  });

  it('drops the oldest identity beyond 10,000', () => {
    const w = createWindow({ max: 1, windowMs: MIN });
    w.hit('first', 0);
    for (let i = 0; i < 10_000; i++) w.hit(`id${i}`, 0);
    expect(w.hit('first', 1).allowed).toBe(true);
  });
});

describe('createLockout', () => {
  it('locks at the 5th failure for lockMs', () => {
    const l = createLockout({ maxFailures: 5, windowMs: 15 * MIN, lockMs: 15 * MIN });
    for (let i = 0; i < 4; i++) expect(l.fail('a', i).lockedMs).toBe(0);
    expect(l.retryAfterMs('a', 10)).toBe(0);
    const fifth = l.fail('a', 10);
    expect(fifth).toEqual({ lockedMs: 15 * MIN, tripped: true });
    expect(l.retryAfterMs('a', 20)).toBe(15 * MIN - 10);
    expect(l.retryAfterMs('a', 10 + 15 * MIN)).toBe(0);
  });

  it('forgets failures older than the window', () => {
    const l = createLockout({ maxFailures: 2, windowMs: MIN, lockMs: MIN });
    l.fail('a', 0);
    expect(l.fail('a', MIN + 1).lockedMs).toBe(0);
  });

  it('clear forgets failures and lock', () => {
    const l = createLockout({ maxFailures: 1, windowMs: MIN, lockMs: MIN });
    l.fail('a', 0);
    l.clear('a');
    expect(l.retryAfterMs('a', 1)).toBe(0);
  });
});

describe('clientIdentity', () => {
  it('uses the IPv4 address', () => {
    expect(clientIdentity({ ip: '203.0.113.7' })).toBe('203.0.113.7');
  });

  it('groups IPv6 by /64', () => {
    expect(clientIdentity({ ip: '2001:db8:1:2:aaaa::1' })).toBe('2001:db8:1:2::/64');
    expect(clientIdentity({ ip: '2001:db8:1:2:bbbb::9' })).toBe('2001:db8:1:2::/64');
    expect(clientIdentity({ ip: '2001:db8::1' })).toBe('2001:db8:0:0::/64');
    expect(clientIdentity({ ip: '::1' })).toBe('0:0:0:0::/64');
  });

  it('unwraps IPv4-mapped IPv6', () => {
    expect(clientIdentity({ ip: '::ffff:10.0.0.1' })).toBe('10.0.0.1');
  });
});

describe('parseTrustProxy', () => {
  it.each([
    [undefined, false],
    ['', false],
    ['false', false],
    ['0', false],
    ['true', true],
    ['10.0.0.0/8,127.0.0.1', '10.0.0.0/8,127.0.0.1'],
    ['loopback', 'loopback'],
  ])('%s -> %s', (raw, expected) => {
    expect(parseTrustProxy(raw)).toBe(expected);
  });

  it('reads a number as a hop count, not as true', () => {
    expect(typeof parseTrustProxy('1')).toBe('function');
  });
});

describe('TRUST_PROXY in build()', () => {
  let app;
  afterEach(async () => {
    config.trustProxy = false;
    await app?.close();
  });

  async function identityFor(trustProxy, forwardedFor = '203.0.113.7') {
    config.trustProxy = trustProxy;
    app = await build();
    app.get('/test/identity', (req) => ({ id: clientIdentity(req) }));
    const res = await app.inject({
      method: 'GET',
      url: '/test/identity',
      remoteAddress: '127.0.0.1',
      headers: { 'x-forwarded-for': forwardedFor },
    });
    return res.json().id;
  }

  // nginx appends the address it saw to whatever the client sent: the first entry is the client's choice
  const spoofedThenReal = '198.51.100.7, 203.0.113.50';

  it('finds the real client behind a proxy given by address', async () => {
    expect(await identityFor(parseTrustProxy('loopback'), spoofedThenReal)).toBe('203.0.113.50');
  });

  it('finds the real client behind one proxy given as a hop count', async () => {
    expect(await identityFor(parseTrustProxy('1'), spoofedThenReal)).toBe('203.0.113.50');
  });

  it('reads X-Forwarded-For when TRUST_PROXY is on', async () => {
    expect(await identityFor(true)).toBe('203.0.113.7');
  });

  it('ignores X-Forwarded-For when TRUST_PROXY is off', async () => {
    expect(await identityFor(false)).toBe('127.0.0.1');
  });
});
