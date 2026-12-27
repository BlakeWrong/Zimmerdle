import { json } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { downloadStates } from '#lib/server/songrequest.ts';
import type { RequestHandler } from './$types';

/** Download progress for songs that haven't arrived, by request id. */
export const GET: RequestHandler = async () => {
	const open = db.prepare('SELECT id, import_id, import_line FROM wanted WHERE track_id IS NULL AND import_id IS NOT NULL').all();
	return json(await downloadStates(open as { id: number; import_id: string; import_line: number }[]), { headers: { 'cache-control': 'no-store' } });
};
