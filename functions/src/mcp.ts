/**
 * The MCP server: Nomadu inside ChatGPT, Claude and other MCP clients.
 *
 * One function answers everything below MCP_ORIGIN that belongs to it (the
 * rewrites in firebase.json): `/mcp`, the sign-in under `/oauth` (oauth.ts)
 * and the metadata under `/.well-known` through which a client finds it.
 *
 * Stateless: every request stands alone and is answered with JSON, so any
 * instance can take it. The tools (mcpTools.ts) are the agent API's routes.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Response } from 'express';
import * as logger from 'firebase-functions/logger';
import { HttpsError, onRequest, type Request } from 'firebase-functions/v2/https';

import { requirePro, revenueCatKey } from './access';
import { callApi, consumeTokenBudget } from './agent';
import { ApiError } from './api';
import { TOOLS, describeTool, errorResult, toApiCall, toToolResult, type Tool } from './mcpTools';
import {
  approve, authorizationServerMetadata, authorize, challenge, connectionOf, origin, protectedResourceMetadata, revoke, token,
  type Connection,
} from './oauth';

const REGION = 'us-central1';

const INSTRUCTIONS = [
  'Nomadu keeps where the user has been (stays), and the trips they are planning (trip plans).',
  'A plan never counts as presence: visa and tax days come from stays only.',
  'Dates are calendar days as YYYY-MM-DD, first and last day both counted.',
  'Look up ids with the list tools; never guess them. Changes appear in the user\'s app after its next sync.',
].join(' ');

type Args = Record<string, unknown>;

async function answerMcp(req: Request, res: Response, connection: Connection): Promise<void> {
  // No stream to open and no session to end.
  if (req.method !== 'POST') {
    res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
    return;
  }
  const server = new Server({ name: 'nomadu', title: 'Nomadu', version: '1.0.0' }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS.map(describeTool) }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const tool = TOOLS.find((t) => t.name === params.name);
    return tool ? runForUser(connection, tool, params.arguments ?? {}) : errorResult(`Unknown tool "${params.name}".`);
  });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { void transport.close(); void server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}

/** One tool call for a signed-in user. */
async function runForUser(connection: Connection, tool: Tool, args: Args): Promise<CallToolResult> {
  if (!connection.scopes.includes(tool.scope)) {
    const description = 'The user has not allowed this when connecting Nomadu';
    // ChatGPT reads this and offers to connect again with more allowed.
    return errorResult(`${description}. They can connect it again and allow it.`, {
      'mcp/www_authenticate': [challenge({ code: 'insufficient_scope', description, scope: [...connection.scopes, tool.scope].join(' ') })],
    });
  }
  const call = toApiCall(tool, args);
  if (typeof call === 'string') return errorResult(call);
  try {
    await consumeTokenBudget(connection.id);
    // Checked on use: a connection outlives the subscription it was made under.
    await requirePro(connection.caller.uid, 'mcp');
  } catch (err) {
    if (err instanceof ApiError) return errorResult(err.message);
    if (err instanceof HttpsError) return errorResult('This Nomadu account does not currently include access for connected agents.');
    throw err;
  }
  return toToolResult(await callApi(connection.caller, call.method, call.path, call));
}

/** Browsers send an Origin; only our own pages and the clients' have business here. */
function foreignOrigin(req: Request): boolean {
  const from = req.get('origin');
  return from !== undefined && ![origin(), 'https://chatgpt.com', 'https://claude.ai'].includes(from);
}

async function route(req: Request, res: Response): Promise<void> {
  const path = req.path.replace(/\/+$/, '');
  const get = req.method === 'GET' || req.method === 'HEAD';

  if (path === '/mcp') {
    if (foreignOrigin(req)) {
      res.status(403).json({ error: 'forbidden' });
      return;
    }
    const connection = await connectionOf(req);
    if (!connection) {
      const sent = req.get('authorization') !== undefined;
      res.status(401)
        .set('WWW-Authenticate', challenge(sent ? { code: 'invalid_token', description: 'The access token is invalid or expired' } : undefined))
        .json({ error: sent ? 'invalid_token' : 'unauthorized' });
      return;
    }
    await answerMcp(req, res, connection);
    return;
  }

  // The second form is where RFC 9728 puts it for a resource with a path.
  if (get && (path === '/.well-known/oauth-protected-resource' || path === '/.well-known/oauth-protected-resource/mcp')) {
    res.status(200).json(protectedResourceMetadata());
    return;
  }
  if (get && path === '/.well-known/oauth-authorization-server') {
    res.status(200).json(authorizationServerMetadata());
    return;
  }
  // Proves to OpenAI that the domain is ours; the value comes from their dashboard.
  if (get && path === '/.well-known/openai-apps-challenge' && process.env.OPENAI_APPS_CHALLENGE) {
    res.status(200).type('text/plain').send(process.env.OPENAI_APPS_CHALLENGE);
    return;
  }

  if (get && path === '/oauth/authorize') return authorize(req, res);
  if (req.method === 'POST' && path === '/oauth/approve') return approve(req, res);
  if (req.method === 'POST' && path === '/oauth/token') return token(req, res);
  if (req.method === 'POST' && path === '/oauth/revoke') return revoke(req, res);
  res.status(404).json({ error: 'not_found' });
}

/** One request, answered. Exported for the tests. */
export async function serveMcp(req: Request, res: Response): Promise<void> {
  res.set('Cache-Control', 'no-store');
  try {
    await route(req, res);
  } catch (err) {
    logger.error('mcp failed', { path: req.path, err: String(err) });
    if (!res.headersSent) res.status(500).json({ error: 'server_error' });
  }
}

export const mcp = onRequest({ region: REGION, memory: '512MiB', timeoutSeconds: 60, maxInstances: 10, secrets: [revenueCatKey] }, serveMcp);
