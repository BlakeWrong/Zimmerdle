import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type DB = Database.Database;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS movies (
  id INTEGER PRIMARY KEY,            -- TMDB id
  title TEXT NOT NULL,
  year INTEGER,
  poster_path TEXT
);
CREATE TABLE IF NOT EXISTS tracks (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,         -- relative to MUSIC_DIR
  title TEXT NOT NULL,
  artist TEXT,
  album TEXT,
  duration REAL NOT NULL,
  mtime INTEGER NOT NULL,
  missing INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS clips (
  id INTEGER PRIMARY KEY,
  track_id INTEGER NOT NULL REFERENCES tracks(id),
  movie_id INTEGER NOT NULL REFERENCES movies(id),
  start_s REAL NOT NULL,
  end_s REAL NOT NULL,
  file TEXT NOT NULL UNIQUE,         -- random name, so it can't reveal the answer
  enabled INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL DEFAULT '',     -- the curator's label; never sent to players
  CHECK (end_s > start_s)
);
CREATE TABLE IF NOT EXISTS schedule (
  date TEXT PRIMARY KEY,             -- YYYY-MM-DD in the game's time zone
  clip_id INTEGER NOT NULL REFERENCES clips(id),
  source TEXT NOT NULL CHECK (source IN ('manual', 'auto'))
);
CREATE TABLE IF NOT EXISTS wanted (
  id INTEGER PRIMARY KEY,
  movie_id INTEGER NOT NULL REFERENCES movies(id),
  title TEXT NOT NULL,
  artist TEXT,
  album TEXT,
  duration REAL,
  url TEXT,                          -- store page
  requested_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  track_id INTEGER REFERENCES tracks(id), -- set once the file has arrived
  import_id TEXT,                    -- Music Grabber's id for the batch it was requested in
  import_line INTEGER,               -- its place in that batch, from 0
  UNIQUE (movie_id, title, album)
);
CREATE INDEX IF NOT EXISTS schedule_clip ON schedule(clip_id);
`;

export function openDb(file: string): DB {
	if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
	const db = new Database(file);
	db.pragma('journal_mode = WAL');
	db.pragma('foreign_keys = ON');
	db.exec(SCHEMA);
	// Databases made before clips had names
	const columns = db.pragma('table_info(clips)') as { name: string }[];
	if (!columns.some((c) => c.name === 'name'))
		db.exec("ALTER TABLE clips ADD COLUMN name TEXT NOT NULL DEFAULT ''");
	// Databases made before downloads were tracked
	if (!(db.pragma('table_info(wanted)') as { name: string }[]).some((c) => c.name === 'import_id'))
		db.exec('ALTER TABLE wanted ADD COLUMN import_id TEXT; ALTER TABLE wanted ADD COLUMN import_line INTEGER');
	return db;
}
