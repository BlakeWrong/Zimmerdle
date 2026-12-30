import { formatDate } from './dates';

/** Seconds of the clip unlocked at each attempt. */
export const STEPS = [2, 4, 7, 10, 16, 30];
export const FULL = STEPS[STEPS.length - 1];

export interface Guess { title: string | null; correct: boolean; /** Wrong, but from the right franchise. */ close?: boolean } // no title: skipped
interface Film { title: string; year: number | null; poster_path: string | null }
/** `also` holds the other movies the song is in. Games saved before that existed don't have it. */
export interface Answer extends Film { track: string; artist: string | null; also?: Film[] }
/** One day's game, as kept in the browser. The answer is there once the game is over. */
export interface Saved { guesses: Guess[]; answer: Answer | null; /** Finished after its own day. */ late?: boolean }

const PREFIX = 'zimmerdle:v2:';
export const saveKey = (date: string) => PREFIX + date;

/** A stored game, or null if it isn't one. */
export function parseSave(text: string | null): Saved | null {
	try {
		const saved = JSON.parse(text ?? 'null');
		return Array.isArray(saved?.guesses) ? { guesses: saved.guesses, answer: saved.answer ?? null, ...(saved.late ? { late: true } : {}) } : null;
	} catch { return null; }
}
export function readHistory(storage: Storage): Map<string, Saved> {
	const history = new Map<string, Saved>();
	for (let i = 0; i < storage.length; i++) {
		const key = storage.key(i)!;
		const saved = key.startsWith(PREFIX) ? parseSave(storage.getItem(key)) : null;
		if (saved) history.set(key.slice(PREFIX.length), saved);
	}
	return history;
}

export const isOver = (saved: Saved | undefined) => !!saved?.answer;
export const hasWon = (guesses: Guess[]) => guesses.some((g) => g.correct);

export interface Stats { played: number; wonPercent: number; streak: number; best: number; /** Wins by number of guesses. */ wins: number[]; missed: number }

/** Totals over finished games. A streak is wins on days in a row, each on its own day; today only counts once it's finished. */
export function getStats(history: Map<string, Saved>, today: string): Stats {
	const dates = [...history.keys()].filter((d) => history.get(d)!.answer).sort();
	const wins = STEPS.map(() => 0);
	const dayNumber = (d: string) => Date.parse(d) / 86_400_000;
	let missed = 0, run = 0, best = 0, last = -Infinity;
	for (const date of dates) {
		const { guesses, late } = history.get(date)!;
		const won = hasWon(guesses);
		if (won) wins[Math.min(guesses.length, STEPS.length) - 1]++;
		else missed++;
		if (late) continue; // the gap it leaves ends a streak
		if (won) {
			run = dayNumber(date) - last === 1 ? run + 1 : 1;
			best = Math.max(best, run);
		} else run = 0;
		last = dayNumber(date);
	}
	const played = dates.length;
	return {
		played, missed, wins, best,
		wonPercent: played ? Math.round(((played - missed) / played) * 100) : 0,
		streak: dayNumber(today) - last <= 1 ? run : 0
	};
}

/** A share of a total, such as "64%". */
export function percent(n: number, of: number): string {
	const p = of ? (n / of) * 100 : 0;
	return p > 0 && p < 1 ? '<1%' : p > 99 && p < 100 ? '99%' : `${Math.round(p)}%`;
}
/** What each guess was, for counting a finished game. */
export const kinds = (guesses: Guess[]) => guesses.map((g) => (g.correct ? 'right' : g.close ? 'close' : g.title === null ? 'skip' : 'wrong'));

/** The result as emoji, giving nothing away. */
export function shareText(guesses: Guess[], date: string): string {
	const squares = STEPS.map((_, i) => { const g = guesses[i]; return !g ? '⬜' : g.correct ? '🟩' : g.title === null ? '⬛' : g.close ? '🟨' : '🟥'; });
	return `Zimmerdle ${formatDate(date, { month: 'short', day: 'numeric', year: 'numeric' })} ${hasWon(guesses) ? guesses.length : 'X'}/${STEPS.length}\n${squares.join('')}`;
}

/** The day to offer after finishing one: today's, then the nearest earlier one, then a later one. */
export function nextUnplayed(days: string[], today: string, history: Map<string, Saved>, date: string): string | null {
	const todo = (d: string) => d !== date && !isOver(history.get(d));
	if (todo(today)) return today;
	return days.findLast((d) => d < date && todo(d)) ?? days.find((d) => d > date && todo(d)) ?? null;
}

/** 3725000 -> "01:02:05" */
export function countdown(ms: number): string {
	const s = Math.max(0, Math.ceil(ms / 1000));
	return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
}
