/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, extname, resolve } from 'node:path';
import Fastify, { LogController } from 'fastify';

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
import multipart from '@fastify/multipart';
import staticFiles from '@fastify/static';
import websocket from '@fastify/websocket';
import filesRoutes from './routes/files.js';
import contentRoutes from './routes/content.js';
import imagesRoutes from './routes/images.js';
import searchRoutes from './routes/search.js';
import llmRoutes from './routes/llm.js';
import authRoutes from './routes/auth.js';
import mcpRoutes from './routes/mcp.js';
import settingsRoutes from './routes/settings.js';
import { authGuard, trackSocket } from './services/sessions.js';
import { addClient, startWatcher } from './services/watcher.js';
import { IMAGE_EXTENSIONS } from './services/imageFiles.js';
import { config } from './config.js';
import { fastifyLogStream, logLevel } from './logger.js';

const frontendDist = resolve(dirname(fileURLToPath(import.meta.url)), '../../frontend/dist');

// Dotfiles in the data dir are private (search index, .git, ...), images are not:
// older versions saved uploads under their name as-is, so `.shot.png` may be linked from a note
function isServableDataFile(pathName) {
  const hidden = pathName.split('/').some((segment) => segment.startsWith('.'));
  return !hidden || IMAGE_EXTENSIONS.has(extname(pathName).toLowerCase());
}

// Files a browser would run scripts from when opened directly
const ACTIVE_TYPES = new Set(['.svg', '.html', '.htm', '.xhtml', '.xml']);

function setDataFileHeaders(reply, filePath) {
  reply.header('x-content-type-options', 'nosniff');
  if (ACTIVE_TYPES.has(extname(filePath).toLowerCase())) {
    reply.header(
      'content-security-policy',
      "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
    );
  }
}

export async function build(opts = {}) {
  const fastify = Fastify({ logger: false, trustProxy: config.trustProxy, ...opts });

  await fastify.register(multipart);
  await fastify.register(websocket);

  // After the websocket plugin, whose onRequest hook marks upgrade requests so a refused upgrade
  // gets its socket closed, and before every route plugin, so /files/ and /ws are guarded too
  fastify.decorateRequest('session', null);
  fastify.addHook('onRequest', authGuard);

  if (config.dataDir) {
    await fastify.register(staticFiles, {
      root: config.dataDir,
      prefix: '/files/',
      decorateReply: false,
      dotfiles: 'allow',
      allowedPath: isServableDataFile,
      setHeaders: setDataFileHeaders,
    });
  }

  // Serve built frontend in production (when dist/ exists)
  if (existsSync(frontendDist)) {
    // This registration owns reply.sendFile, the SPA fallback below needs it
    await fastify.register(staticFiles, {
      root: frontendDist,
      prefix: '/',
      wildcard: false,
    });
    // SPA catch-all: serve index.html for unmatched page navigations. Missing
    // assets (scripts, styles) stay 404 instead of getting HTML back.
    fastify.setNotFoundHandler(async (req, reply) => {
      const wantsPage = req.headers.accept?.includes('text/html');
      if (
        req.method === 'GET' &&
        wantsPage &&
        !req.url.startsWith('/api') &&
        !req.url.startsWith('/files') &&
        req.url !== '/ws'
      ) {
        return reply.type('text/html').sendFile('index.html', frontendDist);
      }
      reply.status(404).send({ error: 'Not found' });
    });
  }

  fastify.get('/api/version', () => ({ version }));

  await fastify.register(filesRoutes);
  await fastify.register(contentRoutes);
  await fastify.register(imagesRoutes);
  await fastify.register(searchRoutes);
  await fastify.register(llmRoutes);
  await fastify.register(authRoutes);
  await fastify.register(mcpRoutes);
  await fastify.register(settingsRoutes);

  fastify.get('/ws', { websocket: true }, (socket, req) => {
    addClient(socket);
    trackSocket(req.session?.tokenHash ?? null, socket);
  });

  return fastify;
}

// Per-request lines (incoming, completed, 4xx, unknown routes) are noise for a wiki; server errors are not
class ErrorsOnlyRequestLog extends LogController {
  incomingRequest() {}

  requestCompleted(error, request, reply, metadata) {
    if (error) super.requestCompleted(error, request, reply, metadata);
  }

  defaultErrorLog(error, request, reply, metadata) {
    if (reply.statusCode >= 500) super.defaultErrorLog(error, request, reply, metadata);
  }

  routeNotFound() {}
}

// Compare real paths: the URL pathname is percent-encoded (spaces, umlauts) and argv[1] may be a symlink
function isEntryScript(scriptPath) {
  if (!scriptPath) return false;
  try {
    return realpathSync(scriptPath) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

const isMain = isEntryScript(process.argv[1]) || process.argv[1]?.includes('ProcessContainerFork');

if (isMain) {
  const { default: dotenv } = await import('dotenv');
  // Resolve .env from project root regardless of cwd
  dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

  const { initConfig } = await import('./config.js');
  initConfig();

  const { initSearch } = await import('./services/search.js');
  const { closeDb } = await import('./services/db.js');
  const { stopWatcher } = await import('./services/watcher.js');

  const app = await build({
    logController: new ErrorsOnlyRequestLog(),
    logger: { level: logLevel(), stream: fastifyLogStream },
  });

  initSearch();
  startWatcher();
  await app.listen({ port: config.port, host: '0.0.0.0' });

  async function shutdown() {
    await app.close();
    await stopWatcher();
    closeDb();
    process.exit(0);
  }

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
