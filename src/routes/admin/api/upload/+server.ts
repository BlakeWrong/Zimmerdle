import { error, json } from '@sveltejs/kit';
import { createWriteStream } from 'node:fs';
import { link, mkdir, rm } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { db, musicDir } from '#lib/server/app.ts';
import { isAudio } from '#lib/server/audio.ts';
import { importFresh } from '#lib/server/importer.ts';
import { useVersion } from '#lib/server/versions.ts';
import type { RequestHandler } from './$types';

const FOLDER = 'Zimmerdle uploads';

/** Save an audio file into the music folder. ?wanted=ID ties it to that request whatever its tags say, and ?track=ID makes it that song's file. */
export const PUT: RequestHandler = async ({ url, request }) => {
	const name = basename((url.searchParams.get('name') ?? '').replace(/\\/g, '/')).replace(/[\x00-\x1f<>:"|?*]/g, '_');
	if (!isAudio(name) || name.startsWith('.')) error(400, 'not a supported audio file');
	if (!request.body) error(400, 'the file is empty');

	const dir = join(musicDir, FOLDER);
	const temp = join(dir, `.${crypto.randomUUID()}.part`);
	let path = '';
	try {
		await mkdir(dir, { recursive: true });
		await pipeline(Readable.fromWeb(request.body as any), createWriteStream(temp, { flags: 'wx' }));
		// link() fails if the name is taken, so an upload can never replace an existing file.
		const ext = extname(name);
		for (let n = 1; !path; n++) {
			const candidate = n === 1 ? name : `${name.slice(0, -ext.length)} (${n})${ext}`;
			await link(temp, join(dir, candidate)).then(() => (path = join(FOLDER, candidate)), (e) => { if (e.code !== 'EEXIST') throw e; });
		}
	} catch (e) {
		console.error('upload failed:', e);
		error(500, "couldn't be saved to the music folder");
	} finally {
		await rm(temp, { force: true });
	}

	await importFresh();
	const track = db.prepare('SELECT id FROM tracks WHERE path = ?').get(path) as { id: number } | undefined;
	if (!track) {
		await rm(join(musicDir, path), { force: true });
		error(422, "couldn't be read as audio");
	}
	const wanted = Number(url.searchParams.get('wanted'));
	if (wanted) db.prepare('UPDATE wanted SET track_id = ? WHERE id = ?').run(track.id, wanted);
	const song = Number(url.searchParams.get('track'));
	if (song && !useVersion(db, song, track.id)) error(409, 'was added, but couldn’t replace that song’s file');
	return json({ trackId: song || track.id });
};
