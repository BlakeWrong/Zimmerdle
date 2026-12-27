import { addDays, daysBetween } from '../dates';
import type { DB } from './db';
import { clipForDate } from './schedule';

/**
 * Keeps each day that's over as it was played, so changing a clip later can't change that day.
 * Runs before anything that reads past days or changes clips. A day nobody visited gets a song now.
 */
export function freezePast(db: DB, today: string) {
	const yesterday = addDays(today, -1);
	const frozen = db.prepare('SELECT 1 FROM past_days WHERE date = ?');
	const first = db.prepare('SELECT MIN(date) FROM schedule').pluck().get() as string | null;
	if (!first || first > yesterday || frozen.get(yesterday)) return;
	const planned = db.prepare('SELECT clip_id FROM schedule WHERE date = ?').pluck();
	db.transaction(() => {
		for (const date of daysBetween(first, yesterday)) {
			if (frozen.get(date)) continue;
			// Even if it was disabled since
			const clip = (planned.get(date) as number | undefined) ?? clipForDate(db, date)?.id;
			if (!clip) continue;
			db.prepare('INSERT INTO past_days (date, clip_id, movie_id, file) SELECT ?, id, movie_id, file FROM clips WHERE id = ?').run(date, clip);
			db.prepare('INSERT INTO past_answers (date, movie_id) SELECT ?, movie_id FROM clip_answers WHERE clip_id = ?').run(date, clip);
		}
	}).immediate();
}

export interface Range { today: string; first: string; /** Days in between that have no song. */ missing: string[] }

/** The days that can be played. */
export function archiveRange(db: DB, today: string): Range {
	freezePast(db, today);
	const days = db.prepare('SELECT date FROM past_days WHERE date < ? ORDER BY date').pluck().all(today) as string[];
	const have = new Set(days);
	const first = days[0] ?? today;
	return { today, first, missing: daysBetween(first, addDays(today, -1)).filter((d) => !have.has(d)) };
}

/** The clip a past day played. Undefined for any other date, so nothing upcoming can get out. */
export function pastClip(db: DB, date: string, today: string): string | undefined {
	if (date >= today) return undefined;
	freezePast(db, today);
	return db.prepare('SELECT file FROM past_days WHERE date = ?').pluck().get(date) as string | undefined;
}

/** Whether a day up to today used a clip. Deleting it would break that day. */
export const hasPlayed = (db: DB, clipId: number, today: string) =>
	!!db.prepare('SELECT 1 FROM schedule WHERE clip_id = @c AND date <= @today UNION SELECT 1 FROM past_days WHERE clip_id = @c').get({ c: clipId, today });
