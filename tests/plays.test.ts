import { beforeEach, expect, it } from 'vitest';
import { kinds, percent } from '../src/lib/game';
import { openDb, type DB } from '../src/lib/server/db';
import { crowd, getResults, importGames, isPlayer, mayCount, nameGuesses, recordGuess } from '../src/lib/server/plays';
import { setSchedule } from '../src/lib/server/schedule';

let db: DB;
const DAY = '2027-01-01', NEXT = '2027-01-02';
beforeEach(() => {
	db = openDb(':memory:');
	db.exec(`INSERT INTO tracks (id, path, title, duration, mtime) VALUES (1, 'a', 'Theme', 60, 0);
		INSERT INTO movies (id, title, year) VALUES (1, 'Up', 2009);
		INSERT INTO clips (id, track_id, movie_id, start_s, end_s, file) VALUES (1, 1, 1, 0, 30, 'x')`);
	setSchedule(db, DAY, 1); setSchedule(db, NEXT, 1);
});
const go = (player: string, attempt: unknown, kind = 'wrong', { late = false, movieId = 9 as unknown } = {}) =>
	recordGuess(db, { player, date: DAY, late, attempt, movieId: kind === 'skip' ? null : movieId, correct: kind === 'right', close: kind === 'close' });
const day = () => getResults(db, NEXT).days.find((d) => d.date === DAY)!;

it('counts a game once, however often it is played', () => {
	go('a', 1); go('a', 1, 'right');
	expect(day()).toMatchObject({ finished: 0, unfinished: 1 });
	go('a', 2, 'right');
	expect(day()).toMatchObject({ finished: 1, unfinished: 0, wins: [0, 1, 0, 0, 0, 0], missed: 0 });
	go('a', 1, 'right'); go('a', 3);
	expect(day().wins).toEqual([0, 1, 0, 0, 0, 0]);
});
it('counts a miss after the last try, and ignores numbers that make no sense', () => {
	for (const n of [0, 7, 1.5, '1', null]) go('a', n, 'right');
	expect(getResults(db, NEXT).players).toBe(0);
	for (let n = 1; n <= 6; n++) go('a', n, 'skip');
	expect(day()).toMatchObject({ finished: 1, missed: 1, wrong: [] });
});
it('counts archive plays along with the rest', () => {
	go('a', 1, 'right'); go('b', 1, 'right', { late: true });
	expect(day()).toMatchObject({ finished: 2, archive: 1 });
	expect(getResults(db, NEXT)).toMatchObject({ players: 2, archive: 1, all: { finished: 2 } });
	expect(crowd(db, DAY, 1)!.finished).toBe(2);
});
it('shows players nothing until enough have finished', () => {
	for (let i = 0; i < 9; i++) go(`p${i}`, 1, 'right');
	go('x', 1);
	expect(crowd(db, DAY)).toBeNull();
	go('x', 2, 'right');
	expect(crowd(db, DAY)).toEqual({ finished: 10, wins: [9, 1, 0, 0, 0, 0], missed: 0 });
});
it('lists the common wrong guesses by name', async () => {
	go('a', 1, 'close', { movieId: 8 }); go('b', 1); go('c', 1); go('c', 2); go('d', 1, 'wrong', { movieId: 404 });
	let asked = 0;
	const fetcher = (async (url: string) => { asked++; return url.includes('/404') ? new Response('', { status: 404 }) : Response.json({ title: url.includes('/8?') ? 'Up 2' : 'Jaws', release_date: '1975-06-01' }); }) as unknown as typeof fetch;
	await nameGuesses(db, 'key', fetcher);
	await nameGuesses(db, 'key', fetcher);
	expect(asked).toBe(3);
	expect(day().close).toBe(1);
	expect(day().wrong).toEqual([{ movie_id: 9, title: 'Jaws', year: 1975, close: 0, n: 2 }, { movie_id: 8, title: 'Up 2', year: 1975, close: 1, n: 1 }]);
});
it('takes in earlier games, but only finished ones that make sense', () => {
	go('a', 1, 'right');
	const six = Array(6).fill('wrong');
	const games = [{ date: DAY, kinds: six }, { date: NEXT, late: true, kinds: ['skip', 'right'] }];
	expect(importGames(db, 'a', games, NEXT)).toBe(1);
	expect(day().wins[0]).toBe(1);
	expect(getResults(db, NEXT).days[0]).toMatchObject({ date: NEXT, finished: 1, archive: 0 }); // today can't be late
	const bad = [null, 5, { date: DAY }, { date: DAY, kinds: [] }, { date: DAY, kinds: ['wrong'] }, { date: DAY, kinds: ['right', 'wrong'] }, { date: DAY, kinds: ['right', 'right'] }, { date: DAY, kinds: ['x'] }, { date: '2027-01-03', kinds: six }, { date: '2026-01-01', kinds: six }, { date: 'x', kinds: six }];
	expect(importGames(db, 'b', bad, NEXT)).toBe(0);
	expect(importGames(db, 'b', 'x', NEXT)).toBe(0);
});
it('stops one connection from making up players, but not known ones', () => {
	const at = Date.now() + 1e9;
	go('known', 1);
	for (let i = 0; i < 60; i++) expect(mayCount(db, `n${i}`, '1.1.1.1', at)).toBe(true);
	expect(mayCount(db, 'more', '1.1.1.1', at)).toBe(false);
	expect(mayCount(db, 'more', '2.2.2.2', at)).toBe(true);
	expect(mayCount(db, 'known', '1.1.1.1', at)).toBe(true);
	expect(mayCount(db, 'more', '1.1.1.1', at + 3_600_001)).toBe(true);
});
it('checks ids, names guesses and rounds sensibly', () => {
	expect([isPlayer('0123456789abcdef0123456789abcdef'), isPlayer('x'), isPlayer(null)]).toEqual([true, false, false]);
	expect(kinds([{ title: null, correct: false }, { title: 'a', correct: false }, { title: 'a', correct: false, close: true }, { title: 'a', correct: true }])).toEqual(['skip', 'wrong', 'close', 'right']);
	expect([percent(0, 0), percent(1, 300), percent(299, 300), percent(2, 3), percent(5, 5)]).toEqual(['0%', '<1%', '99%', '67%', '100%']);
});
