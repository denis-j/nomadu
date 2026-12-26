/**
 * The page a user sees when they connect ChatGPT or another client: sign in
 * with the Nomadu account, choose what the client may do, connect.
 *
 * Served by the function rather than as a file, because what it says depends
 * on the request. The look is that of the legal pages (web/legal.css).
 */

import { SCOPES, type Scope } from './mcpTools';

const FIREBASE_JS = 'https://www.gstatic.com/firebasejs/12.19.0';
const AUTH_DOMAIN = 'https://nomady-dcff6.firebaseapp.com';

export function pageHeaders(nonce: string): Record<string, string> {
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    // Nobody may frame the page and have the user click "Connect" unseen.
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': [
      "default-src 'none'",
      `script-src 'nonce-${nonce}' https://www.gstatic.com/firebasejs/ https://apis.google.com`,
      `style-src 'nonce-${nonce}'`,
      "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com",
      `frame-src ${AUTH_DOMAIN}`,
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join('; '),
  };
}

const EN = {
  title: 'Connect {client} to Nomadu',
  lead: 'Sign in with your Nomadu account and choose what {client} may do.',
  email: 'Email',
  password: 'Password',
  signIn: 'Sign in',
  google: 'Sign in with Google',
  apple: 'Sign in with Apple',
  signedInAs: 'Signed in as',
  switch: 'Use another account',
  may: '{client} may',
  read: 'Look up your travels',
  readText: 'Stays, visa and tax days, trip plans, accommodation, activities and expenses. Always included.',
  plan: 'Change your trip plans',
  planText: 'Create, change and delete plans with their accommodation, activities and expenses.',
  timeline: 'Change your timeline',
  timelineText: 'Add, correct and delete past stays. This moves your visa and tax days.',
  foot: '{client} receives what it looks up and handles it under its own terms. You can remove the connection in the app under Settings, AI agent.',
  privacy: 'Privacy',
  connect: 'Connect',
  cancel: 'Cancel',
  errorTitle: 'This did not work',
  errorText: 'Go back to the app you came from and start the connection again.',
  errors: {
    credentials: 'Email or password is not right.',
    blocked: 'The browser blocked the sign-in window. Allow pop-ups and try again.',
    network: 'No connection. Please try again.',
    other: 'That did not work. Please try again.',
    sign_in_again: 'Please sign in again.',
    no_account: 'There is no Nomadu account for this sign-in. Use the one from the app.',
    no_access: 'This Nomadu account does not include access for connected agents.',
    too_many: 'Five agents are connected already. Remove one in the app under Settings, AI agent.',
    start_over: 'This request is no longer valid. Go back and start the connection again.',
  },
};

const DE: typeof EN = {
  title: '{client} mit Nomadu verbinden',
  lead: 'Melde dich mit deinem Nomadu-Konto an und wähle, was {client} darf.',
  email: 'E-Mail',
  password: 'Passwort',
  signIn: 'Anmelden',
  google: 'Mit Google anmelden',
  apple: 'Mit Apple anmelden',
  signedInAs: 'Angemeldet als',
  switch: 'Anderes Konto verwenden',
  may: '{client} darf',
  read: 'Deine Reisen nachsehen',
  readText: 'Aufenthalte, Visa- und Steuertage, Reisepläne, Unterkünfte, Aktivitäten und Ausgaben. Immer dabei.',
  plan: 'Deine Reisepläne ändern',
  planText: 'Pläne samt Unterkünften, Aktivitäten und Ausgaben erstellen, ändern und löschen.',
  timeline: 'Deinen Verlauf ändern',
  timelineText: 'Vergangene Aufenthalte hinzufügen, korrigieren und löschen. Das verschiebt deine Visa- und Steuertage.',
  foot: '{client} erhält, was es nachsieht, und verarbeitet es nach eigenen Bedingungen. Trennen kannst du die Verbindung in der App unter Einstellungen, KI-Agent.',
  privacy: 'Datenschutz',
  connect: 'Verbinden',
  cancel: 'Abbrechen',
  errorTitle: 'Das hat nicht geklappt',
  errorText: 'Geh zurück zu der App, aus der du kommst, und starte die Verbindung neu.',
  errors: {
    credentials: 'E-Mail oder Passwort stimmt nicht.',
    blocked: 'Der Browser hat das Anmeldefenster blockiert. Erlaube Pop-ups und versuche es noch einmal.',
    network: 'Keine Verbindung. Bitte versuche es noch einmal.',
    other: 'Das hat nicht geklappt. Bitte versuche es noch einmal.',
    sign_in_again: 'Bitte melde dich noch einmal an.',
    no_account: 'Zu dieser Anmeldung gibt es kein Nomadu-Konto. Nimm die aus der App.',
    no_access: 'Dieses Nomadu-Konto enthält keinen Zugang für verbundene Agenten.',
    too_many: 'Es sind schon fünf Agenten verbunden. Entferne einen in der App unter Einstellungen, KI-Agent.',
    start_over: 'Diese Anfrage gilt nicht mehr. Geh zurück und starte die Verbindung neu.',
  },
};

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);
/** JSON inside a script element: "<" would let a value close it. */
const embed = (value: unknown): string => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');

const CSS = `
:root { --ink:#0b2541; --soft:#4a5d73; --line:#d9e8f5; --sky:#4dc1ff; --link:#1a7fc0; --ground:#f5faff; --paper:#fff; --bad:#b3261e; color-scheme:light }
@media (prefers-color-scheme:dark) { :root { --ink:#e8f2fb; --soft:#9fb3c8; --line:#22364d; --link:#7fd3ff; --ground:#0a1826; --paper:#0f2135; --bad:#ff9a92; color-scheme:dark } }
* { box-sizing:border-box }
[hidden] { display:none !important }
body { margin:0; padding:0 16px; background:var(--ground); color:var(--ink); font:17px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif }
main { max-width:440px; margin:max(24px,8vh) auto 32px; padding:28px clamp(20px,6vw,32px); background:var(--paper); border:1px solid var(--line); border-radius:20px }
.brand { display:inline-block; font-weight:700; border-bottom:3px solid var(--sky); margin-bottom:16px }
h1 { font-size:26px; line-height:1.2; margin:0 0 8px; text-wrap:balance }
h2 { font-size:17px; margin:24px 0 4px }
p { margin:0 0 16px; color:var(--soft) }
a { color:var(--link) }
input[type=email],input[type=password] { width:100%; height:50px; margin-bottom:10px; padding:0 14px; font:inherit; color:inherit; background:var(--ground); border:1px solid var(--line); border-radius:14px }
button { width:100%; min-height:50px; margin-top:8px; padding:10px 16px; font:inherit; font-weight:600; color:var(--ink); background:transparent; border:1px solid var(--line); border-radius:14px; cursor:pointer }
button.main { color:#0b2541; background:var(--sky); border-color:var(--sky) }
button.text { min-height:0; width:auto; margin:0; padding:0; border:0; color:var(--link); font-weight:400; text-decoration:underline }
button:disabled { opacity:.5; cursor:default }
:focus-visible { outline:3px solid var(--link); outline-offset:2px }
label.scope { display:flex; gap:12px; padding:14px 0; border-bottom:1px solid var(--line) }
label.scope input { flex:none; width:20px; height:20px; margin:3px 0 0; accent-color:var(--link) }
label.scope b, label.scope small { display:block }
small { font-size:15px; color:var(--soft) }
.foot { margin-top:16px }
#error { margin:0 0 12px; color:var(--bad) }
`;

function shell(german: boolean, nonce: string, title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="${german ? 'de' : 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<style nonce="${nonce}">${CSS}</style>
</head>
<body>
<main>
<span class="brand">Nomadu</span>
${body}
</main>
</body>
</html>`;
}

export function errorPage({ german, nonce, message }: { german: boolean; nonce: string; message: string }): string {
  const t = german ? DE : EN;
  return shell(german, nonce, t.errorTitle, `<h1>${t.errorTitle}</h1>\n<p>${german ? '' : `${esc(message)} `}${t.errorText}</p>`);
}

interface PageInput {
  german: boolean;
  nonce: string;
  clientName: string;
  scopes: Scope[];
  /** The authorization request as it came, sent back with the decision. */
  request: Record<string, string>;
  cancelUrl: string;
  apple: boolean;
}

export function authorizePage({ german, nonce, clientName, scopes, request, cancelUrl, apple }: PageInput): string {
  const t = german ? DE : EN;
  const say = (s: string) => esc(s.replaceAll('{client}', clientName));
  const scope = (value: Scope, label: string, text: string, state: string) => (scopes.includes(value)
    ? `<label class="scope"><input type="checkbox" value="${value}" ${state}><span><b>${say(label)}</b><small>${say(text)}</small></span></label>`
    : '');

  return shell(german, nonce, say(t.title), `<h1>${say(t.title)}</h1>
<p>${say(t.lead)}</p>
<p id="error" role="alert" hidden></p>

<form id="sign-in">
<input id="email" type="email" autocomplete="username" required placeholder="${t.email}" aria-label="${t.email}">
<input id="password" type="password" autocomplete="current-password" required placeholder="${t.password}" aria-label="${t.password}">
<button class="main" type="submit" disabled>${t.signIn}</button>
<button type="button" id="google" disabled>${t.google}</button>
${apple ? `<button type="button" id="apple" disabled>${t.apple}</button>` : ''}
</form>

<form id="consent" hidden>
<p>${t.signedInAs} <b id="who"></b><br><button type="button" class="text" id="switch">${t.switch}</button></p>
<h2>${say(t.may)}</h2>
${scope(SCOPES.read, t.read, t.readText, 'checked disabled')}
${scope(SCOPES.plan, t.plan, t.planText, 'checked')}
${scope(SCOPES.timeline, t.timeline, t.timelineText, '')}
<p class="foot"><small>${say(t.foot)} <a href="/privacy" target="_blank" rel="noopener">${t.privacy}</a></small></p>
<button class="main" type="submit">${t.connect}</button>
</form>
<button type="button" id="cancel">${t.cancel}</button>

<script type="module" nonce="${nonce}">
import { initializeApp } from '${FIREBASE_JS}/firebase-app.js';
import { initializeAuth, inMemoryPersistence, browserPopupRedirectResolver, signInWithEmailAndPassword, signInWithPopup, signOut, GoogleAuthProvider, OAuthProvider } from '${FIREBASE_JS}/firebase-auth.js';

const { request, cancelUrl, errors } = ${embed({ request, cancelUrl, errors: t.errors })};
const $ = (id) => document.getElementById(id);
const buttons = document.querySelectorAll('form button');

const busy = (on) => buttons.forEach((b) => { b.disabled = on; });
const fail = (reason) => {
  $('error').textContent = errors[reason] || errors.other;
  $('error').hidden = false;
};
const reasonOf = (err) => {
  const code = String(err && err.code);
  if (/invalid-credential|wrong-password|user-not-found|invalid-email|user-disabled/.test(code)) return 'credentials';
  if (code.includes('popup-blocked')) return 'blocked';
  if (code.includes('network')) return 'network';
  return 'other';
};

$('cancel').onclick = () => location.replace(cancelUrl);

let auth;
try {
  // Hosting serves the project's public web config here.
  const config = await (await fetch('/__/firebase/init.json')).json();
  // In memory only: the sign-in is for this one decision.
  auth = initializeAuth(initializeApp(config), { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
  busy(false);
} catch {
  fail('network');
}

function show(user) {
  $('sign-in').hidden = !!user;
  $('consent').hidden = !user;
  if (user) $('who').textContent = user.email || user.displayName || 'Nomadu';
}

async function signIn(how) {
  busy(true);
  $('error').hidden = true;
  try {
    show((await how()).user);
  } catch (err) {
    if (!/popup-closed|cancelled-popup/.test(String(err && err.code))) fail(reasonOf(err));
  }
  busy(false);
}

$('sign-in').onsubmit = (e) => {
  e.preventDefault();
  signIn(() => signInWithEmailAndPassword(auth, $('email').value.trim(), $('password').value));
};
$('google').onclick = () => signIn(() => signInWithPopup(auth, new GoogleAuthProvider()));
if ($('apple')) $('apple').onclick = () => signIn(() => signInWithPopup(auth, new OAuthProvider('apple.com')));
$('switch').onclick = async () => {
  await signOut(auth);
  $('error').hidden = true;
  $('password').value = '';
  show(null);
};

$('consent').onsubmit = async (e) => {
  e.preventDefault();
  busy(true);
  $('error').hidden = true;
  try {
    const scopes = [...document.querySelectorAll('.scope input:checked')].map((i) => i.value);
    const res = await fetch('/oauth/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request, scopes, id_token: await auth.currentUser.getIdToken() }),
    });
    const answer = await res.json();
    if (answer.location) {
      location.replace(answer.location);
      return;
    }
    fail(answer.reason);
    if (answer.reason === 'sign_in_again' || answer.reason === 'no_account') {
      await signOut(auth);
      show(null);
    }
  } catch (err) {
    fail(err instanceof TypeError ? 'network' : 'other');
  }
  busy(false);
};
</script>`);
}
