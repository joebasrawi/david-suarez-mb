// Only the browser holding the complete subscription can check or remove it.
// Never log request bodies or expose a list of subscribers.
const origins = new Set(['https://davidsuarezmb.com', 'https://www.davidsuarezmb.com']);

async function validSubscription({endpoint, keys} = {}) {
  if (typeof endpoint !== 'string' || endpoint.length > 2048 ||
      typeof keys?.auth !== 'string' || !/^[\w-]{22}$/.test(keys.auth) ||
      typeof keys.p256dh !== 'string' || !/^[\w-]{87}$/.test(keys.p256dh)) return false;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        url.hash || url.pathname === '/' || url.href !== endpoint) return false;
    const host = url.hostname;
    if (!['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(host)
        && !host.endsWith('.notify.windows.com') && !host.endsWith('.push.apple.com')) return false;
    const raw = Uint8Array.from(atob(keys.p256dh.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    await crypto.subtle.importKey('raw', raw, {name: 'ECDH', namedCurve: 'P-256'}, false, []);
    return true;
  } catch { return false; }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (!origins.has(origin)) return new Response(null, {status: 403});
    const headers = {
      'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Cache-Control': 'no-store',
      'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type'
    };
    const reply = status => new Response(null, {status, headers});
    const path = new URL(request.url).pathname;
    if (!['/subscribe', '/status', '/unsubscribe'].includes(path)) return reply(404);
    if (request.method === 'OPTIONS') return reply(204);
    if (request.method !== 'POST') return reply(405);
    if (request.headers.get('Content-Type') !== 'application/json') return reply(415);
    const size = Number(request.headers.get('Content-Length'));
    if (!size || size > 4096 || request.headers.has('Content-Encoding')) return reply(413);
    const {success} = await env.REQUEST_LIMIT.limit({key: request.headers.get('CF-Connecting-IP') || 'local'});
    if (!success) return reply(429);
    const sub = await request.json().catch(() => null);
    if (!sub || !await validSubscription(sub)) return reply(400);
    const args = [sub.endpoint, sub.keys.auth, sub.keys.p256dh];
    try {
      if (path === '/unsubscribe') {
        await env.DB.prepare('DELETE FROM devices WHERE endpoint=? AND auth=? AND p256dh=?').bind(...args).run();
        return reply(204);
      }
      if (path === '/status') {
        const row = await env.DB.prepare('SELECT last_confirmed FROM devices WHERE endpoint=? AND auth=? AND p256dh=?').bind(...args).first();
        if (!row) return reply(404);
        if (row.last_confirmed < Date.now()/1000 - 86400) {
          await env.DB.prepare('UPDATE devices SET last_confirmed=unixepoch() WHERE endpoint=? AND auth=? AND p256dh=?').bind(...args).run();
        }
        return reply(204);
      }
      const result = await env.DB.prepare(`INSERT INTO devices (endpoint, auth, p256dh) VALUES (?, ?, ?)
        ON CONFLICT(endpoint) DO UPDATE SET last_confirmed=unixepoch()
        WHERE auth=excluded.auth AND p256dh=excluded.p256dh`).bind(...args).run();
      return reply(result.meta.changes ? 204 : 409);
    } catch { return reply(503); }
  },
  async scheduled(event, env) {
    await env.DB.prepare('DELETE FROM devices WHERE last_confirmed < unixepoch() - 365*86400').run();
  }
};
