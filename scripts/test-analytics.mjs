// Every published page loads Cloudflare Web Analytics exactly once.
import {runInNewContext} from 'node:vm';
import {pixelId, withMetaPixel} from './meta-pixel.mjs';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const root = new URL('../', import.meta.url);
const pages = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '*.html'], {cwd: root, encoding: 'utf8'}).split('\n').filter(f => f && (f.endsWith('index.html') || f === '404.html') && !f.startsWith('tmp/') && existsSync(new URL(f, root))); // new pages count, removed ones don't
assert.ok(pages.length > 20, 'found the published pages');
for (const page of pages) {
  const html = await readFile(new URL(page, root), 'utf8');
  const excluded = ['404.html', 'my-block/index.html', 'search/index.html', 'save-the-church/index.html'].includes(page);
  const meta = html.match(/connect\.facebook\.net\/en_US\/fbevents\.js/g) || [];
  assert.equal(meta.length, pixelId && !excluded ? 1 : 0, page + ': Meta Pixel coverage');
  if (meta.length) assert.ok(html.split('</head>')[0].includes(`('${pixelId}')`), page + ': correct pixel in head');
  if (page === 'privacy/index.html') assert.equal(html.includes('Meta’s ad preferences'), !!pixelId);
  const beacons = html.match(/static\.cloudflareinsights\.com\/beacon\.min\.js/g) || [];
  assert.equal(beacons.length, 1, `${page} loads the analytics beacon once`);
  assert.ok(html.includes('"token": "b9c3765864224c3a8eb5d020bfe7ef56"'), `${page} uses the site token`);
  assert.ok(html.indexOf('beacon.min.js') < html.indexOf('</head>'), `${page} has the beacon in <head>`);
  const tags = html.match(/googletagmanager\.com\/gtag\/js\?id=AW-17658496373/g) || [];
  assert.equal(tags.length, 1, `${page} loads the Google Ads tag once`);
  assert.ok(html.indexOf('<!--/google-tag-->') < html.indexOf('</head>'), `${page} has the Google tag in <head>`);
  assert.ok(html.includes('window.suarezTrack='), `${page} defines suarezTrack`);
}
// The inline tag script runs: sign-ups send hashed-ready user data, the event and (once a label is set) the conversion.
const home = await readFile(new URL('index.html', root), 'utf8');
const inline = home.match(/<!--google-tag--><script[^>]*><\/script><script>([\s\S]*?)<\/script><!--\/google-tag-->/)[1];
const calls = [], listeners = [];
const window = {dataLayer: []};
const document = {addEventListener: (type, fn) => listeners.push(fn)};
new Function('window', 'document', 'dataLayer', inline + ';window.gtag=gtag;')(window, document, window.dataLayer);
window.suarezTrack('sign_up', {email: ' Ana@Example.com ', phone: '(305) 555-0100', sms: true});
const pushed = window.dataLayer.map(args => [...args]);
assert.deepEqual(pushed.find(a => a[0] === 'set'), ['set', 'user_data', {email: 'ana@example.com', phone_number: '+13055550100'}]);
assert.ok(pushed.some(a => a[0] === 'event' && a[1] === 'sign_up'), 'sign_up event sent');
assert.ok(pushed.some(a => a[0] === 'config' && a[1] === 'G-9BK0VX8MFR'), 'Google Analytics configured');
assert.ok(pushed.some(a => a[0] === 'event' && a[1] === 'conversion' && a[2].send_to === 'AW-17658496373/dYybCNmF8MEdEPWKneRB'), 'sign-up conversion sent');
const click = href => listeners[0]({target: {closest: () => ({href})}});
click('https://apps.apple.com/us/app/miami-beach-gov/id883739690');
click('mailto:david@miamibeachfl.gov?subject=Hi');
assert.ok(window.dataLayer.some(a => a[1] === 'app_store_click'), 'app store tap tracked');
assert.ok(window.dataLayer.some(a => a[1] === 'contact_email_click' && a[2].link_url === 'mailto:david@miamibeachfl.gov'), 'contact email tracked');
assert.ok(home.includes("suarezTrack?.('sign_up'") || (await readFile(new URL('home.js', root), 'utf8')).includes("suarezTrack?.('sign_up'"), 'home.js reports sign-ups');
console.log(`Analytics beacon and Google tag on ${pages.length} pages.`);

// No network, user data or production ID needed to exercise the inline loader.
const testId = '123456789012345';
const page = '<head></head><body></body>';
const tagged = withMetaPixel(page, testId);
assert.equal(withMetaPixel(tagged, testId), tagged);
assert.equal(withMetaPixel(tagged, ''), page);
assert.throws(() => withMetaPixel(page, 'invalid'), /Invalid Meta Pixel ID/);
const loader = tagged.match(/<script>([\s\S]*?)<\/script>/)[1];
function runPixel(path, referrer = '', globalPrivacyControl = false) {
  const requests = [];
  const context = {
    URL, location: new URL(path, 'https://davidsuarezmb.com'), navigator: {globalPrivacyControl},
    window: {}, document: {referrer, createElement: () => ({}), head: {appendChild: s => requests.push(s.src)}}
  };
  runInNewContext(loader, context);
  runInNewContext(loader, context);
  return {requests, calls: Array.from(context.window.fbq?.queue || [], args => [...args])};
}
assert.deepEqual(runPixel('/?fbclid=test&utm_source=instagram'), {
  requests: ['https://connect.facebook.net/en_US/fbevents.js'],
  calls: [['set', 'autoConfig', false, testId], ['init', testId], ['track', 'PageView']]
});
for (const args of [['/search/?q=private'], ['/my-block/'], ['/save-the-church/'], ['/?email=private'],
                    ['/about/', 'https://davidsuarezmb.com/search/?q=private'], ['/', '', true], ['http://localhost/']]) {
  assert.deepEqual(runPixel(...args), {requests: [], calls: []});
}
console.log('Meta Pixel loader, exclusions, privacy notice and duplicate protection checked.');
