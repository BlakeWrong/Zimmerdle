import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, stat } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { parseFile } from 'music-metadata';
import type { DB } from './db';

const run = promisify(execFile);
const AUDIO = new Set(['.flac', '.mp3', '.m4a', '.ogg', '.opus', '.wav', '.aac']);
export const isAudio = (name: string) => AUDIO.has(extname(name).toLowerCase());

/**
 * Sync the tracks table with the music folder. Unchanged files are skipped, and so are
 * files written to in the last `settleMs`, since they may still be copying.
 */
export async function scanLibrary(db: DB, musicDir: string, settleMs = 0) {
	// Throws if the folder is missing, so an unmounted share can't mark everything as gone.
	const entries = await readdir(musicDir, { recursive: true, withFileTypes: true });
	const known = new Map(
		(db.prepare('SELECT path, mtime FROM tracks').all() as { path: string; mtime: number }[]).map(
			(t) => [t.path, t.mtime]
		)
	);
	const upsert = db.prepare(
		`INSERT INTO tracks (path, title, artist, album, duration, mtime) VALUES (?, ?, ?, ?, ?, ?)
		 ON CONFLICT(path) DO UPDATE SET title = excluded.title, artist = excluded.artist,
		   album = excluded.album, duration = excluded.duration, mtime = excluded.mtime`
	);
	const result = { found: 0, updated: 0, failed: [] as string[] };
	const seen: string[] = [];
	for (const e of entries) {
		if (!e.isFile() || !isAudio(e.name)) continue;
		const full = join(e.parentPath, e.name);
		const path = relative(musicDir, full);
		seen.push(path);
		result.found++;
		try {
			const mtime = Math.floor((await stat(full)).mtimeMs);
			if (known.get(path) === mtime || Date.now() - mtime < settleMs) continue;
			const { common, format } = await parseFile(full, { duration: true, skipCovers: true });
			if (!format.duration) throw new Error('no duration');
			upsert.run(
				path,
				common.title ?? e.name.slice(0, -extname(e.name).length),
				common.artist ?? null,
				common.album ?? null,
				format.duration,
				mtime
			);
			result.updated++;
		} catch {
			result.failed.push(path);
		}
	}
	db.transaction(() => {
		db.prepare('UPDATE tracks SET missing = 1').run();
		const present = db.prepare('UPDATE tracks SET missing = 0 WHERE path = ?');
		for (const p of seen) present.run(p);
	})();
	return result;
}

/** Cut a clip to a randomly named MP3 with even loudness and no identifying tags. */
export async function cutClip(
	ffmpeg: string,
	source: string,
	clipsDir: string,
	start: number,
	end: number
): Promise<string> {
	await mkdir(clipsDir, { recursive: true });
	const file = `${randomUUID()}.mp3`;
	await run(ffmpeg, [
		'-v', 'error', '-ss', String(start), '-t', String(end - start), '-i', source,
		'-map', '0:a:0', '-map_metadata', '-1', '-map_chapters', '-1',
		'-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '44100', '-ac', '2', '-b:a', '160k',
		join(clipsDir, file)
	]);
	return file;
}
