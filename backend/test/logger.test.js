/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { logger, fastifyLogStream } from '../src/logger.js';

const LINE = /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\] (DEBUG|INFO|WARN|ERROR): /;

function capture() {
  const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  return { out: () => out.mock.calls.map((c) => c[0]), err: () => err.mock.calls.map((c) => c[0]) };
}

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.LOG_LEVEL;
});

describe('logger', () => {
  it('writes info to stdout and warnings and errors to stderr, tagged with their level', () => {
    const { out, err } = capture();
    logger.info('started');
    logger.warn('careful');
    logger.error(new Error('broken'));
    expect(out()).toHaveLength(1);
    expect(out()[0]).toMatch(LINE);
    expect(out()[0]).toMatch(/INFO: started\n$/);
    expect(err()[0]).toMatch(/WARN: careful\n$/);
    expect(err()[1]).toMatch(/ERROR: Error: broken\n {4}at /);
  });

  it('writes no color codes when the output is not a terminal', () => {
    const { out } = capture();
    logger.info('plain');
    expect(out()[0]).not.toMatch(/\x1b\[/); // eslint-disable-line no-control-regex
  });

  it('drops entries below LOG_LEVEL', () => {
    const { out } = capture();
    process.env.LOG_LEVEL = 'warn';
    logger.info('hidden');
    process.env.LOG_LEVEL = 'debug';
    logger.debug('shown');
    expect(out()).toHaveLength(1);
    expect(out()[0]).toMatch(/DEBUG: shown\n$/);
  });

  it('formats fastify entries the same way', () => {
    const { out, err } = capture();
    fastifyLogStream.write(JSON.stringify({ level: 30, msg: 'Server listening at http://127.0.0.1:3001' }) + '\n');
    fastifyLogStream.write(
      JSON.stringify({
        level: 50,
        msg: 'EISDIR',
        req: { method: 'GET', url: '/api/content/sub' },
        err: { stack: 'Error: EISDIR\n    at read' },
      }) + '\n',
    );
    expect(out()[0]).toMatch(/INFO: Server listening at http:\/\/127\.0\.0\.1:3001\n$/);
    expect(err()[0]).toMatch(LINE);
    expect(err()[0]).toMatch(/ERROR: GET \/api\/content\/sub: EISDIR\nError: EISDIR\n {4}at read\n$/);
  });
});
