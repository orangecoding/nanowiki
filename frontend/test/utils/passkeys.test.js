/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: vi.fn(() => true),
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));

const { browserSupportsWebAuthn } = await import('@simplewebauthn/browser');
const { passkeysSupported, suggestPasskeyName, describePasskeyError, describeSignInError } =
  await import('../../src/utils/passkeys.js');

describe('passkeysSupported', () => {
  it.each([
    ['192.168.1.5', false],
    ['127.0.0.1', false],
    ['[::1]', false],
    ['::1', false],
    ['localhost', true],
    ['wiki.example.com', true],
  ])('%s -> %s', (hostname, expected) => {
    expect(passkeysSupported({ secure: true, hostname })).toBe(expected);
  });

  it('is false outside a secure context', () => {
    expect(passkeysSupported({ secure: false, hostname: 'wiki.example.com' })).toBe(false);
  });

  it('is false without WebAuthn', () => {
    browserSupportsWebAuthn.mockReturnValueOnce(false);
    expect(passkeysSupported({ secure: true, hostname: 'localhost' })).toBe(false);
  });
});

describe('helpers', () => {
  it('suggests a name from the device', () => {
    expect(suggestPasskeyName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('Mac');
    expect(suggestPasskeyName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('iPhone');
    expect(suggestPasskeyName('curl/8')).toBe('Passkey');
  });

  it('describes a cancelled prompt in plain words', () => {
    expect(describePasskeyError({ name: 'NotAllowedError' })).toMatch(/closed or timed out/);
    expect(describePasskeyError(new Error('Login required'))).toBe('Login required');
  });

  it('names the address when a sign-in prompt ends without a passkey', () => {
    const text = describeSignInError({ name: 'NotAllowedError' }, 'wiki.example.com');
    expect(text).toMatch(/wiki\.example\.com/);
    expect(text).toMatch(/only works on the address it was created on/);
    expect(describeSignInError(new Error('Login required'), 'wiki.example.com')).toBe('Login required');
  });
});
