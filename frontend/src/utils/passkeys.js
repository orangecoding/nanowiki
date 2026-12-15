/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

// Browser side of passkeys, shared by the login screen and the Settings page. The WebAuthn
// calls come from @simplewebauthn/browser; this adds the checks and wording both need.

import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { addPasskey, getPasskeyOptions, getSignInOptions, signIn } from '../api.js';

const isIpAddress = (hostname) => /^[\d.]+$/.test(hostname) || hostname.includes(':') || hostname.startsWith('[');

/**
 * Browsers offer passkeys only in a secure context (HTTPS, or HTTP on localhost) and never for an
 * IP address, not even 127.0.0.1.
 */
export function passkeysSupported({ secure = window.isSecureContext, hostname = window.location.hostname } = {}) {
  return secure === true && !isIpAddress(hostname) && browserSupportsWebAuthn();
}

export function describePasskeyError(error) {
  const name = error?.cause?.name ?? error?.name;
  const code = error?.code;
  if (name === 'NotAllowedError' || name === 'AbortError' || code === 'ERROR_CEREMONY_ABORTED') {
    return 'The passkey prompt was closed or timed out.';
  }
  if (code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' || name === 'InvalidStateError') {
    return 'This device already holds a passkey for this address.';
  }
  if (code === 'ERROR_INVALID_DOMAIN' || code === 'ERROR_INVALID_RP_ID' || name === 'SecurityError') {
    return 'This address cannot use passkeys. Open NanoWiki by its domain name over HTTPS.';
  }
  return error?.message || 'The passkey prompt failed.';
}

/**
 * Browsers only offer passkeys made for the page's own address, so a passkey from another address
 * never reaches the server: the prompt just ends. Say so, naming this address.
 */
export function describeSignInError(error, hostname = window.location.hostname) {
  const text = describePasskeyError(error);
  if (text !== 'The passkey prompt was closed or timed out.') return text;
  return `The passkey prompt was closed, or no passkey for ${hostname} was found. A passkey only works on the address it was created on.`;
}

export function suggestPasskeyName(userAgent = navigator.userAgent) {
  const devices = [
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Macintosh|Mac OS X/, 'Mac'],
    [/Windows/, 'Windows'],
    [/CrOS/, 'Chromebook'],
    [/Linux/, 'Linux'],
  ];
  return devices.find(([pattern]) => pattern.test(userAgent))?.[1] ?? 'Passkey';
}

export async function signInWithPasskey() {
  const optionsJSON = await getSignInOptions();
  await signIn(await startAuthentication({ optionsJSON }));
}

/** Also signs this browser in: the server sets a session for the new passkey. */
export async function createPasskey(name) {
  const optionsJSON = await getPasskeyOptions();
  return addPasskey(name, await startRegistration({ optionsJSON }));
}
