export interface AdminClip {
	id: number;
	track_id: number;
	movie_id: number;
	name: string;
	file: string;
	enabled: number;
	start_s: number;
	end_s: number;
	movie: string;
	year: number | null;
	poster_path: string | null;
	track: string;
	artist: string | null;
}
export type Scheduled = { date: string; clip_id: number; source: string }[];

/** 95 -> "1:35" */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const range = (c: AdminClip) => `${clock(c.start_s)}–${clock(c.end_s)}`;
export const songLabel = (c: AdminClip) => (c.name ? `${c.track}, ${c.name}` : c.track);

// Dates are YYYY-MM-DD; noon UTC keeps them clear of time zone and daylight saving shifts.
const noon = (date: string) => new Date(`${date}T12:00:00Z`);
export const formatDate = (date: string, options: Intl.DateTimeFormatOptions) =>
	noon(date).toLocaleDateString('en-US', { timeZone: 'UTC', ...options });
export const monthDay = (date: string) => formatDate(date, { month: 'short', day: 'numeric' });
export const weekdayDate = (date: string) => formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' });
export function addDays(date: string, days: number): string {
	const d = noon(date);
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}
/** The Sunday on or before a date. */
export const weekStart = (date: string) => addDays(date, -noon(date).getUTCDay());

/** "3 hours", for a number of milliseconds. */
export function duration(ms: number): string {
	const minutes = Math.floor(ms / 60_000);
	const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
	if (minutes < 1) return 'less than a minute';
	if (minutes < 60) return count(minutes, 'minute');
	return minutes < 1440 ? count(Math.floor(minutes / 60), 'hour') : count(Math.floor(minutes / 1440), 'day');
}

const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export function hasWords(text: string, query: string): boolean {
	const all = plain(text);
	return plain(query).split(/\s+/).every((word) => all.includes(word));
}

/** Every word has to appear somewhere: movie, year, clip name, song or artist. */
export function matches(c: AdminClip, query: string): boolean {
	return hasWords(`${c.movie} ${c.year ?? ''} ${c.name} ${c.track} ${c.artist ?? ''}`, query);
}

/** When a clip is next on, or was last on. */
export function usage(c: AdminClip, schedule: Scheduled, today: string): string {
	const dates = schedule.filter((s) => s.clip_id === c.id).map((s) => s.date).sort();
	const next = dates.find((d) => d >= today);
	if (next) return next === today ? 'Plays today' : `Plays ${weekdayDate(next)}`;
	const last = dates.at(-1);
	if (!last) return 'Never played';
	return `Last played ${monthDay(last)}${last.slice(0, 4) === today.slice(0, 4) ? '' : `, ${last.slice(0, 4)}`}`;
}

/** Days between `date` and the closest other day this clip's movie is on. */
export function movieGap(c: AdminClip, clips: AdminClip[], schedule: Scheduled, date: string): number {
	const same = new Set(clips.filter((o) => o.movie_id === c.movie_id).map((o) => o.id));
	return Math.min(
		...schedule
			.filter((s) => s.date !== date && same.has(s.clip_id))
			.map((s) => Math.abs(Date.parse(s.date) - Date.parse(date)) / 86_400_000)
	);
}

/** What the schedule screen is showing; kept while other screens are open. */
export interface ScheduleView { day: string; week: number; table: boolean; query: string }
