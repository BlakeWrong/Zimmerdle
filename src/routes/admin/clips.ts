import type { Movie } from '#lib/server/movies.ts';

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
	/** Other movies that also count as right. */
	also: Movie[];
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

/** What a clip can be found by, besides the other movies its song is in. */
export const clipText = (c: AdminClip) => `${c.movie} ${c.year ?? ''} ${c.name} ${c.track} ${c.artist ?? ''}`;
const withMovies = (text: string, also: Movie[]) => `${text} ${also.map((m) => m.title).join(' ')}`;

/** Every word has to appear somewhere, in the text or in one of the other movies. */
export const matches = (text: string, also: Movie[], query: string) => hasWords(withMovies(text, also), query);
/** The other movie a search was found by, when the text alone doesn't explain it. */
export const foundBy = (text: string, also: Movie[], query: string) =>
	hasWords(text, query) ? undefined : also.find((m) => hasWords(m.title, query))?.title;

const words = (s: string) => plain(s).replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Whether two songs are the same one, going by title and lead artist. */
export function sameSong(a: { title: string; artist: string | null }, b: { title: string; artist: string | null }): boolean {
	const lead = (s: string | null) => words((s ?? '').split(/[;,&/]|\bfeat\b/i)[0]);
	const [x, y] = [lead(a.artist), lead(b.artist)];
	// One credit may be a longer form of the other: "Max Richter", "Max Richter Orchestra"
	return words(a.title) === words(b.title) && !!x && !!y && (`${x} `.startsWith(`${y} `) || `${y} `.startsWith(`${x} `));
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

/** Set when a day within 60 days has one of this clip's movies as a right answer. The same main movie is mentioned first. */
export function repeatWarning(c: AdminClip, clips: AdminClip[], schedule: Scheduled, date: string): string {
	const movies = (o: AdminClip) => [{ id: o.movie_id, title: o.movie }, ...o.also];
	const byId = new Map(clips.map((o) => [o.id, o]));
	const near = schedule
		.flatMap((s) => {
			const o = byId.get(s.clip_id);
			const days = Math.abs(Date.parse(s.date) - Date.parse(date)) / 86_400_000;
			const shared = o && days > 0 && days <= 60 ? movies(c).find((m) => movies(o).some((x) => x.id === m.id)) : undefined;
			return shared ? [{ days, shared, same: o!.movie_id === c.movie_id }] : [];
		})
		.sort((a, b) => Number(b.same) - Number(a.same) || a.days - b.days)[0];
	return near ? `${near.same ? 'Same movie' : `${near.shared.title} is also right`} ${near.days} day${near.days === 1 ? '' : 's'} away` : '';
}

/** What the schedule screen is showing; kept while other screens are open. */
export interface ScheduleView { day: string; week: number; table: boolean; query: string }
