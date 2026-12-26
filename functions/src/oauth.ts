/**
 * Sign-in for MCP clients: a small OAuth 2.1 authorization server.
 *
 * ChatGPT cannot send a fixed key, so the user signs in with their Nomadu
 * account on our page and says what the client may do. What comes out:
 *
 *   agent_tokens/{id}    the connection, next to the keys made in the app, so
 *                        it shows up there and removing it there ends it
 *   oauth_codes/{hash}   the one-time code, five minutes
 *   oauth_tokens/{hash}  access (an hour) and refresh tokens (90 days)
 *
 * Only hashes are stored. A token counts for nothing once its connection is
 * gone, which is what makes "Remove" in the app immediate.
 *
 * Clients are the few in CLIENTS, identified by the metadata document they
 * publish (Client ID Metadata Documents). There is no open registration: a
 * made-up client with its own redirect address is how consent pages get
 * abused.
 *
 * `expires_at` is on every code and token: set a Firestore TTL policy on it.
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import * as logger from 'firebase-functions/logger';
import { HttpsError, type Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';

import { requirePro } from './access';
import type { Caller } from './api';
import { ALL_SCOPES, SCOPES, type Scope } from './mcpTools';
import { authorizePage, errorPage, pageHeaders } from './oauthPage';

/** Where the server is reached from outside; the issuer, so it must not vary. */
export const origin = (): string => (process.env.MCP_ORIGIN ?? 'https://nomady-dcff6.web.app').replace(/\/+$/, '');
export const mcpUrl = (): string => `${origin()}/mcp`;
const resourceMetadataUrl = (): string => `${origin()}/.well-known/oauth-protected-resource`;

const CONNECTIONS = 'agent_tokens';
const CODES = 'oauth_codes';
const TOKENS = 'oauth_tokens';
const MAX_CONNECTIONS = 5;

const CODE_TTL_S = 5 * 60;
const ACCESS_TTL_S = 60 * 60;
const REFRESH_TTL_S = 90 * 24 * 60 * 60;
/** A refresh answer that got lost may be asked for again this long. */
const ROTATION_GRACE_MS = 60 * 1000;
/** The sign-in on the page has to be a fresh one. */
const MAX_SIGN_IN_AGE_S = 15 * 60;

const hash = (value: string): string => createHash('sha256').update(value).digest('hex');
const secret = (prefix: string): string => prefix + randomBytes(32).toString('base64url');
const inSeconds = (s: number): Timestamp => Timestamp.fromDate(new Date(Date.now() + s * 1000));
const isPast = (t: unknown): boolean => !(t instanceof Timestamp) || t.toMillis() <= Date.now();
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

class OAuthError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message);
  }
}

// ─── Metadata ────────────────────────────────────────────────────────────────

export const protectedResourceMetadata = () => ({
  resource: mcpUrl(),
  authorization_servers: [origin()],
  scopes_supported: ALL_SCOPES,
  bearer_methods_supported: ['header'],
  resource_name: 'Nomadu',
  resource_policy_uri: `${origin()}/privacy`,
  resource_tos_uri: `${origin()}/terms`,
});

export const authorizationServerMetadata = () => ({
  issuer: origin(),
  authorization_endpoint: `${origin()}/oauth/authorize`,
  token_endpoint: `${origin()}/oauth/token`,
  revocation_endpoint: `${origin()}/oauth/revoke`,
  scopes_supported: ALL_SCOPES,
  response_types_supported: ['code'],
  response_modes_supported: ['query'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'],
  revocation_endpoint_auth_methods_supported: ['none'],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
});

/** The `WWW-Authenticate` value that sends a client to sign in, or to ask for more. */
export function challenge(error?: { code: string; description: string; scope?: string }): string {
  const parts = [`resource_metadata="${resourceMetadataUrl()}"`];
  if (error) parts.push(`error="${error.code}"`, `error_description="${error.description}"`);
  parts.push(`scope="${error?.scope ?? ALL_SCOPES.join(' ')}"`);
  return `Bearer ${parts.join(', ')}`;
}

// ─── Clients ─────────────────────────────────────────────────────────────────

/** Whose metadata documents are accepted, and where on their host those live. */
const CLIENTS: Record<string, { name: string; path: RegExp }> = {
  'chatgpt.com': { name: 'ChatGPT', path: /^\/oauth\/([\w-]+\/)?client\.json$/ },
  'claude.ai': { name: 'Claude', path: /^\/oauth\/[\w-]+$/ },
};
const CLIENT_CACHE_MS = 60 * 60 * 1000;

interface Client {
  id: string;
  name: string;
  redirectUris: string[];
}
const clientCache = new Map<string, { client: Client; until: number }>();

async function loadClient(clientId: string): Promise<Client> {
  const url = URL.canParse(clientId) ? new URL(clientId) : null;
  const known = url && Object.hasOwn(CLIENTS, url.hostname) ? CLIENTS[url.hostname] : null;
  // Compared as a whole: no port, login, query or odd spelling gets through.
  if (!url || !known || url.origin !== `https://${url.hostname}` || !known.path.test(url.pathname)
    || clientId !== `${url.origin}${url.pathname}`) {
    throw new OAuthError('invalid_client', 'This app cannot be connected to Nomadu.', 401);
  }
  const cached = clientCache.get(clientId);
  if (cached && cached.until > Date.now()) return cached.client;

  let doc: { client_id?: unknown; redirect_uris?: unknown };
  try {
    const res = await fetch(clientId, { redirect: 'error', signal: AbortSignal.timeout(5000), headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`status ${res.status}`);
    doc = (await res.json()) as typeof doc;
  } catch (err) {
    logger.error('client metadata not readable', { clientId, err: String(err) });
    throw new OAuthError('temporarily_unavailable', 'The app could not be verified right now. Please try again.', 503);
  }
  const redirectUris = Array.isArray(doc.redirect_uris)
    ? doc.redirect_uris.filter((u): u is string => typeof u === 'string' && u.startsWith('https://'))
    : [];
  if (doc.client_id !== clientId || redirectUris.length === 0) {
    throw new OAuthError('invalid_client', 'This app cannot be connected to Nomadu.', 401);
  }
  const client = { id: clientId, name: known.name, redirectUris };
  clientCache.set(clientId, { client, until: Date.now() + CLIENT_CACHE_MS });
  return client;
}

// ─── The authorization request ───────────────────────────────────────────────

interface AuthorizationRequest {
  client: Client;
  redirectUri: string;
  state: string;
  challenge: string;
  scopes: Scope[];
}

/** Where the browser goes back to, with the issuer named as RFC 9207 wants. */
function backTo(redirectUri: string, state: string, params: Record<string, string>): string {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  if (state) url.searchParams.set('state', state);
  url.searchParams.set('iss', origin());
  return url.toString();
}

/** A mistake the client may hear about, because its redirect address is proven. */
class RedirectError extends Error {
  constructor(public location: string) {
    super('redirect');
  }
}

async function readAuthorizationRequest(params: Record<string, unknown>): Promise<AuthorizationRequest> {
  const client = await loadClient(str(params.client_id));
  const redirectUri = str(params.redirect_uri);
  if (!client.redirectUris.includes(redirectUri)) {
    throw new OAuthError('invalid_request', 'The return address of this app is not known.');
  }
  const state = str(params.state);
  const refuse = (error: string, error_description: string) =>
    new RedirectError(backTo(redirectUri, state, { error, error_description }));

  if (params.response_type !== 'code') throw refuse('unsupported_response_type', 'Only response_type=code is supported.');
  const codeChallenge = str(params.code_challenge);
  if (params.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) {
    throw refuse('invalid_request', 'PKCE with S256 is required.');
  }
  if (params.resource !== undefined && params.resource !== mcpUrl()) {
    throw refuse('invalid_target', 'Unknown resource.');
  }
  const asked = str(params.scope).split(' ').filter(Boolean);
  const scopes = asked.length ? ALL_SCOPES.filter((s) => asked.includes(s)) : ALL_SCOPES;
  if (scopes.length === 0) throw refuse('invalid_scope', 'None of the requested scopes exist.');
  // Nothing works without reading, so it is always part of it.
  return { client, redirectUri, state, challenge: codeChallenge, scopes: ALL_SCOPES.filter((s) => s === SCOPES.read || scopes.includes(s)) };
}

/** GET /oauth/authorize: the page where the user signs in and decides. */
export async function authorize(req: Request, res: Response): Promise<void> {
  const german = req.acceptsLanguages('en', 'de') === 'de';
  const nonce = randomBytes(16).toString('base64');
  res.set(pageHeaders(nonce));
  try {
    const request = await readAuthorizationRequest(req.query);
    res.status(200).send(authorizePage({
      german, nonce,
      clientName: request.client.name,
      scopes: request.scopes,
      request: Object.fromEntries(Object.entries(req.query).filter(([, v]) => typeof v === 'string')) as Record<string, string>,
      cancelUrl: backTo(request.redirectUri, request.state, { error: 'access_denied' }),
      apple: process.env.APPLE_WEB_SIGN_IN === 'on',
    }));
  } catch (err) {
    if (err instanceof RedirectError) {
      res.redirect(302, err.location);
      return;
    }
    if (!(err instanceof OAuthError)) throw err;
    res.status(err.status).send(errorPage({ german, nonce, message: err.message }));
  }
}

/** What the page tells the user when connecting does not work; it holds the words. */
type Refusal = 'sign_in_again' | 'no_account' | 'no_access' | 'too_many' | 'start_over';

/**
 * POST /oauth/approve: the page, after sign-in and "Connect". The proof is
 * the Firebase ID token in the body. There is no cookie, so another site has
 * nothing to ride on. The request is checked again from the start.
 */
export async function approve(req: Request, res: Response): Promise<void> {
  const refuse = (status: number, reason: Refusal) => { res.status(status).json({ reason }); };
  const body = (req.body ?? {}) as { id_token?: unknown; scopes?: unknown; request?: unknown };

  let request: AuthorizationRequest;
  try {
    request = await readAuthorizationRequest((body.request ?? {}) as Record<string, unknown>);
  } catch (err) {
    if (err instanceof OAuthError || err instanceof RedirectError) return refuse(400, 'start_over');
    throw err;
  }

  let uid: string;
  try {
    const user = await getAuth().verifyIdToken(str(body.id_token), true);
    if (Date.now() / 1000 - user.auth_time > MAX_SIGN_IN_AGE_S) return refuse(401, 'sign_in_again');
    uid = user.uid;
  } catch {
    return refuse(401, 'sign_in_again');
  }

  const db = getFirestore();
  // Signing in with Google makes an account when there is none. The document
  // is written by the app, so without it nobody has used Nomadu here.
  if (!(await db.doc(`users/${uid}`).get()).exists) return refuse(403, 'no_account');
  try {
    await requirePro(uid, 'mcp');
  } catch (err) {
    if (err instanceof HttpsError) return refuse(403, 'no_access');
    throw err;
  }
  const connections = await db.collection(CONNECTIONS).where('uid', '==', uid).get();
  // Connecting the same client again replaces it, so it does not count.
  if (connections.docs.filter((d) => d.get('client_id') !== request.client.id).length >= MAX_CONNECTIONS) {
    return refuse(409, 'too_many');
  }

  const chosen = Array.isArray(body.scopes) ? body.scopes : [];
  const code = secret('nmc_');
  await db.collection(CODES).doc(hash(code)).set({
    uid,
    client_id: request.client.id,
    client_name: request.client.name,
    redirect_uri: request.redirectUri,
    challenge: request.challenge,
    scopes: request.scopes.filter((s) => s === SCOPES.read || chosen.includes(s)),
    connection_id: null,
    expires_at: inSeconds(CODE_TTL_S),
  });
  res.status(200).json({ location: backTo(request.redirectUri, request.state, { code }) });
}

// ─── Tokens ──────────────────────────────────────────────────────────────────

type Tx = FirebaseFirestore.Transaction;

/** A fresh pair for a connection, written in the caller's transaction. */
function issue(tx: Tx, connection: { id: string; uid: string; clientId: string; scopes: string[] }) {
  const tokens = getFirestore().collection(TOKENS);
  const access = secret('nma_');
  const refresh = secret('nmr_');
  const shared = { uid: connection.uid, connection_id: connection.id, client_id: connection.clientId, rotated_at: null };
  tx.set(tokens.doc(hash(access)), { ...shared, kind: 'access', expires_at: inSeconds(ACCESS_TTL_S) });
  tx.set(tokens.doc(hash(refresh)), { ...shared, kind: 'refresh', expires_at: inSeconds(REFRESH_TTL_S) });
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: connection.scopes.join(' ') };
}

function pkceMatches(verifier: string, expected: string): boolean {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const actual = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
  const wanted = Buffer.from(expected);
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

const invalidGrant = () => new OAuthError('invalid_grant', 'The code or token is invalid, expired or revoked.');

/** Someone presented what was already used up: end the connection it belonged to. */
async function endConnection(id: string, why: string): Promise<void> {
  logger.warn('oauth connection ended', { id: id.slice(0, 8), why });
  await getFirestore().collection(CONNECTIONS).doc(id).delete();
}

async function redeemCode(body: Record<string, unknown>) {
  const db = getFirestore();
  const ref = db.collection(CODES).doc(hash(str(body.code)));
  const connectionId = randomBytes(32).toString('hex');

  const outcome = await db.runTransaction(async (tx) => {
    const code = (await tx.get(ref)) as FirebaseFirestore.DocumentSnapshot;
    if (!code.exists) throw invalidGrant();
    if (code.get('client_id') !== body.client_id || code.get('redirect_uri') !== body.redirect_uri
      || !pkceMatches(str(body.code_verifier), code.get('challenge'))) throw invalidGrant();
    const usedFor = code.get('connection_id') as string | null;
    if (usedFor) return { replayOf: usedFor };
    if (isPast(code.get('expires_at'))) throw invalidGrant();

    const uid = code.get('uid') as string;
    const clientId = code.get('client_id') as string;
    const scopes = code.get('scopes') as string[];
    tx.update(ref, { connection_id: connectionId });
    // The fields the app's list reads are those of a key made in the app.
    tx.set(db.collection(CONNECTIONS).doc(connectionId), {
      uid,
      label: code.get('client_name'),
      prefix: '',
      edit_timeline: scopes.includes(SCOPES.timeline),
      kind: 'oauth',
      client_id: clientId,
      scopes,
      created_at: FieldValue.serverTimestamp(),
      last_used_at: null,
    });
    return { uid, clientId, tokens: issue(tx, { id: connectionId, uid, clientId, scopes }) };
  });

  if ('replayOf' in outcome) {
    await endConnection(outcome.replayOf!, 'code used twice');
    throw invalidGrant();
  }
  // One connection per client: the new one takes the place of the old.
  const mine = await db.collection(CONNECTIONS).where('uid', '==', outcome.uid).get();
  await Promise.all(mine.docs.filter((d) => d.id !== connectionId && d.get('client_id') === outcome.clientId).map((d) => d.ref.delete()));
  logger.info('oauth connection made', { uid: outcome.uid, id: connectionId.slice(0, 8) });
  return outcome.tokens;
}

async function refresh(body: Record<string, unknown>) {
  const db = getFirestore();
  const ref = db.collection(TOKENS).doc(hash(str(body.refresh_token)));

  const outcome = await db.runTransaction(async (tx) => {
    const token = (await tx.get(ref)) as FirebaseFirestore.DocumentSnapshot;
    if (!token.exists || token.get('kind') !== 'refresh' || token.get('client_id') !== body.client_id || isPast(token.get('expires_at'))) {
      throw invalidGrant();
    }
    const id = token.get('connection_id') as string;
    const connection = (await tx.get(db.collection(CONNECTIONS).doc(id))) as FirebaseFirestore.DocumentSnapshot;
    if (!connection.exists) throw invalidGrant();
    const rotated = token.get('rotated_at');
    if (rotated instanceof Timestamp && Date.now() - rotated.toMillis() > ROTATION_GRACE_MS) return { replayOf: id };
    if (!rotated) tx.update(ref, { rotated_at: Timestamp.now() });
    return {
      tokens: issue(tx, {
        id, uid: token.get('uid') as string, clientId: token.get('client_id') as string, scopes: connection.get('scopes') as string[],
      }),
    };
  });

  if ('replayOf' in outcome) {
    await endConnection(outcome.replayOf!, 'refresh token used twice');
    throw invalidGrant();
  }
  return outcome.tokens;
}

/** POST /oauth/token */
export async function token(req: Request, res: Response): Promise<void> {
  const body = (req.body ?? {}) as Record<string, unknown>;
  res.set('Cache-Control', 'no-store');
  try {
    if (body.resource !== undefined && body.resource !== mcpUrl()) throw new OAuthError('invalid_target', 'Unknown resource.');
    if (body.grant_type === 'authorization_code') res.status(200).json(await redeemCode(body));
    else if (body.grant_type === 'refresh_token') res.status(200).json(await refresh(body));
    else throw new OAuthError('unsupported_grant_type', 'Use authorization_code or refresh_token.');
  } catch (err) {
    if (!(err instanceof OAuthError)) throw err;
    res.status(err.status).json({ error: err.code, error_description: err.message });
  }
}

/** POST /oauth/revoke: disconnecting in the client ends the connection here too. */
export async function revoke(req: Request, res: Response): Promise<void> {
  const db = getFirestore();
  const snap = await db.collection(TOKENS).doc(hash(str(req.body?.token))).get();
  if (snap.exists) await db.collection(CONNECTIONS).doc(snap.get('connection_id') as string).delete();
  // The same answer for a token that never was (RFC 7009).
  res.status(200).json({});
}

export interface Connection {
  id: string;
  caller: Caller;
  scopes: string[];
}

/** Who a request to /mcp comes from, or null when its token does not hold. */
export async function connectionOf(req: Request): Promise<Connection | null> {
  const match = /^Bearer\s+(nma_\S+)$/i.exec(req.get('authorization') ?? '');
  if (!match) return null;
  const db = getFirestore();
  const snap = await db.collection(TOKENS).doc(hash(match[1])).get();
  if (!snap.exists || snap.get('kind') !== 'access' || isPast(snap.get('expires_at'))) return null;
  const id = snap.get('connection_id') as string;
  const ref = db.collection(CONNECTIONS).doc(id);
  const connection = await ref.get();
  if (!connection.exists) return null;
  ref.update({ last_used_at: FieldValue.serverTimestamp() }).catch(() => {});
  const scopes = connection.get('scopes') as string[];
  return { id, scopes, caller: { uid: connection.get('uid') as string, editTimeline: scopes.includes(SCOPES.timeline) } };
}
