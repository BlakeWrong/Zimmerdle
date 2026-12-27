import { error, json } from '@sveltejs/kit';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { clipsDir, db, today } from '#lib/server/app.ts';
import { freezePast, hasPlayed } from '#lib/server/archive.ts';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ params, request }) => {
	const { enabled } = await request.json();
	db.prepare('UPDATE clips SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, params.id);
	return json({ ok: true });
};

/** Delete a clip for good. Upcoming days that used it go back to Autopilot; the original song is untouched. */
export const DELETE: RequestHandler = async ({ params }) => {
	const clip = db.prepare('SELECT file FROM clips WHERE id = ?').get(params.id) as { file: string } | undefined;
	if (!clip) error(404, 'That clip is already gone');
	freezePast(db, today());
	if (hasPlayed(db, Number(params.id), today())) error(409, 'That clip has played, so the archive needs it. Disable it instead.');
	db.transaction(() => {
		db.prepare('DELETE FROM schedule WHERE clip_id = ?').run(params.id);
		db.prepare('DELETE FROM clips WHERE id = ?').run(params.id);
	})();
	await rm(join(clipsDir, clip.file), { force: true });
	return json({ ok: true });
};
