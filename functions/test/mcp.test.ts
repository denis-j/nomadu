import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { Timestamp, __get, __reset, __seed, getFirestore } from './fakeFirestore';
import { serve } from '../src/agent';
import { serveMcp } from '../src/mcp';
import { TOOLS, toApiCall } from '../src/mcpTools';

process.env.ENTITLEMENT_MODE = 'off';

// ─── Harness: the function behind real HTTP, the client's metadata faked ─────

const CLIENT = 'https://chatgpt.com/oauth/client.json';
const REDIRECT = 'https://chatgpt.com/connector_platform_oauth_redirect';
const ISSUER = 'https://nomady-dcff6.web.app';
const RESOURCE = `${ISSUER}/mcp`;
const VERIFIER = 'v'.repeat(64);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

let base = '';
const servers: Server[] = [];
const realFetch = globalThis.fetch;

before(async () => {
  globalThis.fetch = (async (input: any, init: any) => {
    const url = String(input?.url ?? input);
    if (url.startsWith('http://127.0.0.1')) return realFetch(input, init);
    if (url === CLIENT) return Response.json({ client_id: CLIENT, redirect_uris: [REDIRECT] });
    throw new Error(`unexpected request to ${url}`);
  }) as typeof fetch;
  const start = async (handler: any) => {
    const app = express();
    app.use(express.json(), express.urlencoded({ extended: true }), handler);
    const server: Server = await new Promise((done) => { const s = app.listen(0, '127.0.0.1', () => done(s)); });
    servers.push(server);
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  base = await start(serveMcp);
});
after(() => {
  globalThis.fetch = realFetch;
  for (const s of servers) { s.closeAllConnections(); s.close(); }
});

beforeEach(() => {
  __reset();
  for (const uid of ['u1', 'u2']) __seed(`users/${uid}`, { citizenship: { country: 'Germany', countryCode: 'DE' }, hasFixedResidence: false });
  __seed('users/u1/journeys/j1', {
    title: 'Vietnam',
    legs: [{ sync_id: 's1', city: 'Hanoi', country: 'Vietnam', country_code: 'VN', start_date: '2027-03-01', end_date: '2027-03-04', transport: 'flight', notes: null, sort_order: 0 }],
    travellers: [{ sync_id: 't1', name: 'You', sort_order: 0 }],
    updated_at: Timestamp.now(),
    deleted: false,
  });
});

const REQUEST: Record<string, string> = {
  response_type: 'code', client_id: CLIENT, redirect_uri: REDIRECT, state: 'st&1', resource: RESOURCE,
  code_challenge: CHALLENGE, code_challenge_method: 'S256', scope: 'nomadu.read nomadu.plan nomadu.timeline',
};
const EVERYTHING = ['nomadu.plan', 'nomadu.timeline'];

const authorize = (over: Record<string, string> = {}, headers: Record<string, string> = {}) =>
  realFetch(`${base}/oauth/authorize?${new URLSearchParams({ ...REQUEST, ...over })}`, { redirect: 'manual', headers });

async function approve({ idToken = 'u1', scopes = EVERYTHING, request = REQUEST }: { idToken?: string; scopes?: string[]; request?: Record<string, string> } = {}) {
  const res = await realFetch(`${base}/oauth/approve`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ request, scopes, id_token: idToken }),
  });
  return { status: res.status, body: (await res.json()) as { location?: string; reason?: string } };
}

async function post(path: string, form: Record<string, string>) {
  const res = await realFetch(`${base}${path}`, { method: 'POST', body: new URLSearchParams(form) });
  return { status: res.status, body: (await res.json()) as any };
}
const redeem = (code: string, over: Record<string, string> = {}) =>
  post('/oauth/token', { grant_type: 'authorization_code', code, client_id: CLIENT, redirect_uri: REDIRECT, code_verifier: VERIFIER, resource: RESOURCE, ...over });
const refresh = (refresh_token: string, over: Record<string, string> = {}) =>
  post('/oauth/token', { grant_type: 'refresh_token', refresh_token, client_id: CLIENT, ...over });

async function getCode(options?: Parameters<typeof approve>[0]): Promise<string> {
  return new URL((await approve(options)).body.location!).searchParams.get('code')!;
}
const signIn = async (options?: Parameters<typeof approve>[0]) => (await redeem(await getCode(options))).body;

const post401 = (headers: Record<string, string> = {}) => realFetch(`${base}/mcp`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
});

async function withClient<T>(url: string, token: string | null, use: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), token ? { requestInit: { headers: { Authorization: `Bearer ${token}` } } } : {}));
  try {
    return await use(client);
  } finally {
    await client.close();
  }
}
const callTool = (token: string, name: string, args: Record<string, unknown> = {}): Promise<any> =>
  withClient(base, token, (c) => c.callTool({ name, arguments: args }));

const connectionsOf = async (uid: string) => (await getFirestore().collection('agent_tokens').where('uid', '==', uid).get()).docs;

// ─── Finding the way in ──────────────────────────────────────────────────────

describe('discovery', () => {
  test('without a token: 401 that points at the metadata', async () => {
    const res = await post401();
    assert.equal(res.status, 401);
    assert.match(res.headers.get('www-authenticate')!, /^Bearer resource_metadata="https:\/\/nomady-dcff6\.web\.app\/\.well-known\/oauth-protected-resource"/);
  });

  test('the metadata documents agree with each other', async () => {
    for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
      const doc = (await (await realFetch(base + path)).json()) as any;
      assert.equal(doc.resource, RESOURCE);
      assert.deepEqual(doc.authorization_servers, [ISSUER]);
    }
    const as = (await (await realFetch(`${base}/.well-known/oauth-authorization-server`)).json()) as any;
    assert.equal(as.issuer, ISSUER);
    assert.deepEqual(as.code_challenge_methods_supported, ['S256']);
    assert.equal(as.client_id_metadata_document_supported, true);
    assert.equal(as.authorization_response_iss_parameter_supported, true);
  });

  test('requests from a foreign web page are refused', async () => {
    assert.equal((await post401({ Origin: 'https://evil.example' })).status, 403);
    assert.equal((await post401({ Origin: 'https://chatgpt.com' })).status, 401);
  });
});

// ─── The authorization page ──────────────────────────────────────────────────

describe('authorize', () => {
  test('shows the page, in the language asked for, and never in a frame', async () => {
    const res = await authorize({}, { 'Accept-Language': 'de' });
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /ChatGPT mit Nomadu verbinden/);
    assert.match(res.headers.get('content-security-policy')!, /frame-ancestors 'none'/);
    assert.match(await (await authorize()).text(), /Connect ChatGPT to Nomadu/);
  });

  test('only offers the scopes asked for', async () => {
    const html = await (await authorize({ scope: 'nomadu.read' })).text();
    assert.ok(!html.includes('value="nomadu.plan"'));
  });

  test('what the request carries cannot break out of the script', async () => {
    const html = await (await authorize({ state: '</script><script>alert(1)</script>' })).text();
    assert.ok(!html.includes('<script>alert'));
  });

  test('unknown client or return address: an error page, never a redirect', async () => {
    const bad: Record<string, string>[] = [
      { redirect_uri: 'https://evil.example/cb' },
      { client_id: 'https://evil.example/oauth/client.json' },
      { client_id: 'https://chatgpt.com.evil.example/oauth/client.json' },
      { client_id: 'https://chatgpt.com/share/client.json' },
      { client_id: 'https://chatgpt.com/oauth/client.json?x=1' },
      { client_id: 'https://a@chatgpt.com/oauth/client.json' },
      { client_id: 'https://chatgpt.com:8443/oauth/client.json' },
      { client_id: '' },
    ];
    for (const over of bad) {
      const res = await authorize(over);
      assert.ok(res.status >= 400 && res.status < 500, JSON.stringify(over));
      assert.equal(res.headers.get('location'), null);
    }
  });

  test('other mistakes go back to the client with state and issuer', async () => {
    const cases: [Record<string, string>, string][] = [
      [{ code_challenge_method: 'plain' }, 'invalid_request'],
      [{ code_challenge: 'short' }, 'invalid_request'],
      [{ resource: 'https://other.example/mcp' }, 'invalid_target'],
      [{ response_type: 'token' }, 'unsupported_response_type'],
      [{ scope: 'admin' }, 'invalid_scope'],
    ];
    for (const [over, error] of cases) {
      const res = await authorize(over);
      const to = new URL(res.headers.get('location')!);
      assert.equal(to.origin + to.pathname, REDIRECT);
      assert.equal(to.searchParams.get('error'), error);
      assert.equal(to.searchParams.get('state'), 'st&1');
      assert.equal(to.searchParams.get('iss'), ISSUER);
    }
  });
});

describe('approve', () => {
  test('gives a code, with state and issuer', async () => {
    const { status, body } = await approve();
    const to = new URL(body.location!);
    assert.equal(status, 200);
    assert.equal(to.origin + to.pathname, REDIRECT);
    assert.match(to.searchParams.get('code')!, /^nmc_/);
    assert.equal(to.searchParams.get('state'), 'st&1');
    assert.equal(to.searchParams.get('iss'), ISSUER);
  });

  test('refuses a missing or old sign-in, an unknown account and a changed request', async () => {
    assert.equal((await approve({ idToken: '' })).body.reason, 'sign_in_again');
    assert.equal((await approve({ idToken: 'u1@3600' })).body.reason, 'sign_in_again');
    assert.equal((await approve({ idToken: 'stranger' })).body.reason, 'no_account');
    assert.equal((await approve({ request: { ...REQUEST, redirect_uri: 'https://evil.example/cb' } })).body.reason, 'start_over');
  });

  test('five connections are the limit, the same client again is not a sixth', async () => {
    for (let i = 0; i < 4; i++) __seed(`agent_tokens/k${i}`, { uid: 'u1', label: `k${i}` });
    await signIn();
    assert.equal((await approve()).status, 200);
    __seed('agent_tokens/k5', { uid: 'u1', label: 'k5' });
    assert.equal((await approve()).body.reason, 'too_many');
  });

  test('scopes nobody asked for cannot be slipped in', async () => {
    const tokens = await signIn({ request: { ...REQUEST, scope: 'nomadu.read' }, scopes: EVERYTHING });
    assert.equal(tokens.scope, 'nomadu.read');
  });
});

// ─── Tokens ──────────────────────────────────────────────────────────────────

describe('tokens', () => {
  test('a code becomes tokens and a connection the app can list', async () => {
    const tokens = await signIn();
    assert.equal(tokens.token_type, 'Bearer');
    assert.equal(tokens.scope, 'nomadu.read nomadu.plan nomadu.timeline');
    const [connection, ...more] = await connectionsOf('u1');
    assert.equal(more.length, 0);
    assert.match(connection.id, /^[a-f0-9]{64}$/);
    assert.equal(connection.get('label'), 'ChatGPT');
    assert.equal(connection.get('edit_timeline'), true);
  });

  test('neither codes nor tokens are stored in the clear', async () => {
    const tokens = await signIn();
    assert.ok(__get(`oauth_tokens/${sha(tokens.access_token)}`));
    assert.equal(__get(`oauth_tokens/${tokens.access_token}`), undefined);
  });

  test('wrong verifier, client, return address or resource: no tokens', async () => {
    const code = await getCode();
    const wrong: Record<string, string>[] = [{ code_verifier: 'w'.repeat(64) }, { code_verifier: '' }, { client_id: 'x' }, { redirect_uri: 'https://x.example' }];
    for (const over of wrong) {
      assert.equal((await redeem(code, over)).body.error, 'invalid_grant');
    }
    assert.equal((await redeem(code, { resource: 'https://x.example' })).body.error, 'invalid_target');
    assert.equal((await redeem(code)).status, 200);
  });

  test('an expired code is worth nothing', async () => {
    const code = await getCode();
    __seed(`oauth_codes/${sha(code)}`, { ...__get(`oauth_codes/${sha(code)}`)!, expires_at: Timestamp.fromDate(new Date(Date.now() - 1000)) });
    assert.equal((await redeem(code)).body.error, 'invalid_grant');
  });

  test('a code used twice ends the connection it made', async () => {
    const code = await getCode();
    const tokens = (await redeem(code)).body;
    assert.equal((await redeem(code)).body.error, 'invalid_grant');
    assert.equal((await post401({ Authorization: `Bearer ${tokens.access_token}` })).status, 401);
  });

  test('refreshing rotates; an old refresh token used later ends the connection', async () => {
    const first = await signIn();
    const second = (await refresh(first.refresh_token)).body;
    assert.notEqual(second.refresh_token, first.refresh_token);
    // Right away again: the first answer may have been lost on the way.
    assert.equal((await refresh(first.refresh_token)).status, 200);
    const path = `oauth_tokens/${sha(first.refresh_token)}`;
    __seed(path, { ...__get(path)!, rotated_at: Timestamp.fromDate(new Date(Date.now() - 120_000)) });
    assert.equal((await refresh(first.refresh_token)).body.error, 'invalid_grant');
    assert.equal((await refresh(second.refresh_token)).body.error, 'invalid_grant');
  });

  test('access and refresh tokens do not stand in for each other', async () => {
    const tokens = await signIn();
    assert.equal((await refresh(tokens.access_token)).body.error, 'invalid_grant');
    assert.equal((await refresh(tokens.refresh_token, { client_id: 'x' })).body.error, 'invalid_grant');
    assert.equal((await post401({ Authorization: `Bearer ${tokens.refresh_token}` })).status, 401);
  });

  test('expired access: 401 invalid_token', async () => {
    const tokens = await signIn();
    const path = `oauth_tokens/${sha(tokens.access_token)}`;
    __seed(path, { ...__get(path)!, expires_at: Timestamp.fromDate(new Date(Date.now() - 1000)) });
    const res = await post401({ Authorization: `Bearer ${tokens.access_token}` });
    assert.equal(res.status, 401);
    assert.match(res.headers.get('www-authenticate')!, /error="invalid_token"/);
  });

  test('removed in the app, or revoked by the client: over at once', async () => {
    const one = await signIn();
    const [connection] = await connectionsOf('u1');
    await connection.ref.delete();
    assert.equal((await post401({ Authorization: `Bearer ${one.access_token}` })).status, 401);
    assert.equal((await refresh(one.refresh_token)).body.error, 'invalid_grant');

    const two = await signIn();
    assert.equal((await post('/oauth/revoke', { token: two.refresh_token })).status, 200);
    assert.equal((await post401({ Authorization: `Bearer ${two.access_token}` })).status, 401);
    assert.equal((await post('/oauth/revoke', { token: 'never was' })).status, 200);
  });

  test('connecting again replaces the old connection', async () => {
    const one = await signIn();
    await signIn();
    assert.equal((await connectionsOf('u1')).length, 1);
    assert.equal((await post401({ Authorization: `Bearer ${one.access_token}` })).status, 401);
  });

  test('the two kinds of key open only their own door', async () => {
    const tokens = await signIn();
    let status = 0;
    const res: any = { status(s: number) { status = s; return res; }, set: () => res, json: () => res };
    await serve({ method: 'GET', path: '/v1/me', query: {}, get: () => `Bearer ${tokens.access_token}` } as any, res);
    assert.equal(status, 401);
    __seed(`agent_tokens/${sha('nmd_key')}`, { uid: 'u1', edit_timeline: true });
    assert.equal((await post401({ Authorization: 'Bearer nmd_key' })).status, 401);
  });
});

// ─── Tools ───────────────────────────────────────────────────────────────────

describe('tools', () => {
  test('all are listed with their annotations and scope', async () => {
    const { access_token } = await signIn();
    const { tools } = await withClient(base, access_token, (c) => c.listTools());
    assert.equal(tools.length, TOOLS.length);
    for (const t of tools) {
      for (const hint of ['readOnlyHint', 'destructiveHint', 'openWorldHint'] as const) assert.equal(typeof t.annotations?.[hint], 'boolean', t.name);
      assert.ok(!(t.annotations!.readOnlyHint && t.annotations!.destructiveHint), t.name);
      assert.ok(!JSON.stringify(t.inputSchema).includes('$ref'), t.name);
      for (const r of t.inputSchema.required ?? []) assert.ok(t.inputSchema.properties![r], `${t.name}.${r}`);
    }
  });

  test('reading and planning end to end', async () => {
    const { access_token } = await signIn();
    const plans = await callTool(access_token, 'list_trip_plans');
    assert.equal(plans.structuredContent.journeys[0].title, 'Vietnam');

    const made = await callTool(access_token, 'create_trip_plan', { title: 'Japan', stops: [{ city: 'Tokyo', country: 'Japan', start_date: '2027-04-01', days: 5 }] });
    assert.equal(made.structuredContent.stops[0].end_date, '2027-04-05');
    const plan_id = made.structuredContent.id;
    const stop_id = made.structuredContent.stops[0].id;

    const option = await callTool(access_token, 'add_accommodation_option', { plan_id, stop_id, name: 'Hotel A' });
    assert.equal(option.isError, undefined, JSON.stringify(option));
    const activity = await callTool(access_token, 'add_activity', { plan_id, stop_id, title: 'Ramen' });
    assert.equal(activity.structuredContent.stop_id, stop_id);
    const expense = await callTool(access_token, 'add_expense', { plan_id, title: 'Dinner', amount: 42.5, currency: 'EUR' });
    assert.equal(expense.structuredContent.amount, 42.5);
    const expenses = await callTool(access_token, 'list_expenses', { plan_id });
    assert.equal(expenses.structuredContent.expenses.length, 1);
    assert.equal((await callTool(access_token, 'delete_trip_plan', { plan_id })).structuredContent.ok, true);
  });

  test('every read tool answers', async () => {
    const { access_token } = await signIn({ scopes: [] });
    await callTool(access_token, 'get_visa_status');
    for (const t of TOOLS.filter((x) => x.method === 'GET' && x.name !== 'get_accommodation_plan')) {
      const result = await callTool(access_token, t.name, t.path.includes('{plan_id}') ? { plan_id: 'j1' } : {});
      assert.equal(result.isError, undefined, `${t.name}: ${JSON.stringify(result.content)}`);
    }
    // Nothing planned there yet is an answer in words.
    assert.equal((await callTool(access_token, 'get_accommodation_plan', { plan_id: 'j1', stop_id: 's1' })).isError, true);
  });

  test('what was not allowed is refused, with the scope that is missing', async () => {
    const { access_token } = await signIn({ scopes: ['nomadu.plan'] });
    assert.equal((await callTool(access_token, 'update_trip_plan', { plan_id: 'j1', title: 'Vietnam 2027' })).structuredContent.title, 'Vietnam 2027');
    const stay = { city: 'Hanoi', country: 'Vietnam', start_date: '2026-01-01', end_date: '2026-01-03' };
    const refused = await callTool(access_token, 'add_stay', stay);
    assert.equal(refused.isError, true);
    assert.match(refused._meta['mcp/www_authenticate'][0], /error="insufficient_scope".*nomadu\.timeline/);
    assert.equal((await callTool((await signIn()).access_token, 'add_stay', stay)).structuredContent.days, 3);
  });

  test('read only means read only, for every tool that writes', async () => {
    const { access_token } = await signIn({ scopes: [] });
    for (const t of TOOLS.filter((x) => x.method !== 'GET')) {
      assert.match((await callTool(access_token, t.name))._meta['mcp/www_authenticate'][0], /insufficient_scope/, t.name);
    }
  });

  test("nobody sees another account's plans", async () => {
    const { access_token } = await signIn({ idToken: 'u2' });
    assert.equal((await callTool(access_token, 'list_trip_plans')).structuredContent.journeys.length, 0);
    assert.equal((await callTool(access_token, 'get_trip_plan', { plan_id: 'j1' })).isError, true);
  });

  test('an id cannot reach another route', () => {
    const remove = TOOLS.find((t) => t.name === 'delete_trip_plan')!;
    for (const plan_id of ['../trips/x', 'j1/expenses/e1', '..', '', 'a b', 'j1?x=1', 7, null]) {
      assert.equal(typeof toApiCall(remove, { plan_id }), 'string', String(plan_id));
    }
    assert.equal(typeof toApiCall(remove, { plan_id: 'j1', extra: 1 }), 'string');
    assert.equal((toApiCall(remove, { plan_id: 'j1' }) as any).path, '/journeys/j1');
  });
});
