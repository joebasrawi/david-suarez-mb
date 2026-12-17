// Public Meta Events Manager dataset ID. An empty value disables the integration.
export const pixelId = '123788220589286';

export const pixelNotice = pixelId ? '<p>We use the Meta Pixel to measure which Facebook and Instagram ads lead to visits. Meta receives the page URL, referring page, IP address and browser information. Meta may use cookies to match visits to your account and personalize ads. You can manage these settings in <a href="https://www.facebook.com/adpreferences/" target="_blank" rel="noreferrer">Meta’s ad preferences</a>.</p>' : '';

function startPixel(id) {
  if (window.fbq || navigator.globalPrivacyControl) return;
  if (!['davidsuarezmb.com', 'www.davidsuarezmb.com'].includes(location.hostname)) return;

  // The pixel includes the URL and referrer. Avoid private lookups and letter activity.
  function restricted(url) {
    return /^\/(search|my-block|save-the-church)(\/|$)/i.test(url.pathname)
      || [...url.searchParams.keys()].some(key => !/^(utm_(source|medium|campaign|id|term|content)|fbclid|gclid|lang|signup)$/i.test(key));
  }
  if (restricted(new URL(location.href)) || (document.referrer && restricted(new URL(document.referrer)))) return;

  function fbq() {
    if (fbq.callMethod) fbq.callMethod.apply(fbq, arguments);
    else fbq.queue.push(arguments);
  }
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = '2.0';
  fbq.queue = [];
  window.fbq = window._fbq = fbq;
  fbq('set', 'autoConfig', false, id);
  fbq('init', id);
  fbq('track', 'PageView');
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://connect.facebook.net/en_US/fbevents.js';
  document.head.appendChild(script);
}

export function withMetaPixel(html, id = pixelId) {
  const clean = html.replace(/<!--meta-pixel-->[\s\S]*?<!--\/meta-pixel-->/g, '');
  if (!id || /data-page="(?:not-found|my-block|search|save-the-church)"/.test(clean)) return clean;
  if (!/^\d{10,20}$/.test(id)) throw new Error('Invalid Meta Pixel ID');
  const tag = `<!--meta-pixel--><script>(${startPixel})('${id}');</script><!--/meta-pixel-->`;
  return clean.replace('</head>', () => tag + '</head>');
}
