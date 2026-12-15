/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

// MCP server endpoint: Streamable HTTP without sessions and without a server-to-client stream.
// `POST /mcp` takes one JSON-RPC message and answers with plain JSON. Clients sign in with
// `Authorization: Bearer <token>`, the token from Settings. While MCP is off the endpoint answers
// 404. Tool switches are read on every request, so a change applies to the next call.

import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { logger } from '../logger.js';
import { getMcpSettings } from '../services/settings.js';
import { TOOLS, ToolInputError, isToolEnabled } from '../services/mcpTools.js';
import { clientIdentity, mcpRefusalWindow, sendTooManyRequests } from '../services/rateLimit.js';

const { version } = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));

// Newest first; a client asking for another version gets the newest
const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];

const INSTRUCTIONS =
  'NanoWiki is a folder of Markdown pages. Paths are relative to the wiki root, for example projects/roadmap.md. ' +
  'Find pages with list_pages and search_pages, read one with read_page. ' +
  "Tools switched off in NanoWiki's settings do not appear here; ask the user to turn them on if you need one.";

const TOKEN_PROBLEMS = {
  missing: { log: 'without a token', message: 'MCP token missing. Send it as "Authorization: Bearer <token>".' },
  malformed: {
    log: 'with a malformed Authorization header',
    message: 'Malformed Authorization header. Expected "Bearer <token>".',
  },
  invalid: {
    log: 'with an invalid token',
    message: 'Invalid MCP token. It may have been rotated; copy the current one from Settings.',
  },
};

// Hashing first gives timingSafeEqual two buffers of the same length
function tokensMatch(given, expected) {
  const a = crypto.createHash('sha256').update(given, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function tokenProblem(header, expected) {
  if (!header) return 'missing';
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!match) return 'malformed';
  return tokensMatch(match[1], expected) ? null : 'invalid';
}

// MCP clients send no Origin; a browser does. A page of another origin is refused (CSRF). This does
// not stop DNS rebinding, where the page's host is the Host header; the token does.
function originAllowed(origin, req) {
  if (origin === undefined) return true;
  let url;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  // Browsers leave the default port out of both headers, so compare effective ports
  const defaultPort = url.protocol === 'https:' ? 443 : 80;
  return url.hostname === req.hostname && Number(url.port || defaultPort) === (req.port ?? defaultPort);
}

const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

function listEntry(tool) {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: {
      title: tool.title,
      readOnlyHint: tool.access === 'read',
      destructiveHint: tool.destructive,
      openWorldHint: false,
    },
  };
}

async function callTool(id, params, overrides, identity) {
  const tool = TOOLS.find((candidate) => candidate.name === params?.name);
  if (!tool || !isToolEnabled(tool, overrides)) {
    return rpcError(
      id,
      -32602,
      `Unknown or disabled tool: ${params?.name}. Tools switched off in NanoWiki's settings cannot be called.`,
    );
  }
  const args = params.arguments ?? {};
  if (typeof args !== 'object' || Array.isArray(args)) return rpcError(id, -32602, 'arguments must be an object.');

  const line = `[MCP] ${tool.name}${typeof args.path === 'string' ? ` ${args.path}` : ''} from ${identity}`;
  if (tool.access === 'write') logger.info(line);
  else logger.debug(line);

  try {
    return rpcResult(id, { content: [{ type: 'text', text: await tool.run(args) }] });
  } catch (err) {
    if (err instanceof ToolInputError) return rpcError(id, -32602, err.message);
    if (tool.access === 'write') logger.warn(`[MCP] ${tool.name} failed: ${err.message}`);
    return rpcResult(id, { isError: true, content: [{ type: 'text', text: err.message }] });
  }
}

async function dispatch(message, settings, identity) {
  const { id, method, params } = message;
  switch (method) {
    case 'initialize':
      return rpcResult(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(params?.protocolVersion)
          ? params.protocolVersion
          : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'nanowiki', version },
        instructions: INSTRUCTIONS,
      });
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, {
        tools: TOOLS.filter((tool) => isToolEnabled(tool, settings.toolOverrides)).map(listEntry),
      });
    case 'tools/call':
      return callTool(id, params, settings.toolOverrides, identity);
    default:
      return rpcError(id, -32601, `Method not found: ${method}`);
  }
}

export default async function mcpRoutes(fastify) {
  fastify.all('/mcp', async (req, reply) => {
    const settings = getMcpSettings();
    if (!settings.enabled || !settings.token) return reply.status(404).send({ error: 'Not found' });
    if (!originAllowed(req.headers.origin, req)) return reply.status(403).send({ error: 'Origin not allowed' });

    const identity = clientIdentity(req);
    const problem = tokenProblem(req.headers.authorization, settings.token);
    if (problem) {
      const hit = mcpRefusalWindow.hit(identity, Date.now());
      if (hit.tripped) logger.warn(`[MCP] Rate-limited ${identity} after too many requests without a valid token`);
      if (!hit.allowed) return sendTooManyRequests(reply, hit.retryAfterMs);
      logger.error(`[MCP] Refused ${req.method} /mcp ${TOKEN_PROBLEMS[problem].log} from ${identity}`);
      reply.header('www-authenticate', 'Bearer realm="nanowiki"');
      return reply.status(401).send({ error: TOKEN_PROBLEMS[problem].message });
    }

    if (req.method !== 'POST') {
      reply.header('allow', 'POST');
      return reply.status(405).send(rpcError(null, -32000, 'Method not allowed. Send JSON-RPC messages with POST.'));
    }

    const message = req.body;
    if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0') {
      return reply
        .status(400)
        .send(rpcError(null, -32600, 'Invalid request: send one JSON-RPC 2.0 message per request.'));
    }
    // Notifications and the client's answers to requests need no reply
    if (typeof message.method !== 'string' || !('id' in message)) return reply.status(202).send();
    return dispatch(message, settings, identity);
  });
}
