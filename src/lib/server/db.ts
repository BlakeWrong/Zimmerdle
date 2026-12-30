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
  missing INTEGER NOT NULL DEFAULT 0,
  movie_id INTEGER REFERENCES movies(id), -- main movie, when one was chosen for the whole song
  shown_title TEXT,                  -- what players see, once a clip was saved; rescans leave these alone
  shown_artist TEXT,                 -- '' for nobody
  version_of INTEGER REFERENCES tracks(id), -- the song this file belonged to before another version replaced it
  version_job TEXT                   -- Music Grabber's id for a version that will replace this file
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
  cut_from TEXT,                     -- path of the file it was cut from, '' if that was overwritten; NULL means the song's own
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
  job_id TEXT,                       -- Music Grabber's id for a version picked by hand, used in place of the batch
  chosen INTEGER NOT NULL DEFAULT 0, -- the file was picked by hand, so don't second-guess it
  UNIQUE (movie_id, title, album)
);
-- Other movies a song is in, besides the one set on each clip
CREATE TABLE IF NOT EXISTS track_movies (
  track_id INTEGER NOT NULL REFERENCES tracks(id),
  movie_id INTEGER NOT NULL REFERENCES movies(id),
  PRIMARY KEY (track_id, movie_id)
);
-- Suggested movies the curator turned down
CREATE TABLE IF NOT EXISTS track_not_movies (
  track_id INTEGER NOT NULL REFERENCES tracks(id),
  movie_id INTEGER NOT NULL,         -- TMDB id; not kept in movies
  PRIMARY KEY (track_id, movie_id)
);
-- Each day that's over, as it was played
CREATE TABLE IF NOT EXISTS past_days (
  date TEXT PRIMARY KEY,
  clip_id INTEGER NOT NULL REFERENCES clips(id),
  movie_id INTEGER NOT NULL REFERENCES movies(id), -- the main movie then
  file TEXT NOT NULL                 -- the cut it used; a re-cut clip gets a new file
);
CREATE TABLE IF NOT EXISTS past_answers (
  date TEXT NOT NULL REFERENCES past_days(date),
  movie_id INTEGER NOT NULL REFERENCES movies(id),
  PRIMARY KEY (date, movie_id)
);
-- Every movie that is a right answer for a clip
CREATE VIEW IF NOT EXISTS clip_answers AS
  SELECT id AS clip_id, movie_id FROM clips
  UNION SELECT c.id, tm.movie_id FROM clips c JOIN track_movies tm ON tm.track_id = c.track_id;
CREATE INDEX IF NOT EXISTS schedule_clip ON schedule(clip_id);
-- Groups of movies. Guessing one from the song's group is a near miss.
CREATE TABLE IF NOT EXISTS franchises (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  tmdb_id INTEGER UNIQUE,            -- its collection on TMDB; NULL when made by hand
  checked_at TEXT                    -- when it was last filled in from there
);
CREATE TABLE IF NOT EXISTS franchise_movies (
  franchise_id INTEGER NOT NULL REFERENCES franchises(id),
  movie_id INTEGER NOT NULL REFERENCES movies(id),
  removed INTEGER NOT NULL DEFAULT 0, -- taken out by hand; kept so an update doesn't add it again
  PRIMARY KEY (franchise_id, movie_id)
);
-- A song's groups when they're chosen by hand (tracks.franchise_manual)
CREATE TABLE IF NOT EXISTS track_franchises (
  track_id INTEGER NOT NULL REFERENCES tracks(id),
  franchise_id INTEGER NOT NULL REFERENCES franchises(id),
  PRIMARY KEY (track_id, franchise_id)
);
-- Everyone's games. A player is a random id kept in one browser.
CREATE TABLE IF NOT EXISTS plays (
  player TEXT NOT NULL,
  date TEXT NOT NULL,
  late INTEGER NOT NULL,             -- played after its own day
  tries INTEGER NOT NULL,            -- so far
  won INTEGER,                       -- NULL while unfinished
  PRIMARY KEY (player, date)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS plays_date ON plays(date);
CREATE TABLE IF NOT EXISTS guesses (
  player TEXT NOT NULL,
  date TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('right', 'close', 'wrong', 'skip')),
  movie_id INTEGER,                  -- TMDB id; NULL for a skip, or a game from before these were kept
  PRIMARY KEY (player, date, attempt)
) WITHOUT ROWID;
-- Names of guessed movies that aren't in movies
CREATE TABLE IF NOT EXISTS guessed_movies (
  id INTEGER PRIMARY KEY,
  title TEXT,                        -- NULL when there's no such movie
  year INTEGER
);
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
	// Databases made before a download could be picked by hand
	if (!(db.pragma('table_info(wanted)') as { name: string }[]).some((c) => c.name === 'job_id'))
		db.exec('ALTER TABLE wanted ADD COLUMN job_id TEXT; ALTER TABLE wanted ADD COLUMN chosen INTEGER NOT NULL DEFAULT 0');
	// Databases made before a song could have a main movie
	if (!(db.pragma('table_info(tracks)') as { name: string }[]).some((c) => c.name === 'movie_id'))
		db.exec('ALTER TABLE tracks ADD COLUMN movie_id INTEGER REFERENCES movies(id)');
	// Databases made before the names players see could be set
	if (!(db.pragma('table_info(tracks)') as { name: string }[]).some((c) => c.name === 'shown_title'))
		db.exec('ALTER TABLE tracks ADD COLUMN shown_title TEXT; ALTER TABLE tracks ADD COLUMN shown_artist TEXT');
	// Databases made before a song could change to another file
	if (!(db.pragma('table_info(tracks)') as { name: string }[]).some((c) => c.name === 'version_of'))
		db.exec('ALTER TABLE tracks ADD COLUMN version_of INTEGER REFERENCES tracks(id); ALTER TABLE tracks ADD COLUMN version_job TEXT; ALTER TABLE clips ADD COLUMN cut_from TEXT');
	// What to call each song: as set, or else as requested, or else as the file is tagged
	db.exec(`CREATE VIEW IF NOT EXISTS song_names AS
		SELECT t.id AS track_id, COALESCE(t.shown_title, w.title, t.title) AS title, COALESCE(t.shown_artist, w.artist, t.artist) AS artist
		FROM tracks t LEFT JOIN wanted w ON w.id = (SELECT MIN(id) FROM wanted WHERE track_id = t.id)`);
	// Databases made before franchises
	if (!(db.pragma('table_info(tracks)') as { name: string }[]).some((c) => c.name === 'franchise_manual'))
		db.exec('ALTER TABLE tracks ADD COLUMN franchise_manual INTEGER NOT NULL DEFAULT 0; ALTER TABLE movies ADD COLUMN collection_id INTEGER; ALTER TABLE movies ADD COLUMN checked_at TEXT');
	// The movies each song is in; before it has a clip, the one it's expected to be for
	db.exec(`CREATE VIEW IF NOT EXISTS song_movies AS
		SELECT track_id, movie_id FROM clips UNION SELECT track_id, movie_id FROM track_movies
		UNION SELECT t.id, COALESCE(t.movie_id, w.movie_id) FROM tracks t LEFT JOIN wanted w ON w.id = (SELECT MIN(id) FROM wanted WHERE track_id = t.id)
			WHERE COALESCE(t.movie_id, w.movie_id) IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clips WHERE track_id = t.id);
		CREATE VIEW IF NOT EXISTS song_franchises AS
		SELECT tf.track_id, tf.franchise_id FROM track_franchises tf JOIN tracks t ON t.id = tf.track_id WHERE t.franchise_manual = 1
		UNION SELECT s.track_id, f.id FROM song_movies s JOIN tracks t ON t.id = s.track_id JOIN movies m ON m.id = s.movie_id
			JOIN franchises f ON f.tmdb_id = m.collection_id WHERE t.franchise_manual = 0`);
	return db;
}
