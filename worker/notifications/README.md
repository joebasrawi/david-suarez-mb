# Website updates on this device

The homepage requests permission on a button click. It registers the root notification service worker, creates a Web Push subscription, and confirms enrollment with this separate Worker. Both signup controls share state. No email, phone, SMS consent, location or page history is submitted here.

Use Wrangler from this directory. The existing signup Worker in the parent directory is unrelated.

- Apply the schema with `wrangler d1 execute davidsuarezmb-device-updates --remote --file=schema.sql` and deploy with `wrangler deploy`.
- The public VAPID key is in `notifications.js`. Its private counterpart is already provisioned as the Worker secret `VAPID_PRIVATE_KEY`. Keep the pair stable. Changing keys requires residents to subscribe again.
- The only actions are POST /subscribe, /status and /unsubscribe. Each requires the full browser subscription in JSON. Endpoints and keys are sensitive. Never log or commit them.
- The daily cleanup deletes rows unconfirmed for a year. Browser-level permission revocation can happen while the site is closed. A future sender must also drop expired endpoints on 404/410 from the push service.
- This release does not send broadcasts. The receiver accepts a JSON object with a short `body` and an optional same-origin `url`. Any future publishing workflow must restrict sending to authorized staff and use the matching VAPID secret.

Run `node scripts/test-notifications.mjs` from the repository root for offline checks.
