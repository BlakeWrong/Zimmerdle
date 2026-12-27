import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ffmpeg from 'ffmpeg-static';
import { parseFile } from 'music-metadata';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { cutClip, scanLibrary } from '../src/lib/server/audio';
import { openDb, type DB } from '../src/lib/server/db';
import { movieFromAlbum } from '../src/lib/server/movies';
import { clipForDate, gameDate, setSchedule } from '../src/lib/server/schedule';

let db: DB;
beforeEach(() => { db = openDb(':memory:'); });

function seed(movies: number, clipsEach = 1) {
	db.prepare("INSERT INTO tracks (id, path, title, duration, mtime) VALUES (1, 'a', 'a', 60, 0)").run();
	for (let m = 1; m <= movies; m++) {
		db.prepare('INSERT INTO movies (id, title) VALUES (?, ?)').run(m, `Movie ${m}`);
		for (let c = 0; c < clipsEach; c++)
			db.prepare('INSERT INTO clips (track_id, movie_id, start_s, end_s, file) VALUES (1, ?, 0, 30, ?)').run(m, `${m}-${c}`);
	}
}
const day = (n: number) => new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10);

describe('schedule', () => {
	it('changes day at local midnight, not UTC', () => {
		expect(gameDate(new Date('2027-01-02T05:59:00Z'))).toBe('2027-01-01');
		expect(gameDate(new Date('2027-01-02T06:00:00Z'))).toBe('2027-01-02');
	});
	it('returns nothing with no clips, and a stable pick otherwise', () => {
		expect(clipForDate(db, day(0))).toBeUndefined();
		seed(5);
		expect(clipForDate(db, day(0))).toEqual(clipForDate(db, day(0)));
	});
	it('uses curated picks', () => {
		seed(5);
		setSchedule(db, day(3), 4);
		expect(clipForDate(db, day(3))?.id).toBe(4);
	});
	it('plays every movie before repeating one', () => {
		seed(10, 3);
		const first = Array.from({ length: 10 }, (_, i) => clipForDate(db, day(i))!.movie_id);
		expect(new Set(first).size).toBe(10);
		expect(clipForDate(db, day(10))!.movie_id).toBe(first[0]);
	});
	it('does not use a movie curated for the next day', () => {
		seed(2);
		setSchedule(db, day(1), 1);
		expect(clipForDate(db, day(0))!.movie_id).toBe(2);
	});
	it('replaces a disabled clip', () => {
		seed(2);
		setSchedule(db, day(0), 1);
		db.prepare('UPDATE clips SET enabled = 0 WHERE id = 1').run();
		expect(clipForDate(db, day(0))!.id).toBe(2);
	});
});

describe('movieFromAlbum', () => {
	it.each([
		['Interstellar (Original Motion Picture Soundtrack) [Expanded Edition]', 'Interstellar'],
		['Gladiator - Music From The Motion Picture', 'Gladiator'],
		['Up (Soundtrack from the Motion Picture)', 'Up'],
		['Finding Nemo (An Original Soundtrack)', 'Finding Nemo'],
		['The Social Network', 'The Social Network'],
		['Mission: Impossible - Ghost Protocol (Music from the Motion Picture)', 'Mission: Impossible - Ghost Protocol'],
		['Inception: Original Motion Picture Soundtrack', 'Inception']
	])('%s', (album, movie) => expect(movieFromAlbum(album)).toBe(movie));
});

describe('audio', () => {
	const dir = mkdtempSync(join(tmpdir(), 'zimmerdle-'));
	afterAll(() => rmSync(dir, { recursive: true }));
	it('scans tagged files, skips unchanged ones, and cuts an anonymous clip', async () => {
		const src = join(dir, 'song.flac');
		execFileSync(ffmpeg as unknown as string, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=40', '-metadata', 'title=Secret', '-metadata', 'album=Movie (Original Soundtrack)', src]);
		expect(await scanLibrary(db, dir)).toMatchObject({ found: 1, updated: 1, failed: [] });
		expect(await scanLibrary(db, dir)).toMatchObject({ found: 1, updated: 0 });
		utimesSync(src, 1, 1);
		expect(await scanLibrary(db, dir)).toMatchObject({ updated: 1 });
		expect(db.prepare('SELECT title, album FROM tracks').get()).toEqual({ title: 'Secret', album: 'Movie (Original Soundtrack)' });

		const out = join(dir, 'clips');
		const file = await cutClip(ffmpeg as unknown as string, src, out, 5, 15);
		const meta = await parseFile(join(out, file), { duration: true });
		expect(meta.format.duration).toBeCloseTo(10, 0);
		expect(meta.common.title).toBeUndefined();
		expect(meta.common.album).toBeUndefined();

		rmSync(src);
		await scanLibrary(db, join(dir));
		expect(db.prepare("SELECT missing FROM tracks WHERE path = 'song.flac'").get()).toEqual({ missing: 1 });
	});
	it('refuses to scan a missing folder', async () => {
		await expect(scanLibrary(db, join(dir, 'nope'))).rejects.toThrow();
	});
});
