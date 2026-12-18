CREATE TABLE IF NOT EXISTS devices (
  endpoint TEXT PRIMARY KEY NOT NULL,
  auth TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  enrolled INTEGER NOT NULL DEFAULT (unixepoch()),
  last_confirmed INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS devices_last_confirmed ON devices(last_confirmed);
