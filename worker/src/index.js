// Stay informed signups: takes the homepage form post and adds the person to an
// iContact list (API v2.2). Credentials live in Worker secrets, never in the site.
// POST /letter sends a "Save the chapel" letter to Church leaders through Resend (see letter.js).
import {validateLetter, buildEmail, sameAddress} from './letter.js';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function validate(body) {
  const signup = {
    firstName: clean(body?.firstName, 60),
    lastName: clean(body?.lastName, 60),
    email: clean(body?.email, 254).toLowerCase(),
    phone: clean(body?.phone, 30),
    smsConsent: body?.smsConsent === 'yes' || body?.smsConsent === true,
  };
  if (!signup.firstName) return {error: 'first_name'};
  if (!EMAIL.test(signup.email)) return {error: 'email'};
  if (signup.smsConsent && !signup.phone) return {error: 'sms_phone'};
  if (signup.phone) {
    const digits = signup.phone.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15 || /[^\d\s().+-]/.test(signup.phone)) return {error: 'phone'};
  }
  return {signup};
}

function allowedOrigin(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
  return allowed.includes(origin) ? origin : '';
}

function reply(status, body, origin) {
  const headers = {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Vary': 'Origin'};
  if (origin) Object.assign(headers, {'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400'});
  return new Response(status === 204 ? null : JSON.stringify(body), {status, headers});
}

async function icontact(env, path, payload, fetchImpl) {
  const base = `https://app.icontact.com/icp/a/${env.ICONTACT_ACCOUNT_ID}/c/${env.ICONTACT_FOLDER_ID}`;
  const response = await fetchImpl(`${base}/${path}`, {
    method: 'POST',
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'API-Version': '2.2',
      'API-AppId': env.ICONTACT_APP_ID,
      'API-Username': env.ICONTACT_USERNAME,
      'API-Password': env.ICONTACT_PASSWORD,
    },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`iContact ${path} ${response.status}: ${JSON.stringify(data.errors || data).slice(0, 300)}`);
  return data;
}

const list = value => String(value || '').split(',').map(item => item.trim()).filter(Boolean);
async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Cloudflare Turnstile: the page gets a one-time token for a real browser; we check it here, so a script
// that posts straight to the Worker (with a forged Origin) can't send letters.
async function human(token, ip, env, fetchImpl) {
  token = String(token || '');
  if (!token || token.length > 2048) return false;
  try {
    const response = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({secret: env.TURNSTILE_SECRET, response: token, remoteip: ip || undefined}),
    });
    const data = await response.json();
    return data.success === true && (!data.action || data.action === 'letter');
  } catch (failure) {
    console.error(failure);
    return false;
  }
}

// One letter per email address, ever, and a daily cap, so the form can't be used to flood their inboxes.
// KV stores only a hash of each address and a count per day.
async function sendLetter(request, body, env, fetchImpl, origin) {
  const {letter, error} = validateLetter(body);
  if (error) return reply(400, {ok: false, error}, origin);
  const to = list(env.LETTER_TO);
  // Without KV there'd be no one-per-address rule or daily cap, so don't send at all.
  if (!to.length || !env.RESEND_API_KEY || !env.LETTER_FROM || !env.LETTERS || !env.TURNSTILE_SECRET) return reply(503, {ok: false, error: 'not_ready'}, origin);

  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (env.LETTER_LIMIT && !(await env.LETTER_LIMIT.limit({key: ip})).success) return reply(429, {ok: false, error: 'slow_down'}, origin);
  if (!(await human(body?.['cf-turnstile-response'], ip, env, fetchImpl))) return reply(403, {ok: false, error: 'human_check'}, origin);
  const sentKey = 'sent:' + await sha256(sameAddress(letter.email));
  const dayKey = 'day:' + new Date().toISOString().slice(0, 10);
  if (await env.LETTERS.get(sentKey)) return reply(409, {ok: false, error: 'already_sent'}, origin);
  // KV isn't atomic, so the cap is approximate under bursts; the per-IP limit keeps bursts small.
  if ((Number(await env.LETTERS.get(dayKey)) || 0) >= (Number(env.LETTER_DAILY_CAP) || 300)) return reply(429, {ok: false, error: 'daily_cap'}, origin);

  try {
    const response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {'Authorization': `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': sentKey},
      body: JSON.stringify(buildEmail(letter, {from: env.LETTER_FROM, to, bcc: list(env.LETTER_BCC)})),
    });
    const data = await response.json().catch(() => ({}));
    // Resend answers 409 when this address's idempotency key was already used (a double click, or KV lagging).
    if (response.status === 409) return reply(409, {ok: false, error: 'already_sent'}, origin);
    if (!response.ok) throw new Error(`Resend ${response.status}: ${JSON.stringify(data).slice(0, 300)}`);
  } catch (failure) {
    console.error(failure);
    return reply(502, {ok: false, error: 'upstream'}, origin);
  }
  // The letter is out; a bookkeeping failure mustn't make the writer think it wasn't.
  try {
    const today = Number(await env.LETTERS.get(dayKey)) || 0;
    const sentAt = new Date().toISOString();
    const record = {sentAt, firstName: letter.firstName, lastName: letter.lastName, email: letter.email, note: letter.note, updates: letter.updates};
    await Promise.all([
      env.LETTERS.put(sentKey, '1'),
      env.LETTERS.put(dayKey, String(today + 1), {expirationTtl: 3 * 86400}),
      // The record of every letter, downloadable at /letters.csv.
      env.LETTERS.put(`letter:${sentAt}:${sentKey.slice(5, 13)}`, JSON.stringify(record)),
    ]);
  } catch (failure) { console.error(failure); }
  // Only people who ticked "Keep me updated about the chapel" go on the chapel list in iContact.
  if (letter.updates && env.ICONTACT_CHAPEL_LIST_ID) {
    try {
      const added = await icontact(env, 'contacts', [{email: letter.email, firstName: letter.firstName, lastName: letter.lastName}], fetchImpl);
      const contactId = added.contacts?.[0]?.contactId;
      if (!contactId) throw new Error('iContact returned no contactId: ' + JSON.stringify(added).slice(0, 300));
      await icontact(env, 'subscriptions', [{contactId, listId: env.ICONTACT_CHAPEL_LIST_ID, status: 'normal'}], fetchImpl);
    } catch (failure) { console.error(failure); }
  }
  return reply(200, {ok: true}, origin);
}

// GET /letters.csv: every letter sent, for Joe and David. The browser asks for a password
// (any username; the password is the LETTERS_EXPORT_PASSWORD secret).
const csvCell = value => {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text; // stop spreadsheets running it as a formula
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
async function exportLetters(request, env) {
  const [scheme, encoded] = (request.headers.get('Authorization') || '').split(' ');
  let password = '';
  try { password = scheme === 'Basic' ? atob(encoded || '').split(':').slice(1).join(':') : ''; } catch {}
  const expected = env.LETTERS_EXPORT_PASSWORD || '';
  const [a, b] = await Promise.all([sha256('x' + password), sha256('x' + expected)]);
  if (!expected || !env.LETTERS || a !== b) {
    return new Response('Password required', {status: 401, headers: {'WWW-Authenticate': 'Basic realm="Chapel letters", charset="UTF-8"', 'Cache-Control': 'no-store'}});
  }
  const rows = [['Sent (UTC)', 'First name', 'Last name', 'Email', 'Keep me updated', 'Note']];
  let cursor;
  do {
    const page = await env.LETTERS.list({prefix: 'letter:', cursor});
    const values = await Promise.all(page.keys.map(key => env.LETTERS.get(key.name)));
    for (const value of values) {
      if (!value) continue;
      const r = JSON.parse(value);
      rows.push([r.sentAt, r.firstName, r.lastName, r.email, r.updates ? 'yes' : 'no', r.note]);
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  const csv = '\ufeff' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
  return new Response(csv, {headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="chapel-letters-${new Date().toISOString().slice(0, 10)}.csv"`,
    'Cache-Control': 'no-store',
  }});
}

export async function handle(request, env, fetchImpl = fetch) {
  const origin = allowedOrigin(request, env);
  const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
  if (path === '/letters.csv' && request.method === 'GET') return exportLetters(request, env);
  if (request.method === 'OPTIONS') return reply(origin ? 204 : 403, {}, origin);
  if (request.method !== 'POST') return reply(405, {ok: false, error: 'method'}, origin);
  if (!origin) return reply(403, {ok: false, error: 'origin'}, '');

  let body;
  try { body = await request.json(); } catch { return reply(400, {ok: false, error: 'json'}, origin); }
  // Bots fill every field, including the one people can't see. Pretend it worked.
  if (clean(body?.website, 200)) return reply(200, {ok: true}, origin);
  // Exact routes, so a mistyped letter URL can never fall through to a Stay informed signup.
  if (path === '/letter') return sendLetter(request, body, env, fetchImpl, origin);
  if (path !== '/') return reply(404, {ok: false, error: 'not_found'}, origin);

  const {signup, error} = validate(body);
  if (error) return reply(400, {ok: false, error}, origin);

  try {
    const contact = {email: signup.email, firstName: signup.firstName, lastName: signup.lastName};
    if (signup.phone) contact.phone = signup.phone;
    const added = await icontact(env, 'contacts', [contact], fetchImpl);
    const contactId = added.contacts?.[0]?.contactId;
    if (!contactId) throw new Error('iContact returned no contactId: ' + JSON.stringify(added).slice(0, 300));
    // Text-message consent is kept as its own list, so the subscription date records when it was given.
    const lists = [env.ICONTACT_LIST_ID, signup.smsConsent && env.ICONTACT_SMS_LIST_ID].filter(Boolean);
    await icontact(env, 'subscriptions', lists.map(listId => ({contactId, listId, status: 'normal'})), fetchImpl);
    return reply(200, {ok: true}, origin);
  } catch (failure) {
    console.error(failure);
    return reply(502, {ok: false, error: 'upstream'}, origin);
  }
}

export default {fetch: (request, env) => handle(request, env)};
