-- One row per run on the phone; results come back into it
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,           -- what is being compared, e.g. "main" or "no wind"
  url TEXT NOT NULL,            -- a page on *.chill-flight.pages.dev with ?perf=test or ?perf=fly
  rest INTEGER NOT NULL DEFAULT 45, -- seconds to cool down before it
  state TEXT NOT NULL DEFAULT 'queued', -- queued, running, done, failed
  phone TEXT,                   -- iphone, android or mac; NULL: whichever asks first
  token TEXT,                   -- what the running page signs its result with
  loads INTEGER NOT NULL DEFAULT 0, -- more than one: the page crashed or reloaded
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started TEXT,
  finished TEXT,
  result TEXT,                  -- JSON
  picture TEXT                  -- a small JPEG data URL of the last frame
);
-- The phones ask for the next run every 10 seconds: without this, each time
-- reads every row, and the free plan limits rows read a day
CREATE INDEX IF NOT EXISTS runs_state ON runs (state, phone);
-- key: what the phone's link must carry; seen iphone, android or mac: when each last asked
CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT);
