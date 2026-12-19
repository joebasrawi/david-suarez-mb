import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createECDH, randomBytes} from 'node:crypto';
import vm from 'node:vm';
import worker from '../worker/notifications/index.js';
import {spanish} from '../locales/es.js';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');
const source = await read('notifications.js');
const origin = 'https://davidsuarezmb.com';
const manifest = JSON.parse(await read('site.webmanifest'));
assert.equal(manifest.display, 'standalone');
assert.ok((await read('index.html')).includes('rel="manifest" href="site.webmanifest"'));
for (const [, message] of source.matchAll(/'([A-Z][^'\n]+)'/g)) {
  if (message.includes(' ') && message !== 'Subscription service unavailable') assert.ok(spanish[message], message);
}

// Simulate two controls sharing the same browser. No real permission or delivery.
const actions = [], listeners = {};
let answer = 'default', prompts = 0, saved = false, fail = false, subscription;
const registration = {pushManager: {
  getSubscription: async () => subscription,
  async subscribe(options) {
    assert.ok(options.userVisibleOnly);
    assert.equal(options.applicationServerKey.length, 65);
    return subscription = {
      toJSON: () => ({endpoint: 'test'}),
      async unsubscribe() { subscription = null; return true; }
    };
  }
}};
const panels = [0, 1].map(() => {
  const button = {addEventListener(_, handler) { this.click = handler; }};
  const status = {};
  return {button, status, querySelector: selector => selector === 'button' ? button : status};
});
const Notification = {permission:'default', async requestPermission() {
  prompts++;
  return this.permission = answer;
}};
const context = vm.createContext({
  window: {isSecureContext:true, PushManager:{}, Notification, addEventListener(type, fn) { listeners[type] = fn; }},
  document: {querySelectorAll: () => panels},
  matchMedia: () => ({matches:false}), navigator: {serviceWorker: {
    getRegistration: async () => registration, register: async () => registration, ready: Promise.resolve(registration)
  }},
  Notification, atob, setTimeout, clearTimeout, AbortSignal,
  async fetch(url, options) {
    assert.equal(options.credentials, 'omit');
    const action = new URL(url).pathname;
    actions.push(action);
    if (fail) return {status:503};
    if (action === '/subscribe') saved = true;
    if (action === '/unsubscribe') saved = false;
    return {status:action === '/status' && !saved ? 404 : 204};
  }
});
vm.runInContext(source.replace('export function', 'function') + '\ninitNotifications();', context);
const click = async i => { panels[i].button.click(); await new Promise(resolve => setImmediate(resolve)); };
assert.equal(prompts, 0);
assert.deepEqual(actions, []);
await click(1);
assert.equal(prompts, 1);
assert.match(panels[0].status.textContent, /still off/);
answer = 'denied';
await click(0);
assert.ok(panels.every(panel => panel.button.hidden));
assert.deepEqual(actions, []);
Notification.permission = 'default';
await listeners.focus();
answer = 'granted';
fail = true;
await click(0);
assert.match(panels[1].status.textContent, /Couldn’t turn on/);
fail = false;
await click(1);
assert.equal(prompts, 3);
assert.ok(panels.every(panel => panel.button.textContent === 'Turn off notifications'));
await listeners.focus();
assert.deepEqual(actions, ['/subscribe', '/subscribe', '/status']);
fail = true;
await click(1);
assert.ok(saved && subscription);
fail = false;
await click(0);
assert.ok(!saved && !subscription);
assert.ok(panels.every(panel => panel.button.textContent === 'Turn on notifications'));
await listeners.focus();
assert.equal(actions.at(-1), '/unsubscribe', 'permission alone never re-enrolls a browser');

// The public Worker accepts only browser-shaped subscriptions on known push services.
const key = createECDH('prime256v1');
const keys = {p256dh:key.generateKeys().toString('base64url'), auth:randomBytes(16).toString('base64url')};
const sub = {endpoint:'https://web.push.apple.com/example', keys};
const env = {
  REQUEST_LIMIT:{limit:async () => ({success:true})},
  DB:{prepare:() => ({bind(...args) {
    assert.deepEqual(args, [sub.endpoint,keys.auth,keys.p256dh]);
    return {run:async () => ({meta:{changes:1}}), first:async () => null};
  }})}
};
async function request(body, path='/subscribe', site=origin) {
  const text = JSON.stringify(body);
  return worker.fetch(new Request('https://example.com' + path, {method:'POST', body:text,
    headers:{Origin:site,'Content-Type':'application/json','Content-Length':String(text.length)}}), env);
}
assert.equal((await request(sub, '/subscribe', 'https://example.com')).status, 403);
assert.equal((await request(sub, '/send')).status, 404);
for (const endpoint of ['https://example.com/x','https://web.push.apple.com.example.com/x','http://fcm.googleapis.com/x']) {
  assert.equal((await request({endpoint,keys})).status, 400);
}
assert.equal((await request({...sub,keys:{...keys,auth:''}})).status, 400);
assert.equal((await request(sub)).status, 204);
assert.equal((await request(sub, '/status')).status, 404);
assert.equal((await request(sub, '/unsubscribe')).status, 204);
env.REQUEST_LIMIT.limit = async () => ({success:false});
assert.equal((await request(sub)).status, 429);

// A push cannot send a notification click off-site.
const events = {};
let shown, opened;
vm.runInNewContext(await read('notifications-sw.js'), {URL, self:{
  location:{origin}, addEventListener(name, fn) {events[name] = fn;},
  clients:{openWindow(url) {opened = url;}},
  registration:{showNotification(_, options) {shown = options;}}
}});
assert.deepEqual(Object.keys(events), ['push','notificationclick']);
for (const url of ['https://example.com/', '/news/']) {
  events.push({data:{json:() => ({body:'Update', url})},waitUntil() {}});
  events.notificationclick({notification:{...shown,close() {}},waitUntil() {}});
  assert.equal(opened, origin + (url === '/news/' ? url : '/'));
}
console.log('Device notification permission, enrollment, opt-out and delivery checks passed.');
