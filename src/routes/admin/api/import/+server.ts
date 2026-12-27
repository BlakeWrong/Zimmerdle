import { error, json } from '@sveltejs/kit';
import { db, tmdbKey } from '#lib/server/app.ts';
import { notify } from '#lib/server/importer.ts';
import { movieFinder, parseList, planImport, saveImport, type ListRow } from '#lib/server/importlist.ts';
import { requestSongs } from '#lib/server/songrequest.ts';
import type { RequestHandler } from './$types';

const MOST = 2000;
const findMovie = movieFinder(tmdbKey);

/** Request a whole list of songs: { text } as CSV or JSON. With ?dry=1 it only says what would happen. */
export const POST: RequestHandler = async ({ request, url }) => {
	const { text } = await request.json();
	let rows: ListRow[];
	try { rows = parseList(String(text ?? '')); } catch (e) { error(400, (e as Error).message); }
	if (rows.length > MOST) error(400, `That’s ${rows.length} songs. Import up to ${MOST} at a time.`);
	const items = await planImport(db, rows, findMovie).catch((e) => {
		console.error('import lookup failed:', (e as Error).message);
		error(502, 'Movie search is unavailable right now. Try again in a minute.');
	});
	if (url.searchParams.has('dry')) return json({ items });

	const { requested, linked, download, copies } = saveImport(db, items);
	if (download.length) void notify('New requests', download);
	const batch = await requestSongs(download);
	const link = db.prepare('UPDATE wanted SET import_id = ?, import_line = ? WHERE id = ?');
	const share = db.prepare('UPDATE wanted SET (import_id, import_line) = (SELECT import_id, import_line FROM wanted WHERE id = ?) WHERE id = ?');
	db.transaction(() => {
		if (batch) download.forEach((s, line) => link.run(batch, line, s.id));
		copies.forEach((c) => share.run(c.of, c.id));
	})();
	return json({ requested, linked, downloading: download.length, started: batch && true });
};
