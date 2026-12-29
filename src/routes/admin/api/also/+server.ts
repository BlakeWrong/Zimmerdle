import { error, json } from '@sveltejs/kit';
import { parseFile } from 'music-metadata';
import { join } from 'node:path';
import { addMovie, makeMain } from '#lib/server/answers.ts';
import { db, musicDir, tmdbKey, today } from '#lib/server/app.ts';
import { findFranchises } from '#lib/server/franchises.ts';
import { freezePast } from '#lib/server/archive.ts';
import { suggestMovies } from '#lib/server/appearances.ts';
import type { Movie } from '#lib/server/movies.ts';
import type { RequestHandler } from './$types';

/** The movies a song is in. Each one is a right answer for every clip of that song. */
function song(id: unknown) {
	const track = db.prepare('SELECT t.id, n.title, n.artist, t.path FROM tracks t JOIN song_names n ON n.track_id = t.id WHERE t.id = ?').get(Number(id)) as { id: number; title: string; artist: string | null; path: string } | undefined;
	return track ?? error(404, 'No such song');
}
const isMovie = (m: any): m is Movie => Number.isInteger(m?.id) && !!m.title;
const checked = (m: unknown) => (isMovie(m) ? m : error(400, 'Pick a movie first'));

/** Movies it may be in, for the curator to confirm. */
export const GET: RequestHandler = async ({ url }) => {
	const { id, title, artist, path } = song(url.searchParams.get('track'));
	try {
		// The recording's own code, when the file is tagged with it
		const isrcs = await parseFile(join(musicDir, path)).then((f) => f.common.isrcs ?? [], () => []);
		const { movies, partial } = await suggestMovies(title, artist, isrcs, tmdbKey);
		const no = new Set(db.prepare('SELECT movie_id FROM track_not_movies WHERE track_id = ?').pluck().all(id));
		return json({ movies: movies.filter((m) => !no.has(m.id)), partial });
	} catch (e) {
		console.error('movie suggestions failed:', (e as Error).message);
		error(502, 'Suggestions aren’t available right now');
	}
};

export const POST: RequestHandler = async ({ request }) => {
	const { trackId, movie } = await request.json();
	freezePast(db, today());
	addMovie(db, song(trackId).id, checked(movie));
	await findFranchises(db, tmdbKey, { movie: movie.id }).catch(() => {}); // it's tried again later
	return json({ ok: true });
};

/** Make a movie the main one. */
export const PUT: RequestHandler = async ({ request }) => {
	const { trackId, movie, previous } = await request.json();
	freezePast(db, today());
	makeMain(db, song(trackId).id, checked(movie), isMovie(previous) ? previous : null);
	await findFranchises(db, tmdbKey, { movie: movie.id }).catch(() => {});
	return json({ ok: true });
};

/** Stop suggesting a movie. */
export const PATCH: RequestHandler = async ({ request }) => {
	const { trackId, movieId } = await request.json();
	if (!Number.isInteger(movieId)) error(400, 'Pick a movie first');
	db.prepare('INSERT OR IGNORE INTO track_not_movies (track_id, movie_id) VALUES (?, ?)').run(song(trackId).id, movieId);
	return json({ ok: true });
};

export const DELETE: RequestHandler = async ({ request }) => {
	const { trackId, movieId } = await request.json();
	freezePast(db, today());
	db.prepare('DELETE FROM track_movies WHERE track_id = ? AND movie_id = ?').run(trackId, movieId);
	return json({ ok: true });
};
