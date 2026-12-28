import { normalize } from '../titles';
import type { DB } from './db';
import { downloadState, fileOf, lookUp, type Download, type Job, type Requested, type Track } from './songrequest';
import { linkWanted } from './wanted';

/**
 * Gives a song another file. Its clips, movies and names stay, and so does the file it had, as one of its other versions.
 * False when the other file is a song of its own, with clips or as another song's version.
 */
export const useVersion = (db: DB, trackId: number, otherId: number): boolean =>
	db.transaction(() => {
		const file = db.prepare('SELECT path, title, artist, album, duration, mtime, missing, version_of FROM tracks WHERE id = ?');
		const [old, next] = [file.get(trackId), file.get(otherId)] as ({ path: string; version_of: number | null } | undefined)[];
		if (!old || !next || trackId === otherId || (next.version_of ?? trackId) !== trackId) return false;
		if (db.prepare('SELECT 1 FROM clips WHERE track_id = ?').get(otherId)) return false;
		// What players see must not follow the new file's tags.
		db.prepare('UPDATE tracks SET (shown_title, shown_artist) = (SELECT title, COALESCE(artist, \'\') FROM song_names WHERE track_id = @id) WHERE id = @id').run({ id: trackId });
		db.prepare('UPDATE clips SET cut_from = ? WHERE track_id = ? AND cut_from IS NULL').run(old.path, trackId);
		// The two swap files. Paths are unique, so one steps aside first.
		db.prepare('UPDATE tracks SET path = ? WHERE id = ?').run(`\0${old.path}`, trackId);
		const set = db.prepare(`UPDATE tracks SET path = @path, title = @title, artist = @artist, album = @album, duration = @duration, mtime = @mtime, missing = @missing WHERE id = @id`);
		set.run({ ...old, id: otherId });
		set.run({ ...next, id: trackId });
		db.prepare('UPDATE tracks SET version_of = @t WHERE id = @o OR version_of = @o').run({ t: trackId, o: otherId });
		db.prepare('UPDATE tracks SET version_job = NULL WHERE id = ?').run(trackId);
		// A request may have claimed the new file already.
		for (const id of db.prepare('SELECT id FROM wanted WHERE track_id = ?').pluck().all(otherId) as number[]) linkWanted(db, id, trackId);
		db.prepare('UPDATE wanted SET chosen = 1 WHERE track_id = ?').run(trackId);
		return true;
	}).immediate();

/** An album to file a version under that no copy of the song has yet. The downloader skips a song it has from the same album. */
export function unusedAlbum(db: DB, titles: string[], album: string): string {
	const names = new Set(titles.map(normalize));
	const key = (s: string | null) => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
	const used = new Set((db.prepare('SELECT title, album FROM tracks').all() as { title: string; album: string | null }[])
		.filter((t) => names.has(normalize(t.title))).map((t) => key(t.album)));
	let name = album;
	for (let n = 2; used.has(key(name)); n++) name = `${album} (version ${n})`;
	return name;
}

/** The downloader kept a file it had instead of getting the version that was picked. */
const skipped = (job?: Job) => !!job?.error?.startsWith('Already exists');

export function versionState({ track, job }: { track: Track; job?: Job }): Download {
	return skipped(job) ? { state: 'unmatched', error: job!.error } : downloadState(track, job);
}

const waiting = (db: DB, id?: number) =>
	db.prepare(`SELECT id, title, NULL AS import_id, NULL AS import_line, version_job AS job_id FROM tracks WHERE version_job IS NOT NULL ${id ? 'AND id = ?' : ''}`).all(...(id ? [id] : [])) as Requested[];

/** How a song's new version is coming along. Null when none was asked for; no state when that can't be found out. */
export async function versionDownload(db: DB, id: number): Promise<Partial<Download> | null> {
	const song = waiting(db, id);
	if (!song.length) return null;
	const found = (await lookUp(song)).get(id);
	return found ? versionState(found) : {};
}

/** Switches songs over to the versions that have been downloaded and scanned. */
export async function takeVersions(db: DB) {
	const songs = waiting(db);
	const found = await lookUp(songs);
	for (const { id, job_id } of songs) {
		const job = found.get(id)?.job;
		const file = fileOf(job);
		if (!file || !job!.status.startsWith('completed') || skipped(job)) continue;
		db.transaction(() => {
			// Another version may have been picked meanwhile.
			if (!db.prepare('SELECT 1 FROM tracks WHERE id = ? AND version_job = ?').get(id, job_id)) return;
			const got = db.prepare("SELECT id, path FROM tracks WHERE missing = 0 AND (path = @file OR substr(path, -length(@file) - 1) = '/' || @file)").get({ file }) as { id: number; path: string } | undefined;
			if (!got) return;
			if (got.id !== id) { useVersion(db, id, got.id); return; }
			// It took the old file's place, so every clip is from a file that's gone.
			db.prepare("UPDATE clips SET cut_from = '' WHERE track_id = ? AND (cut_from IS NULL OR cut_from = ?)").run(id, got.path);
			db.prepare('UPDATE tracks SET version_job = NULL WHERE id = ?').run(id);
		})();
	}
}
