import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { downloadVersion, searchTitle, type Version } from '#lib/server/songrequest.ts';
import { unusedAlbum, useVersion, versionDownload } from '#lib/server/versions.ts';
import type { RequestHandler } from './$types';

interface Song { id: number; title: string; artist: string | null; file_title: string; movie: string }

function songFor(id: unknown): Song {
	const song = db.prepare(`SELECT t.id, n.title, n.artist, t.title AS file_title, COALESCE(m.title, '') AS movie
		FROM tracks t JOIN song_names n ON n.track_id = t.id
		LEFT JOIN movies m ON m.id = COALESCE(t.movie_id, (SELECT movie_id FROM clips WHERE track_id = t.id ORDER BY id LIMIT 1), (SELECT movie_id FROM wanted WHERE track_id = t.id ORDER BY id LIMIT 1))
		WHERE t.id = ?`).get(Number(id)) as Song | undefined;
	return song ?? error(404, 'No such song');
}

/** What to search for, the song's earlier files, and the version on its way. */
export const GET: RequestHandler = async ({ url }) => {
	const song = songFor(url.searchParams.get('track'));
	return json({
		query: [song.artist, searchTitle(song.title, song.movie)].filter(Boolean).join(' - '),
		earlier: db.prepare('SELECT id, title, artist, album, duration FROM tracks WHERE version_of = ? AND missing = 0 ORDER BY id DESC').all(song.id),
		download: await versionDownload(db, song.id)
	}, { headers: { 'cache-control': 'no-store' } });
};

/** { trackId, version } downloads a version to switch to. { trackId, use } goes back to an earlier file. */
export const POST: RequestHandler = async ({ request }) => {
	const { trackId, version, use } = (await request.json()) as { trackId: number; version?: Version; use?: number };
	const song = songFor(trackId);
	if (use) {
		if (!db.prepare('SELECT 1 FROM tracks WHERE id = ? AND version_of = ? AND missing = 0').get(use, song.id) || !useVersion(db, song.id, use)) error(404, 'That file is gone.');
		return json({ ok: true });
	}
	if (!version?.video_id || !version.source) error(400, 'Pick a version');
	const album = unusedAlbum(db, [song.title, song.file_title, version.title, searchTitle(song.title, song.movie)], version.album || song.movie || 'Singles');
	const job = await downloadVersion({ ...version, album }, song, true).catch((e: Error) => {
		console.error('version download failed:', e.message);
		error(502, 'Downloads are unavailable right now. Try again in a minute.');
	});
	db.prepare('UPDATE tracks SET version_job = ? WHERE id = ?').run(job, song.id);
	return json({ ok: true });
};

/** Keep the file it has. */
export const DELETE: RequestHandler = async ({ request }) => {
	const { trackId } = await request.json();
	db.prepare('UPDATE tracks SET version_job = NULL WHERE id = ?').run(songFor(trackId).id);
	return json({ ok: true });
};
