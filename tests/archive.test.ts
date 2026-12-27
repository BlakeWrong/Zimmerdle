import { beforeEach, expect, it } from 'vitest';
import { isDate } from '../src/lib/dates';
import { checkGuess, makeMain } from '../src/lib/server/answers';
import { archiveRange, freezePast, hasPlayed, pastClip } from '../src/lib/server/archive';
import { openDb, type DB } from '../src/lib/server/db';
import { setSchedule } from '../src/lib/server/schedule';

let db: DB;
beforeEach(() => {
	db = openDb(':memory:');
	db.exec(`INSERT INTO tracks (id, path, title, artist, duration, mtime) VALUES (1, 'a', 'Daylight', 'Max', 60, 0), (2, 'b', 'Other', NULL, 60, 0);
		INSERT INTO movies (id, title, year) VALUES (1, 'Arrival', 2016), (2, 'Shutter Island', 2010), (3, 'Hamnet', 2025), (4, 'Up', 2009);
		INSERT INTO clips (id, track_id, movie_id, start_s, end_s, file) VALUES (1, 1, 1, 0, 30, 'x'), (2, 2, 4, 0, 30, 'z');
		INSERT INTO track_movies VALUES (1, 2)`);
	setSchedule(db, '2027-01-01', 1);
});
const answers = (date: string) => { const a = checkGuess(db, date, null)!.answer; return [a.title, ...a.also!.map((m) => m.title)]; };

it('keeps a past day as it was played', () => {
	freezePast(db, '2027-01-02');
	makeMain(db, 1, { id: 3, title: 'Hamnet', year: 2025, poster_path: null });
	db.exec("DELETE FROM track_movies; UPDATE clips SET file = 'recut', enabled = 0 WHERE id = 1");
	expect(pastClip(db, '2027-01-01', '2027-01-02')).toBe('x');
	// Hamnet, added since, counts too
	expect(answers('2027-01-01')).toEqual(['Arrival', 'Shutter Island', 'Hamnet']);
	expect(checkGuess(db, '2027-01-01', 2)!.correct).toBe(true);
});
it('leaves today open to changes', () => {
	freezePast(db, '2027-01-01');
	db.exec("UPDATE clips SET file = 'recut' WHERE id = 1");
	expect(archiveRange(db, '2027-01-01')).toEqual({ today: '2027-01-01', first: '2027-01-01', missing: [] });
	expect(pastClip(db, '2027-01-01', '2027-01-02')).toBe('recut');
});
it('gives a song to days nobody visited, and never gives out upcoming ones', () => {
	setSchedule(db, '2027-01-05', 2);
	expect(archiveRange(db, '2027-01-04')).toEqual({ today: '2027-01-04', first: '2027-01-01', missing: [] });
	expect(pastClip(db, '2027-01-03', '2027-01-04')).toBeTruthy();
	for (const date of ['2027-01-04', '2027-01-05', '2026-12-31']) expect(pastClip(db, date, '2027-01-04')).toBeUndefined();
});
it('knows which clips have played', () => {
	setSchedule(db, '2027-01-03', 2);
	expect([1, 2].map((c) => hasPlayed(db, c, '2027-01-01'))).toEqual([true, false]);
	expect(hasPlayed(db, 2, '2027-01-03')).toBe(true);
});
it('tells real dates from made-up ones', () => {
	expect(['2028-02-29', '2027-02-29', '2027-13-01', '2027-1-1', 'x'].map(isDate)).toEqual([true, false, false, false, false]);
});
