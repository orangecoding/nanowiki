/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { logger } from './logger.js';

// Mutable so tests can override config.dataDir directly
export const config = {
  dataDir: '',
  port: 3001,
  trustProxy: false,
};

// TRUST_PROXY for Fastify's trustProxy: true, a hop count, or a comma list of addresses, CIDRs
// or presets (loopback, uniquelocal). Behind a reverse proxy it lets rate limits see the real
// client instead of the proxy.
export function parseTrustProxy(raw) {
  const value = raw?.trim().toLowerCase();
  if (!value || value === 'false' || value === '0') return false;
  if (value === 'true') return true;
  if (/^\d+$/.test(value)) {
    // Fastify reads a bare number as "trust nothing", so trust the given number of closest hops
    const hops = parseInt(value, 10);
    return (address, hop) => hop < hops;
  }
  return raw.trim();
}

export function initConfig() {
  const raw = process.env.NANOWIKI_DATA_DIR;
  if (!raw) {
    logger.error('NANOWIKI_DATA_DIR is not set in .env');
    process.exit(1);
  }
  const resolved = resolve(raw);
  if (!existsSync(resolved)) {
    logger.error(`DATA_DIR does not exist: ${resolved}`);
    process.exit(1);
  }
  config.dataDir = resolved;
  config.port = parseInt(process.env.PORT ?? '3001', 10);
  config.trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
}

export function getLlmProvider() {
  if (process.env.OPENAI_API_KEY) {
    return {
      provider: 'openai',
      apiKey: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
      baseUrl: null,
    };
  }
  if (process.env.ANTHROPIC_API_KEY) {
    return {
      provider: 'anthropic',
      apiKey: process.env.ANTHROPIC_API_KEY,
      model: process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-4-6',
      baseUrl: null,
    };
  }
  if (process.env.OLLAMA_BASE_URL) {
    return {
      provider: 'ollama',
      apiKey: null,
      model: process.env.OLLAMA_MODEL ?? 'llama3',
      baseUrl: process.env.OLLAMA_BASE_URL,
    };
  }
  return null;
}
