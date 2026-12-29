import type { DB } from './db';
import { saveMovie, type Movie } from './movies';

// A franchise is a group of movies. Guessing one that isn't an answer, but is in a franchise the song belongs to, is a near miss.
// TMDB's collections are filled in on their own. The curator can change those, make others, and choose which a song belongs to.

export interface Franchise { id: number; name: string; /** Kept up to date from TMDB. */ auto: boolean; /** How many songs belong to it. */ songs: number; movies: Movie[] }
export interface SongFranchises { /** Chosen by hand, rather than from the movies the song is in. */ manual: boolean; groups: Franchise[]; all: { id: number; name: string; movies: number }[] }

/** Whether a movie is in a franchise the song belongs to. */
export const isNear = (db: DB, trackId: number, movieId: unknown): boolean =>
	typeof movieId === 'number' && !!db.prepare(
		`SELECT 1 FROM song_franchises s JOIN franchise_movies f ON f.franchise_id = s.franchise_id
		 WHERE s.track_id = ? AND f.movie_id = ? AND f.removed = 0`
	).get(trackId, movieId);

export function songFranchises(db: DB, trackId: number): SongFranchises | null {
	const manual = db.prepare('SELECT franchise_manual FROM tracks WHERE id = ?').pluck().get(trackId);
	if (manual === undefined) return null;
	const groups = db.prepare(
		`SELECT f.id, f.name, f.tmdb_id IS NOT NULL AS auto, (SELECT COUNT(*) FROM song_franchises WHERE franchise_id = f.id) AS songs
		 FROM song_franchises s JOIN franchises f ON f.id = s.franchise_id WHERE s.track_id = ? ORDER BY f.name`
	).all(trackId) as { id: number; name: string; auto: number; songs: number }[];
	const movies = db.prepare(
		`SELECT m.id, m.title, m.year, m.poster_path FROM franchise_movies f JOIN movies m ON m.id = f.movie_id
		 WHERE f.franchise_id = ? AND f.removed = 0 ORDER BY m.year IS NULL, m.year, m.title`
	);
	return {
		manual: !!manual,
		groups: groups.map((g) => ({ ...g, auto: !!g.auto, movies: movies.all(g.id) as Movie[] })),
		all: db.prepare(
			`SELECT id, name, (SELECT COUNT(*) FROM franchise_movies WHERE franchise_id = f.id AND removed = 0) AS movies FROM franchises f ORDER BY name COLLATE NOCASE`
		).all() as SongFranchises['all']
	};
}

/** Chooses a song's franchises by hand. Null goes back to the ones its movies are in. */
export const setSongFranchises = (db: DB, trackId: number, ids: number[] | null) =>
	db.transaction(() => {
		db.prepare('UPDATE tracks SET franchise_manual = ? WHERE id = ?').run(ids ? 1 : 0, trackId);
		db.prepare('DELETE FROM track_franchises WHERE track_id = ?').run(trackId);
		for (const id of ids ?? []) db.prepare('INSERT OR IGNORE INTO track_franchises (track_id, franchise_id) SELECT ?, id FROM franchises WHERE id = ?').run(trackId, id);
	}).immediate();

/** "The Avengers Collection" and "avengers" are the same. */
const plainName = (name: string) => name.toLowerCase().replace(/^the\s+|\s+(collection|franchise|series|saga)$/g, '').replace(/[^\p{L}\p{N}]+/gu, '');

/** Another franchise that goes by this name. */
export const sameName = (db: DB, name: string, except = 0) =>
	(db.prepare('SELECT id, name, tmdb_id FROM franchises WHERE id <> ? ORDER BY id').all(except) as { id: number; name: string; tmdb_id: number | null }[])
		.find((f) => plainName(f.name) === plainName(name));

/** Adds a franchise to the song's, which makes them chosen by hand. */
export const addSongFranchise = (db: DB, trackId: number, id: number) =>
	setSongFranchises(db, trackId, [...(db.prepare('SELECT franchise_id FROM song_franchises WHERE track_id = ?').pluck().all(trackId) as number[]), id]);

/** Makes a franchise and adds it to the song's. */
export const createFranchise = (db: DB, name: string, trackId: number): number =>
	db.transaction(() => {
		const id = Number(db.prepare('INSERT INTO franchises (name) VALUES (?)').run(name).lastInsertRowid);
		addSongFranchise(db, trackId, id);
		return id;
	}).immediate();

export const addToFranchise = (db: DB, id: number, movie: Movie) =>
	db.transaction(() => {
		saveMovie(db, movie);
		db.prepare('INSERT INTO franchise_movies (franchise_id, movie_id) VALUES (?, ?) ON CONFLICT DO UPDATE SET removed = 0').run(id, movie.id);
	})();

/** Remembered rather than deleted, so an update from TMDB doesn't bring it back. */
export const removeFromFranchise = (db: DB, id: number, movieId: number) =>
	db.prepare('UPDATE franchise_movies SET removed = 1 WHERE franchise_id = ? AND movie_id = ?').run(id, movieId);

/** Only ones made by hand; the others would come back. */
export const deleteFranchise = (db: DB, id: number): boolean =>
	db.transaction(() => {
		if (!db.prepare('SELECT 1 FROM franchises WHERE id = ? AND tmdb_id IS NULL').get(id)) return false;
		// A song that had only this one goes back to automatic.
		db.prepare(`UPDATE tracks SET franchise_manual = 0 WHERE id IN (SELECT track_id FROM track_franchises WHERE franchise_id = @id)
			AND id NOT IN (SELECT track_id FROM track_franchises WHERE franchise_id <> @id)`).run({ id });
		db.prepare('DELETE FROM track_franchises WHERE franchise_id = ?').run(id);
		db.prepare('DELETE FROM franchise_movies WHERE franchise_id = ?').run(id);
		db.prepare('DELETE FROM franchises WHERE id = ?').run(id);
		return true;
	}).immediate();

const STALE = "strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 days')";
const NOW = "strftime('%Y-%m-%dT%H:%M:%SZ', 'now')";

type Part = { id: number; title: string; release_date?: string; poster_path: string | null };
interface Collection { id: number; name: string }

async function tmdb(path: string, apiKey: string, fetcher: typeof fetch, query: Record<string, string> = {}): Promise<any> {
	const res = await fetcher(`https://api.themoviedb.org/3/${path}?${new URLSearchParams({ ...query, api_key: apiKey })}`, { signal: AbortSignal.timeout(8000) });
	if (res.status === 404) return null; // TMDB dropped it
	if (!res.ok) throw new Error(`TMDB lookup failed (${res.status})`);
	return res.json();
}

/** Brings in a collection from TMDB, or its new sequels. Gives the franchise's id. */
export async function fillFranchise(db: DB, collection: Collection, apiKey: string, fetcher = fetch): Promise<number> {
	const { parts = [] } = ((await tmdb(`collection/${collection.id}`, apiKey, fetcher)) ?? {}) as { parts?: Part[] };
	return db.transaction(() => {
		const name = collection.name.replace(/\s+collection$/i, '');
		const known = db.prepare('SELECT id FROM franchises WHERE tmdb_id = ?').pluck();
		let id = known.get(collection.id) as number | undefined;
		let chosen = false;
		if (!id) {
			// One made by hand under the same name becomes this one, and keeps the movies it was given.
			const made = sameName(db, name);
			if (made && made.tmdb_id === null) {
				id = made.id;
				chosen = !!db.prepare('SELECT 1 FROM franchise_movies WHERE franchise_id = ?').get(id);
				db.prepare('UPDATE franchises SET tmdb_id = ? WHERE id = ?').run(collection.id, id);
			} else id = Number(db.prepare('INSERT INTO franchises (name, tmdb_id) VALUES (?, ?)').run(name, collection.id).lastInsertRowid);
		}
		for (const p of parts) {
			if (!p.title) continue;
			saveMovie(db, { id: p.id, title: p.title, year: p.release_date ? Number(p.release_date.slice(0, 4)) : null, poster_path: p.poster_path });
			db.prepare('INSERT OR IGNORE INTO franchise_movies (franchise_id, movie_id, removed) VALUES (?, ?, ?)').run(id, p.id, chosen ? 1 : 0);
		}
		db.prepare(`UPDATE franchises SET checked_at = ${NOW} WHERE id = ?`).run(id);
		return id;
	}).immediate();
}

/** Collections on TMDB that aren't franchises here yet. */
export async function searchFranchises(db: DB, query: string, apiKey: string, fetcher = fetch): Promise<Collection[]> {
	const { results = [] } = ((await tmdb('search/collection', apiKey, fetcher, { query })) ?? {}) as { results?: Collection[] };
	const known = db.prepare('SELECT 1 FROM franchises WHERE tmdb_id = ?');
	return results.filter((c) => !known.get(c.id)).slice(0, 8).map((c) => ({ id: c.id, name: c.name.replace(/\s+collection$/i, '') }));
}

/** Looks up the franchises of movies that songs are in: ones never looked up, and ones due for another look, since sequels come out. */
export async function findFranchises(db: DB, apiKey: string, { movie, song, limit = 20, fetcher = fetch }: { /** Just this movie. */ movie?: number; /** Just this song's. */ song?: number; limit?: number; fetcher?: typeof fetch } = {}): Promise<void> {
	if (!apiKey) return;
	const due = `(checked_at IS NULL OR checked_at < ${STALE})`;
	const ids = (movie ? db.prepare(`SELECT id FROM movies WHERE id = ? AND ${due}`).pluck().all(movie)
		: song ? db.prepare('SELECT id FROM movies WHERE checked_at IS NULL AND id IN (SELECT movie_id FROM song_movies WHERE track_id = ?)').pluck().all(song)
		: db.prepare(
			`SELECT id FROM movies WHERE ${due} AND id IN (SELECT movie_id FROM song_movies)
			 ORDER BY checked_at IS NOT NULL, id NOT IN (SELECT movie_id FROM clip_answers), id LIMIT ?`
		).pluck().all(limit)) as number[];
	for (const id of ids) {
		const found: Collection | null = (await tmdb(`movie/${id}`, apiKey, fetcher))?.belongs_to_collection ?? null;
		if (found && !db.prepare(`SELECT 1 FROM franchises WHERE tmdb_id = ? AND NOT ${due}`).get(found.id)) await fillFranchise(db, found, apiKey, fetcher);
		db.prepare(`UPDATE movies SET collection_id = ?, checked_at = ${NOW} WHERE id = ?`).run(found?.id ?? null, id);
	}
}
