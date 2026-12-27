import { expect, it } from 'vitest';
import { countdown, getStats, nextUnplayed, parseSave, readHistory, shareText, type Guess, type Saved } from '../src/lib/game';
import { nextGameIn } from '../src/lib/server/schedule';

const skip: Guess = { title: null, correct: false };
const no: Guess = { title: 'Rango (2011)', correct: false };
const yes: Guess = { title: 'Dune (2021)', correct: true };
const answer = { title: 'Dune', year: 2021, poster_path: null, track: 'x', artist: null };
const win = (n: number): Saved => ({ guesses: [...Array(n - 1).fill(skip), yes], answer });
const loss: Saved = { guesses: Array(6).fill(no), answer };

it('starts from zero', () => {
	expect(getStats(new Map(), '2027-01-05')).toEqual({ played: 0, wonPercent: 0, streak: 0, best: 0, wins: [0, 0, 0, 0, 0, 0], missed: 0 });
});
it('counts wins, misses and streaks', () => {
	const history = new Map([['2027-01-04', win(1)], ['2026-12-30', win(3)], ['2026-12-31', win(3)], ['2027-01-01', win(6)], ['2027-01-02', loss], ['2027-01-03', win(2)]]);
	expect(getStats(history, '2027-01-04')).toEqual({ played: 6, wonPercent: 83, streak: 2, best: 3, wins: [1, 1, 2, 0, 0, 1], missed: 1 });
});
it("keeps the streak while today is unfinished, and ends it after a missed day", () => {
	const history = new Map<string, Saved>([['2027-01-03', win(1)], ['2027-01-04', win(1)], ['2027-01-05', { guesses: [skip], answer: null }]]);
	expect(getStats(history, '2027-01-05')).toMatchObject({ played: 2, streak: 2 });
	expect(getStats(history, '2027-01-06')).toMatchObject({ streak: 0, best: 2 });
});
it('a gap or a loss breaks a streak', () => {
	expect(getStats(new Map([['2027-01-01', win(1)], ['2027-01-03', win(1)]]), '2027-01-03')).toMatchObject({ streak: 1, best: 1 });
	expect(getStats(new Map([['2027-01-02', win(1)], ['2027-01-03', loss]]), '2027-01-03')).toMatchObject({ streak: 0, best: 1 });
});
it('reads only its own saves and ignores damaged ones', () => {
	const items = [['zimmerdle:v2:2027-01-01', JSON.stringify(win(2))], ['zimmerdle:volume', '{}'], ['zimmerdle:v2:2027-01-02', '{oops'], ['userStats', '[]']];
	const storage = { length: items.length, key: (i: number) => items[i][0], getItem: (k: string) => items.find((x) => x[0] === k)![1] } as unknown as Storage;
	expect([...readHistory(storage).keys()]).toEqual(['2027-01-01']);
	expect(parseSave(null)).toBeNull();
});
it('shares the result without naming the movie', () => {
	expect(shareText([skip, no, yes], '2026-12-14')).toBe('Zimmerdle Dec 14, 2026 3/6\n⬛🟥🟩⬜⬜⬜');
	expect(shareText(loss.guesses, '2027-01-05')).toBe('Zimmerdle Jan 5, 2027 X/6\n🟥🟥🟥🟥🟥🟥');
});
it('counts down to local midnight, including when the clocks change', () => {
	const hours = (iso: string) => Math.round(nextGameIn(new Date(iso)) / 36_000) / 100;
	expect(hours('2027-01-02T05:00:00Z')).toBe(1);
	expect(hours('2026-11-01T05:00:00Z')).toBe(25);
	expect(hours('2027-03-14T06:00:00Z')).toBe(23);
	expect(countdown(3_725_000)).toBe('01:02:05');
	expect(countdown(-5)).toBe('00:00:00');
});
it('counts days caught up on later, but never toward a streak', () => {
	const late = (s: Saved): Saved => ({ ...s, late: true });
	const history = new Map([['2027-01-01', win(1)], ['2027-01-02', late(win(2))], ['2027-01-03', win(3)], ['2027-01-04', win(3)]]);
	expect(getStats(history, '2027-01-04')).toEqual({ played: 4, wonPercent: 100, streak: 2, best: 2, wins: [1, 1, 2, 0, 0, 0], missed: 0 });
	// Losing an old day doesn't end today's streak.
	expect(getStats(new Map([...history, ['2026-12-20', late(loss)]]), '2027-01-04')).toMatchObject({ played: 5, wonPercent: 80, streak: 2 });
	expect(parseSave(JSON.stringify(late(loss)))).toMatchObject({ late: true });
});
it('offers today, then the nearest earlier day, then a later one', () => {
	const days = ['2027-01-01', '2027-01-02', '2027-01-03'], today = '2027-01-04';
	const next = (done: string[], date: string) => nextUnplayed(days, today, new Map(done.map((d) => [d, win(1)])), date);
	expect(next([], days[1])).toBe(today);
	expect(next([today], days[1])).toBe(days[0]);
	expect(next([today, days[0]], days[1])).toBe(days[2]);
	expect(next([today, ...days], days[1])).toBeNull();
});
