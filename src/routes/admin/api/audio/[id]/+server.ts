import { error } from '@sveltejs/kit';
import { join } from 'node:path';
import { db, musicDir, sendAudio } from '#lib/server/app.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, request }) => {
	const t = db.prepare('SELECT path FROM tracks WHERE id = ?').get(params.id) as { path: string } | undefined;
	if (!t) error(404, 'No such track');
	return sendAudio(join(musicDir, t.path), request, 'private, no-cache');
};
