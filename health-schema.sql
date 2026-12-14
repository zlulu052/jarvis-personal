CREATE TABLE IF NOT EXISTS health_rows (
 id TEXT PRIMARY KEY NOT NULL,
 day TEXT NOT NULL,
 kind TEXT NOT NULL CHECK (kind IN ('sleep','metric','workout')),
 value TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS health_rows_day ON health_rows(day);
