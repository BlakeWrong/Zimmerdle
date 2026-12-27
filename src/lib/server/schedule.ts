import type { DB } from './db';

export interface Clip {
	id: number;
	movie_id: number;
	file: string;
}

/** Today's date (YYYY-MM-DD) in the game's time zone, so the day changes at local midnight. */
export function gameDate(now = new Date(), timeZone = 'America/Chicago'): string {
	return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
}

/** Milliseconds until the game's date changes, to within a second. */
export function nextGameIn(now = new Date(), timeZone = 'America/Chicago'): number {
	const date = gameDate(now, timeZone);
	let [before, after] = [now.getTime(), now.getTime() + 26 * 3_600_000]; // a day is 25 hours at most
	while (after - before > 500) {
		const middle = (before + after) / 2;
		if (gameDate(new Date(middle), timeZone) === date) before = middle;
		else after = middle;
	}
	return Math.ceil(after - now.getTime());
}

/**
 * The clip for a date. A curated pick wins; otherwise autopilot chooses one and
 * saves it, so every player gets the same answer. A disabled pick is replaced.
 */
export function clipForDate(db: DB, date: string, random = Math.random): Clip | undefined {
	return db
		.transaction(() => {
			const scheduled = db
				.prepare(
					`SELECT c.id, c.movie_id, c.file FROM schedule s JOIN clips c ON c.id = s.clip_id
					 WHERE s.date = ? AND c.enabled = 1`
				)
				.get(date) as Clip | undefined;
			if (scheduled) return scheduled;

			const pick = autoPick(db, date, random);
			if (pick)
				db.prepare(
					`INSERT INTO schedule (date, clip_id, source) VALUES (?, ?, 'auto')
					 ON CONFLICT(date) DO UPDATE SET clip_id = excluded.clip_id, source = 'auto'`
				).run(date, pick.id);
			return pick;
		})
		.immediate();
}

/**
 * Prefer movies furthest (in days) from any date they're used on, looking both ways
 * so autopilot doesn't spoil an upcoming curated day. Then prefer the clip used
 * least, and break ties at random.
 */
function autoPick(db: DB, date: string, random: () => number): Clip | undefined {
	const rows = db
		.prepare(
			`SELECT c.id, c.movie_id, c.file,
			   (SELECT MIN(ABS(julianday(s.date) - julianday(@date))) FROM schedule s
			      JOIN clip_answers o ON o.clip_id = s.clip_id
			      WHERE o.movie_id IN (SELECT movie_id FROM clip_answers WHERE clip_id = c.id) AND s.date <> @date) AS gap,
			   (SELECT COUNT(*) FROM schedule s WHERE s.clip_id = c.id AND s.date <> @date) AS uses
			 FROM clips c WHERE c.enabled = 1`
		)
		.all({ date }) as (Clip & { gap: number | null; uses: number })[];
	if (!rows.length) return undefined;

	const gap = (r: { gap: number | null }) => r.gap ?? Infinity;
	const best = Math.max(...rows.map(gap));
	// Anything at least 60 days away is fresh enough; don't always pick the very oldest.
	const threshold = Math.min(best, 60);
	const fresh = rows.filter((r) => gap(r) >= threshold);
	const fewest = Math.min(...fresh.map((r) => r.uses));
	const pool = fresh.filter((r) => r.uses === fewest);
	const { id, movie_id, file } = pool[Math.floor(random() * pool.length)];
	return { id, movie_id, file };
}

export function setSchedule(db: DB, date: string, clipId: number | null) {
	if (clipId === null) db.prepare('DELETE FROM schedule WHERE date = ?').run(date);
	else
		db.prepare(
			`INSERT INTO schedule (date, clip_id, source) VALUES (?, ?, 'manual')
			 ON CONFLICT(date) DO UPDATE SET clip_id = excluded.clip_id, source = 'manual'`
		).run(date, clipId);
}
