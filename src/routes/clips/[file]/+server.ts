import { join } from 'node:path';
import { clipsDir, sendAudio } from '#lib/server/app.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, request }) => {
	if (!/^[0-9a-f-]{36}\.mp3$/.test(params.file)) return new Response('Not found', { status: 404 });
	return sendAudio(join(clipsDir, params.file), request, 'public, max-age=86400');
};
