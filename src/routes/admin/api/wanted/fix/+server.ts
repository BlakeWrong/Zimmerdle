import { error, json } from '@sveltejs/kit';
import { shareArtist } from '#lib/artists.ts';
import { db } from '#lib/server/app.ts';
import { downloadVersion, fileOf, lookUp, requestSongs, retryNext, searchTitle, searchVersions, type Requested, type Version } from '#lib/server/songrequest.ts';
import { linkWanted, normalize, sameDownload } from '#lib/server/wanted.ts';
import type { RequestHandler } from './$types';

type Song = Requested & { artist: string | null; movie: string };
interface Arrived { id: number; title: string; artist: string | null; album: string | null; duration: number }

function songFor(id: unknown): Song {
	const song = db.prepare(`SELECT w.id, w.title, w.artist, w.import_id, w.import_line, w.job_id, m.title AS movie
		FROM wanted w JOIN movies m ON m.id = w.movie_id WHERE w.id = ? AND w.track_id IS NULL`).get(Number(id)) as Song | undefined;
	return song ?? error(404, 'That request is already done or was removed.');
}
const unavailable = (what: string) => (e: Error): never => {
	console.error(`${what} failed:`, e.message);
	error(502, 'Downloads are unavailable right now. Try again in a minute.');
};

/** What was downloaded for a request, if anything, and what to search for. With ?q=, other versions of the song. */
export const GET: RequestHandler = async ({ url }) => {
	const q = url.searchParams.get('q')?.trim();
	if (q) return json(await searchVersions(q.slice(0, 200)).catch(unavailable('version search')));
	const song = songFor(url.searchParams.get('id'));
	const file = fileOf((await lookUp([song])).get(song.id)?.job);
	const got = file
		? db.prepare("SELECT id, title, artist, album, duration FROM tracks WHERE missing = 0 AND (path = @file OR substr(path, -length(@file) - 1) = '/' || @file)").get({ file }) as Arrived | undefined
		: undefined;
	return json({ got: got ?? null, query: [song.artist, searchTitle(song.title, song.movie)].filter(Boolean).join(' - ') });
};

/** Fix a request: { id, use: trackId } links a file, { id, version } downloads that version, { id, retry: true } tries again. */
export const POST: RequestHandler = async ({ request }) => {
	const { id, use, version, retry } = (await request.json()) as { id: number; use?: number; version?: Version; retry?: boolean };
	const song = songFor(id);
	const ids = sameDownload(db, song.id);

	if (use) {
		if (!db.prepare('SELECT 1 FROM tracks WHERE id = ? AND missing = 0').get(use)) error(404, 'That file is gone.');
		db.transaction(() => ids.forEach((i) => {
			db.prepare('UPDATE wanted SET chosen = 1 WHERE id = ?').run(i);
			linkWanted(db, i, use);
		}))();
		return json({ ok: true });
	}
	if (version?.video_id && version.source) {
		const tracks = db.prepare('SELECT title, artist FROM tracks WHERE missing = 0').all() as { title: string; artist: string | null }[];
		const namesake = tracks.some((t) => normalize(t.title) === normalize(song.title) && shareArtist(t.artist, song.artist));
		const job = await downloadVersion(version, song, namesake).catch(unavailable('version download'));
		db.transaction(() => ids.forEach((i) => db.prepare('UPDATE wanted SET job_id = ?, chosen = 1 WHERE id = ?').run(job, i)))();
		return json({ ok: true });
	}
	if (retry) {
		const job = (await lookUp([song])).get(song.id)?.job;
		// Carry on to the next version if it can. Otherwise ask for the song afresh.
		if (!song.job_id && job?.status === 'failed' && (await retryNext(job.id))) return json({ ok: true });
		const batch = await requestSongs([song]);
		if (!batch) error(502, 'Downloads are unavailable right now. Try again in a minute.');
		db.transaction(() => ids.forEach((i) => db.prepare('UPDATE wanted SET import_id = ?, import_line = 0, job_id = NULL, chosen = 0 WHERE id = ?').run(batch, i)))();
		return json({ ok: true });
	}
	error(400, 'Pick what to do');
};
