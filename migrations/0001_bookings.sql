-- Airspace bookings. The airspaces themselves are fixed data (src/data/nttr-ranges.json), named by `airspace`.
-- Two bookings of one airspace never overlap (checked on insert). Bookings made together share a `batch`: one Discord
-- post, one Cancel.
CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  batch TEXT NOT NULL,
  airspace TEXT NOT NULL,
  starts_at TEXT NOT NULL, -- ISO, UTC
  ends_at TEXT NOT NULL,
  user_id TEXT NOT NULL, -- Discord user ID
  user_name TEXT NOT NULL,
  callsign TEXT NOT NULL,
  notes TEXT,
  channel_id TEXT, -- the bot's post, when there is one
  message_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX bookings_airspace_time ON bookings (airspace, starts_at);
CREATE INDEX bookings_batch ON bookings (batch);
CREATE INDEX bookings_ends ON bookings (ends_at);
