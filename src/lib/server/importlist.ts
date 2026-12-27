import { shareArtist } from '../artists';
import { addMovie } from './answers';
import { bestMatch } from './appearances';
import type { DB } from './db';
import { saveMovie, searchMovies, type Movie } from './movies';
import { normalize } from './wanted';

export interface ListRow { movie: string; year: number | null; title: string; artist: string }
/**
 * new: will be requested. link: the song is in the library, so the movie is added to it.
 * library, requested, repeat: nothing to do. The rest can't be imported.
 */
export type ItemStatus = 'new' | 'link' | 'library' | 'requested' | 'repeat' | 'incomplete' | 'no-movie' | 'generic';
export interface ListItem extends ListRow { status: ItemStatus; match: Movie | null; trackId?: number }

/** Rows of a CSV or tab-separated file. Quoted fields can hold commas, quotes and line breaks. */
function cells(text: string): string[][] {
	const tab = text.split('\n', 1)[0].includes('\t');
	const rows: string[][] = [[]];
	for (const m of text.matchAll(tab ? /("(?:[^"]|"")*"|[^\t\r\n]*)(\t|\r?\n|$)/g : /[ ]*("(?:[^"]|"")*"|[^,\r\n]*)[ ]*(,|\r?\n|$)/g)) {
		const [whole, value, end] = m;
		if (!whole && m.index >= text.length) break;
		rows.at(-1)!.push((value.startsWith('"') ? value.slice(1, -1).replaceAll('""', '"') : value).trim());
		if (end !== ',' && end !== '\t' && end) rows.push([]);
	}
	return rows.filter((r) => r.some(Boolean));
}

const NAMES: Record<keyof ListRow, string[]> = { movie: ['movie', 'film', 'movie title'], year: ['year', 'movie year', 'release year'], title: ['song', 'title', 'track', 'song title'], artist: ['artist', 'artists', 'performer', 'composer'] };

/** Reads CSV with a heading row, or JSON: a list of { movie, year, song, artist }. */
export function parseList(input: string): ListRow[] {
	const text = input.replace(/^\uFEFF/, '').replace(/^\s*```\w*\s*\n/, '').replace(/\n\s*```\s*$/, '').trim();
	let records: Record<string, unknown>[];
	if (/^[[{]/.test(text)) {
		let data;
		try { data = JSON.parse(text); } catch { throw new Error('That JSON has a mistake in it, so it couldn’t be read.'); }
		records = Array.isArray(data) ? data : (Object.values(data).find(Array.isArray) as typeof records) ?? [];
	} else {
		const [head = [], ...rows] = cells(text);
		records = rows.map((r) => Object.fromEntries(head.map((name, i) => [name, r[i]])));
	}
	const get = (r: Record<string, unknown>, field: keyof ListRow) => {
		const key = Object.keys(r ?? {}).find((k) => NAMES[field].includes(k.trim().toLowerCase()));
		return key ? String(r[key] ?? '').trim() : '';
	};
	const list = records.map((r) => ({ movie: get(r, 'movie'), year: Number(get(r, 'year').match(/\d{4}/)?.[0]) || null, title: get(r, 'title'), artist: get(r, 'artist') }));
	if (!list.some((r) => r.movie && r.title)) throw new Error('No songs found. The first line should be: movie,year,song,artist');
	return list;
}

/** Composers reuse these, so the title and artist can't tell which film's version arrived. */
const GENERIC = /^(the )?(main (title|titles|theme|title theme)|(end|closing|opening) (title|titles|credits|theme)|theme|love theme|opening|overture|prologue|epilogue|finale|the end|suite|intro|introduction|title)( (suite|theme|song))?$/;

/** Works out what each row would do. Changes nothing. */
export async function planImport(db: DB, rows: ListRow[], find: (name: string, year: number | null) => Promise<Movie | undefined>): Promise<ListItem[]> {
	// Look each movie up once, a few at a time.
	const films = new Map(rows.filter((r) => r.movie).map((r) => [`${r.movie.toLowerCase()}|${r.year}`, r]));
	const found = new Map<string, Movie | undefined>();
	const queue = [...films];
	await Promise.all(Array.from({ length: 6 }, async () => {
		for (let next = queue.shift(); next; next = queue.shift()) found.set(next[0], await find(next[1].movie, next[1].year));
	}));

	type Known = { id: number; title: string; artist: string | null };
	const byTitle = <T extends { title: string }>(all: T[]) => Map.groupBy(all, (t) => normalize(t.title));
	const tracks = byTitle(db.prepare('SELECT id, title, artist FROM tracks WHERE missing = 0').all() as Known[]);
	const wanted = byTitle(db.prepare('SELECT id, title, artist, movie_id FROM wanted').all() as (Known & { movie_id: number })[]);
	const has = db.prepare(`SELECT 1 FROM track_movies WHERE track_id = @t AND movie_id = @m UNION SELECT 1 FROM clips WHERE track_id = @t AND movie_id = @m
		UNION SELECT 1 FROM tracks WHERE id = @t AND movie_id = @m UNION SELECT 1 FROM wanted WHERE track_id = @t AND movie_id = @m`);
	const seen: ListItem[] = [];
	return rows.map((row) => {
		const item = (status: ItemStatus, more: Partial<ListItem> = {}): ListItem => ({ ...row, match: null, status, ...more });
		if (!row.movie || !row.title || !row.artist) return item('incomplete');
		const match = found.get(`${row.movie.toLowerCase()}|${row.year}`);
		if (!match) return item('no-movie');
		const key = normalize(row.title);
		const same = (o: { title: string; artist: string | null }) => normalize(o.title) === key && shareArtist(o.artist, row.artist);
		if (GENERIC.test(key)) return item('generic', { match });
		if (seen.some((s) => s.match!.id === match.id && same(s))) return item('repeat', { match });
		const track = tracks.get(key)?.find(same);
		const out = track ? item(has.get({ t: track.id, m: match.id }) ? 'library' : 'link', { match, trackId: track.id })
			: item(wanted.get(key)?.some((w) => w.movie_id === match.id && same(w)) ? 'requested' : 'new', { match });
		seen.push(out);
		return out;
	});
}

export interface NewRequest { id: number; title: string; artist: string; movie: string }
/**
 * Saves a plan. A song in several movies is requested once for each, and downloaded once: `copies`
 * maps each other request to the one whose download it shares.
 */
export const saveImport = (db: DB, items: ListItem[]) =>
	db.transaction(() => {
		const insert = db.prepare("INSERT OR IGNORE INTO wanted (movie_id, title, artist, album) VALUES (?, ?, ?, '')");
		const open = db.prepare('SELECT id, title, artist FROM wanted WHERE track_id IS NULL').all() as { id: number; title: string; artist: string | null }[];
		const download: NewRequest[] = [];
		const copies: { id: number; of: number }[] = [];
		let requested = 0, linked = 0;
		for (const { status, match, title, artist, trackId } of items) {
			if (status === 'link') { addMovie(db, trackId!, match!); linked++; }
			if (status !== 'new') continue;
			saveMovie(db, match!);
			const { changes, lastInsertRowid } = insert.run(match!.id, title, artist);
			if (!changes) continue;
			requested++;
			const id = Number(lastInsertRowid);
			const first = open.find((o) => normalize(o.title) === normalize(title) && shareArtist(o.artist, artist));
			if (first) copies.push({ id, of: first.id });
			else { open.push({ id, title, artist }); download.push({ id, title, artist, movie: match!.title }); }
		}
		return { requested, linked, download, copies };
	})();

/** Finds a movie by name and year, remembering the answer. */
export function movieFinder(apiKey: string, search = searchMovies) {
	const known = new Map<string, Movie | undefined>();
	return async (name: string, year: number | null) => {
		const key = `${name.toLowerCase()}|${year}`;
		if (known.has(key)) return known.get(key);
		const fits = (m?: Movie) => (m && (!year || !m.year || Math.abs(m.year - year) <= 1) ? m : undefined);
		const movie = fits(bestMatch(name, year, await search(name, apiKey))) ?? (year ? fits(bestMatch(name, year, await search(name, apiKey, fetch, year))) : undefined);
		known.set(key, movie);
		return movie;
	};
}
