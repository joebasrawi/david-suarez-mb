const publicKey = 'BHEgT9-hihI6QFZm1uebcDdjb-Q1zpLjc_kx9gMx_PRlMcL9ASMFqzBzPxZrZHx3FpGalIUILQdaJ01QxDMkSwI';
const service = 'https://davidsuarezmb-device-updates.davidsuarezmb.workers.dev';

async function update(action, subscription) {
  const response = await fetch(service + '/' + action, {
    method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(subscription.toJSON()), signal: AbortSignal.timeout(12000)
  });
  if (action === 'status' && response.status === 404) return false;
  if (response.status !== 204) throw new Error('Subscription service unavailable');
  return true;
}

export function initNotifications() {
  const panels = document.querySelectorAll('.device-updates');
  if (!panels.length) return;
  let busy = false;
  let action;
  let subscription;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;

  function show(message, label, handler) {
    action = handler;
    for (const panel of panels) {
      const button = panel.querySelector('button');
      button.hidden = !label;
      button.disabled = !handler;
      if (label) button.textContent = label;
      panel.querySelector('[role=status]').textContent = message;
    }
  }

  const off = (message = 'No email or phone number needed.') => show(message, 'Turn on notifications', enable);
  const on = () => show('Notifications are on.', 'Turn off notifications', disable);
  const blocked = () => show('Notifications are blocked. Allow them in your browser or device settings, then come back here.');

  async function check() {
    if (busy) return;
    if (ios && !installed) {
      show('In Safari, tap Share, then Add to Home Screen. Open the saved site and choose Stay informed.');
      return;
    }
    if (!window.isSecureContext || !window.Notification || !window.PushManager || !navigator.serviceWorker) {
      show('This browser can’t receive website notifications. You can still sign up by email.');
      return;
    }
    if (Notification.permission === 'denied') return blocked();
    if (Notification.permission !== 'granted') return off();
    busy = true;
    if (!action) show('Checking notifications…', 'Turn on notifications');
    try {
      const registration = await navigator.serviceWorker.getRegistration('/');
      subscription = await registration?.pushManager.getSubscription();
      if (subscription && await update('status', subscription)) on();
      else off();
    } catch {
      show('Couldn’t check notifications. Check your connection and try again.', 'Try again', check);
    } finally { busy = false; }
  }

  async function enable() {
    busy = true;
    show('Waiting for permission…', 'Turn on notifications');
    try {
      // Keep the native prompt in the click handler, before any network work.
      const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (permission === 'denied') return blocked();
      if (permission !== 'granted') return off('Notifications are still off.');
      show('Turning on notifications…', 'Turn on notifications');
      await navigator.serviceWorker.register('/notifications-sw.js');
      // A service worker that fails during activation leaves ready pending.
      let timer;
      const timeout = new Promise((_, reject) => { timer = setTimeout(reject, 12000); });
      const registration = await Promise.race([navigator.serviceWorker.ready, timeout]).finally(() => clearTimeout(timer));
      subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        const applicationServerKey = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
        subscription = await registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey});
      }
      await update('subscribe', subscription);
      on();
    } catch {
      if (Notification.permission === 'denied') blocked();
      else off('Couldn’t turn on notifications. Check your connection and try again.');
    } finally { busy = false; }
  }

  async function disable() {
    busy = true;
    show('Turning off notifications…', 'Turn off notifications');
    try {
      await update('unsubscribe', subscription);
      // The server has stopped delivery even if the browser already revoked its endpoint.
      await subscription.unsubscribe().catch(() => {});
      subscription = null;
      off('Notifications are off. You can also remove permission in your browser settings.');
    } catch {
      show('Couldn’t turn off notifications. Try again or block them in your settings.', 'Turn off notifications', disable);
    } finally { busy = false; }
  }

  for (const panel of panels) {
    panel.hidden = false;
    panel.querySelector('button').addEventListener('click', () => {
      if (!busy) action?.();
    });
  }
  check();
  window.addEventListener('focus', check);
  window.addEventListener('pageshow', event => { if (event.persisted) check(); });
}
