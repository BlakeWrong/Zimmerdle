import { isDate } from '../dates';
import { STEPS } from '../game';
import type { DB } from './db';

/** How everyone did. A player is one browser, known only by a random id it made up. */

/** Counts are hidden from players until this many have finished a day. */
const ENOUGH = 10;
export const isPlayer = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);
const isAttempt = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= STEPS.length;

// One connection can only bring so many new players an hour, so a script can't easily make them up.
// Kept in memory; addresses are never written down.
const NEW_PER_HOUR = 60;
let arrivals = new Map<string, number>(), since = 0;
/** Whether to count this player: someone already known, or a new one from a connection that hasn't sent too many. */
export function mayCount(db: DB, player: string, address: string, now = Date.now()): boolean {
	if (db.prepare('SELECT 1 FROM plays WHERE player = ? LIMIT 1').get(player)) return true;
	if (now - since > 3_600_000) [arrivals, since] = [new Map(), now];
	const n = (arrivals.get(address) ?? 0) + 1;
	arrivals.set(address, n);
	return n <= NEW_PER_HOUR;
}

type Kind = 'right' | 'close' | 'wrong' | 'skip';
const addPlay = `INSERT INTO plays (player, date, late, tries, won) VALUES (@player, @date, @late, @tries, @won)`;
const addGuess = 'INSERT INTO guesses (player, date, attempt, kind, movie_id) VALUES (?, ?, ?, ?, ?)';

/** Counts one guess. A finished day stays as it was, so playing it again after a reset changes nothing. */
export function recordGuess(db: DB, g: { player: string; date: string; late: boolean; attempt: unknown; movieId: unknown; correct: boolean; close: boolean }) {
	const { player, date, attempt } = g;
	if (!isAttempt(attempt)) return;
	const movie = Number.isSafeInteger(g.movieId) && (g.movieId as number) > 0 ? (g.movieId as number) : null;
	const kind: Kind = g.correct ? 'right' : g.close ? 'close' : movie ? 'wrong' : 'skip';
	db.transaction(() => {
		const before = db.prepare('SELECT tries, won FROM plays WHERE player = ? AND date = ?').get(player, date) as { tries: number; won: number | null } | undefined;
		if (before && (before.won !== null || attempt <= before.tries)) return;
		db.prepare(`${addPlay} ON CONFLICT DO UPDATE SET late = excluded.late, tries = excluded.tries, won = excluded.won`)
			.run({ player, date, late: Number(g.late), tries: attempt, won: g.correct ? 1 : attempt === STEPS.length ? 0 : null });
		db.prepare(addGuess).run(player, date, attempt, kind, movie);
	}).immediate();
}

/** Counts games finished before this was kept, from what the player's browser saved. Returns how many were new. */
export function importGames(db: DB, player: string, games: unknown, today: string): number {
	if (!Array.isArray(games)) return 0;
	const known = db.prepare('SELECT 1 FROM schedule WHERE date = ?');
	let added = 0;
	db.transaction(() => {
		for (const game of games.slice(0, 1000)) {
			const { date, late, kinds } = (game ?? {}) as { date?: unknown; late?: unknown; kinds?: unknown };
			if (typeof date !== 'string' || !isDate(date) || date > today || !known.get(date)) continue;
			if (!Array.isArray(kinds) || !isAttempt(kinds.length) || !kinds.every((k) => ['right', 'close', 'wrong', 'skip'].includes(k))) continue;
			const right = kinds.indexOf('right');
			if (right === -1 ? kinds.length < STEPS.length : right !== kinds.length - 1) continue; // not a finished game
			const row = { player, date, late: Number(late === true && date < today), tries: kinds.length, won: right === -1 ? 0 : 1 };
			if (!db.prepare(`${addPlay} ON CONFLICT DO NOTHING`).run(row).changes) continue;
			kinds.forEach((kind, i) => db.prepare(addGuess).run(player, date, i + 1, kind, null));
			added++;
		}
	}).immediate();
	return added;
}

/** Finished games: how many won with each number of guesses, and how many didn't. */
export interface Spread { finished: number; wins: number[]; missed: number }
const spread = (): Spread => ({ finished: 0, wins: STEPS.map(() => 0), missed: 0 });
interface Count { date: string; won: number | null; tries: number; n: number }
function tally(to: Spread, c: Count) {
	to.finished += c.n;
	if (c.won) to.wins[c.tries - 1] += c.n;
	else to.missed += c.n;
}

/** How a day went for everyone who has played it, then or since. Null until enough have. */
export function crowd(db: DB, date: string, enough = ENOUGH): Spread | null {
	const out = spread();
	const counts = db.prepare('SELECT date, won, tries, COUNT(*) AS n FROM plays WHERE date = ? AND won IS NOT NULL GROUP BY won, tries').all(date) as Count[];
	for (const c of counts) tally(out, c);
	return out.finished >= enough ? out : null;
}

export interface WrongGuess { movie_id: number; title: string; year: number | null; close: number; n: number }
export interface DayResult extends Spread {
	date: string; track_id: number; track: string; movie: string;
	/** Started but not finished */
	unfinished: number;
	/** How many of the plays came later, from the archive */
	archive: number;
	/** People who named another movie from the right franchise */
	close: number;
	wrong: WrongGuess[];
}
export interface Results { players: number; all: Spread; archive: number; unfinished: number; days: DayResult[] }

/** Everything counted so far, newest day first. */
export function getResults(db: DB, today: string): Results {
	const songs = db.prepare(
		`SELECT s.date, c.track_id, n.title AS track, m.title AS movie FROM schedule s LEFT JOIN past_days p ON p.date = s.date
		 JOIN clips c ON c.id = COALESCE(p.clip_id, s.clip_id) JOIN song_names n ON n.track_id = c.track_id
		 JOIN movies m ON m.id = COALESCE(p.movie_id, c.movie_id) WHERE s.date <= ? ORDER BY s.date DESC`
	).all(today) as Pick<DayResult, 'date' | 'track_id' | 'track' | 'movie'>[];
	const days = new Map(songs.map((s): [string, DayResult] => [s.date, { ...s, ...spread(), unfinished: 0, archive: 0, close: 0, wrong: [] }]));
	const all = spread();
	let archive = 0, unfinished = 0;
	for (const c of db.prepare('SELECT date, won, tries, COUNT(*) AS n, SUM(late) AS late FROM plays GROUP BY date, won, tries').all() as (Count & { late: number })[]) {
		const day = days.get(c.date);
		if (!day) continue;
		day.archive += c.late; archive += c.late;
		if (c.won === null) { day.unfinished += c.n; unfinished += c.n; }
		else { tally(day, c); tally(all, c); }
	}
	for (const { date, n } of db.prepare(`SELECT date, COUNT(DISTINCT player) AS n FROM guesses WHERE kind = 'close' GROUP BY date`).all() as { date: string; n: number }[]) {
		const day = days.get(date);
		if (day) day.close = n;
	}
	const wrong = db.prepare(
		`SELECT w.*, COALESCE(m.title, k.title) AS title, COALESCE(m.year, k.year) AS year FROM (
		   SELECT g.date, g.movie_id, MAX(g.kind = 'close') AS close, COUNT(DISTINCT g.player) AS n,
		     ROW_NUMBER() OVER (PARTITION BY g.date ORDER BY COUNT(DISTINCT g.player) DESC, g.movie_id) AS place
		   FROM guesses g WHERE g.kind IN ('wrong', 'close') AND g.movie_id IS NOT NULL GROUP BY g.date, g.movie_id
		 ) w LEFT JOIN movies m ON m.id = w.movie_id LEFT JOIN guessed_movies k ON k.id = w.movie_id WHERE w.place <= 5 ORDER BY w.date, w.place`
	).all() as (WrongGuess & { date: string })[];
	for (const { date, movie_id, title, year, close, n } of wrong) if (title) days.get(date)?.wrong.push({ movie_id, title, year, close, n });
	const players = db.prepare('SELECT COUNT(DISTINCT player) FROM plays').pluck().get() as number;
	return { players, all, archive, unfinished, days: [...days.values()] };
}

/** Looks up the names of movies people guessed, a few at a time. Guesses only come with a number. */
export async function nameGuesses(db: DB, apiKey: string, fetcher = fetch) {
	if (!apiKey) return;
	const ids = db.prepare(
		`SELECT movie_id FROM guesses WHERE movie_id IS NOT NULL AND kind <> 'right' AND movie_id NOT IN (SELECT id FROM movies) AND movie_id NOT IN (SELECT id FROM guessed_movies)
		 GROUP BY movie_id ORDER BY COUNT(*) DESC LIMIT 20`
	).pluck().all() as number[];
	await Promise.all(ids.map(async (id) => {
		const res = await fetcher(`https://api.themoviedb.org/3/movie/${id}?api_key=${apiKey}`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
		if (!res || (!res.ok && res.status !== 404)) return; // try again next time
		const m = res.ok ? ((await res.json()) as { title: string; release_date?: string }) : null;
		db.prepare('INSERT OR REPLACE INTO guessed_movies (id, title, year) VALUES (?, ?, ?)').run(id, m?.title ?? null, m?.release_date ? Number(m.release_date.slice(0, 4)) : null);
	}));
}
