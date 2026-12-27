import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { saveMovie } from '#lib/server/movies.ts';
import { notify } from '#lib/server/importer.ts';
import { requestSongs } from '#lib/server/songrequest.ts';
import { matchWanted, type SongResult } from '#lib/server/wanted.ts';
import type { RequestHandler } from './$types';

/** Open requests, for scripts and other tools. Add ?status=all to include songs that have arrived. */
export const GET: RequestHandler = ({ url }) => {
	const all = url.searchParams.get('status') === 'all';
	const rows = db
		.prepare(
			`SELECT w.id, w.title, w.artist, w.album, w.duration, w.url, w.requested_at, w.track_id,
			   m.id AS tmdb_id, m.title AS movie, m.year
			 FROM wanted w JOIN movies m ON m.id = w.movie_id
			 ${all ? '' : 'WHERE w.track_id IS NULL'} ORDER BY w.requested_at, w.id`
		)
		.all() as Record<string, unknown>[];
	return json(
		rows.map(({ track_id, tmdb_id, movie, year, ...song }) => ({
			...song, status: track_id === null ? 'wanted' : 'arrived', movie: { tmdb_id, title: movie, year }
		})),
		{ headers: { 'cache-control': 'no-store' } }
	);
};

export const POST: RequestHandler = async ({ request }) => {
	const { movie, songs } = (await request.json()) as { movie: any; songs: SongResult[] };
	if (!Number.isInteger(movie?.id) || !movie.title || !Array.isArray(songs) || !songs.length) error(400, 'Pick a movie and at least one song');
	const fresh: { id: number | bigint; title: string; artist: string | null; movie: string; url: string | null }[] = [];
	db.transaction(() => {
		saveMovie(db, movie);
		const insert = db.prepare('INSERT OR IGNORE INTO wanted (movie_id, title, artist, album, duration, url) VALUES (?, ?, ?, ?, ?, ?)');
		for (const s of songs) {
			const url = typeof s.url === 'string' && s.url.startsWith('https://') ? s.url : null;
			const { changes, lastInsertRowid } = insert.run(movie.id, s.title, s.artist ?? null, s.album ?? '', s.duration ?? null, url);
			if (changes) fresh.push({ id: lastInsertRowid, title: s.title, artist: s.artist ?? null, movie: movie.title, url });
		}
	})();
	const matched = matchWanted(db); // some may already be in the library
	if (fresh.length) void notify('New requests', fresh);
	const open = db.prepare('SELECT 1 FROM wanted WHERE id = ? AND track_id IS NULL');
	const missing = fresh.filter((s) => open.get(s.id));
	const batch = await requestSongs(missing);
	if (batch) {
		const link = db.prepare('UPDATE wanted SET import_id = ?, import_line = ? WHERE id = ?');
		db.transaction(() => missing.forEach((s, line) => link.run(batch, line, s.id)))();
	}
	return json({ added: fresh.length, matched, requested: batch && true });
};

/** Drop a request. A song that has already arrived stays in the library. */
export const DELETE: RequestHandler = async ({ request }) => {
	const { id } = await request.json();
	db.prepare('DELETE FROM wanted WHERE id = ?').run(id);
	return json({ ok: true });
};
