import ffmpegStatic from 'ffmpeg-static';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { openDb } from './db';
import { gameDate, nextGameIn } from './schedule';

const env = process.env;
export const dataDir = resolve(env.DATA_DIR ?? 'data');
export const musicDir = resolve(env.MUSIC_DIR ?? 'data/music');
export const clipsDir = join(dataDir, 'clips');
export const ffmpeg = env.FFMPEG_PATH ?? (ffmpegStatic as unknown as string);
export const tmdbKey = env.TMDB_API_KEY ?? '';
export const adminEnabled = env.ADMIN_ENABLED === '1';
/** The one host name admin is served on. Without it, admin works on any, which is only for development. */
export const adminHost = env.ADMIN_HOST?.toLowerCase() ?? '';
export const gameUrl = env.GAME_URL || '/';
/** Host names the game used to be on. Visitors to them are sent to GAME_URL with their results. */
export const oldHosts = new Set(gameUrl === '/' ? [] : (env.OLD_HOSTS ?? '').toLowerCase().split(',').map((h) => h.trim())
	.filter((h) => h && h !== adminHost && h !== new URL(gameUrl).host));
export const db = openDb(join(dataDir, 'zimmerdle.db'));
const timeZone = env.TIME_ZONE ?? 'America/Chicago';
export const today = () => gameDate(new Date(), timeZone);
export const untilTomorrow = () => nextGameIn(new Date(), timeZone);

const TYPES: Record<string, string> = {
	mp3: 'audio/mpeg', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac',
	ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav'
};

/** Serve an audio file with Range support, which Safari needs to play audio at all. */
export async function sendAudio(path: string, request: Request, cache: string): Promise<Response> {
	const info = await stat(path).catch(() => null);
	if (!info?.isFile()) return new Response('Not found', { status: 404 });
	const headers: Record<string, string> = {
		'content-type': TYPES[path.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream',
		'accept-ranges': 'bytes',
		'cache-control': cache
	};
	let start = 0;
	let end = info.size - 1;
	let status = 200;
	const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
	if (range && (range[1] || range[2])) {
		if (range[1]) {
			start = Number(range[1]);
			if (range[2]) end = Math.min(end, Number(range[2]));
		} else start = Math.max(0, info.size - Number(range[2]));
		if (start > end)
			return new Response(null, { status: 416, headers: { 'content-range': `bytes */${info.size}` } });
		status = 206;
		headers['content-range'] = `bytes ${start}-${end}/${info.size}`;
	}
	headers['content-length'] = String(end - start + 1);
	const body = Readable.toWeb(createReadStream(path, { start, end })) as unknown as BodyInit;
	return new Response(body, { status, headers });
}
