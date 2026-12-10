/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

// One line per entry, `[2026-12-10 10:38:21] INFO: message`, the same format Fredy uses.
// Colors only on a terminal: PM2 and Docker write the raw text to their logs, and log viewers
// such as pm2-hawkeye read the level from it. Warnings and errors go to stderr.

const COLORS = {
  debug: '\x1b[36m',
  info: '\x1b[32m',
  warn: '\x1b[33m',
  error: '\x1b[31m',
  reset: '\x1b[0m',
};

const RANK = { debug: 10, info: 20, warn: 30, error: 40 };

// LOG_LEVEL=debug|info|warn|error, anything else means info. Read on use, .env is loaded after imports.
export function logLevel() {
  const level = process.env.LOG_LEVEL?.toLowerCase();
  return RANK[level] ? level : 'info';
}

function timestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function stringify(args) {
  return args
    .map((a) => {
      if (a instanceof Error) return a.stack || a.message;
      if (a !== null && typeof a === 'object') {
        try {
          return JSON.stringify(a);
        } catch {
          return String(a);
        }
      }
      return String(a);
    })
    .join(' ');
}

function write(level, message) {
  if (RANK[level] < RANK[logLevel()]) return;
  const stream = level === 'warn' || level === 'error' ? process.stderr : process.stdout;
  const label = level.toUpperCase();
  const tag = stream.isTTY ? `${COLORS[level]}${label}${COLORS.reset}` : label;
  stream.write(`[${timestamp()}] ${tag}: ${message}\n`);
}

export const logger = {
  debug: (...args) => write('debug', stringify(args)),
  info: (...args) => write('info', stringify(args)),
  warn: (...args) => write('warn', stringify(args)),
  error: (...args) => write('error', stringify(args)),
};

// Fastify logs through pino, which hands every entry over as one JSON line
const PINO_LEVELS = { 10: 'debug', 20: 'debug', 30: 'info', 40: 'warn', 50: 'error', 60: 'error' };

export const fastifyLogStream = {
  write(line) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      write('info', line.trimEnd());
      return;
    }
    const level = PINO_LEVELS[entry.level] ?? 'info';
    const where = entry.req ? `${entry.req.method} ${entry.req.url}: ` : '';
    const stack = level === 'error' && entry.err?.stack ? `\n${entry.err.stack}` : '';
    write(level, `${where}${entry.msg ?? ''}${stack}`);
  },
};
