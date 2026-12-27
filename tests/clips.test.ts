import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDb } from '../src/lib/server/db';
import { addDays, duration, matches, movieGap, songLabel, usage, weekStart, type AdminClip } from '../src/routes/admin/clips';

const clip = (o: Partial<AdminClip>): AdminClip => ({ id: 1, track_id: 1, movie_id: 1, name: '', file: '', enabled: 1, start_s: 5.6, end_s: 35.6, movie: 'Amélie', year: 2001, poster_path: null, track: 'Comptine', artist: 'Yann Tiersen', ...o });

it('searches every field, in any order, ignoring accents', () => {
	const c = clip({ name: 'Piano opening' });
	expect(matches(c, 'opening amelie 2001')).toBe(true);
	expect(matches(c, ' tiersen ')).toBe(true);
	expect(matches(c, 'amelie drums')).toBe(false);
	expect(matches(c, '')).toBe(true);
});
it('labels clips by song, then clip name', () => {
	expect(songLabel(clip({}))).toBe('Comptine');
	expect(songLabel(clip({ name: 'Intro' }))).toBe('Comptine, Intro');
});
it('steps through dates, across years and daylight saving', () => {
	expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
	expect(addDays('2027-03-15', -1)).toBe('2027-03-14');
	expect(weekStart('2026-12-26')).toBe('2026-12-20');
	expect(weekStart('2026-12-20')).toBe('2026-12-20');
});
it('says how long something has waited', () => {
	expect(duration(-5000)).toBe('less than a minute');
	expect(duration(60_000)).toBe('1 minute');
	expect(duration(5 * 3_600_000)).toBe('5 hours');
	expect(duration(50 * 3_600_000)).toBe('2 days');
});
it('describes use, preferring upcoming dates', () => {
	const on = (...d: string[]) => d.map((date) => ({ date, clip_id: 1, source: 'manual' }));
	expect(usage(clip({}), [], '2027-01-10')).toBe('Never played');
	expect(usage(clip({}), on('2027-01-01'), '2027-01-10')).toBe('Last played Jan 1');
	expect(usage(clip({}), on('2026-12-20'), '2027-01-10')).toBe('Last played Dec 20, 2026');
	expect(usage(clip({}), on('2027-01-01', '2027-02-01'), '2027-01-10')).toBe('Plays Mon, Feb 1');
	expect(usage(clip({}), on('2027-01-10'), '2027-01-10')).toBe('Plays today');
});
it('measures the gap to other clips of the same movie, ignoring the day itself', () => {
	const clips = [clip({}), clip({ id: 2 }), clip({ id: 3, movie_id: 9 })];
	const schedule = [{ date: '2027-01-05', clip_id: 1, source: 'manual' }, { date: '2027-01-08', clip_id: 2, source: 'manual' }, { date: '2027-01-06', clip_id: 3, source: 'manual' }];
	expect(movieGap(clips[0], clips, schedule, '2027-01-05')).toBe(3);
	expect(movieGap(clips[2], clips, schedule, '2027-01-06')).toBe(Infinity);
});
it('adds names to an older database without losing clips', () => {
	const dir = mkdtempSync(join(tmpdir(), 'zdb-'));
	const file = join(dir, 'a.db');
	const old = new Database(file);
	old.exec("CREATE TABLE clips (id INTEGER PRIMARY KEY, track_id INTEGER, movie_id INTEGER, start_s REAL, end_s REAL, file TEXT, enabled INTEGER); INSERT INTO clips VALUES (7, 1, 1, 0, 30, 'x', 1)");
	old.close();
	openDb(file).close();
	const db = openDb(file);
	expect(db.prepare('SELECT id, name FROM clips').all()).toEqual([{ id: 7, name: '' }]);
	db.close();
	rmSync(dir, { recursive: true });
});
