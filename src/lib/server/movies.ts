import type { DB } from './db';

export interface Movie {
	id: number;
	title: string;
	year: number | null;
	poster_path: string | null;
}

/** "Interstellar (Original Motion Picture Soundtrack) [Expanded Edition]" -> "Interstellar" */
export function movieFromAlbum(album: string): string {
	return album
		.replace(/\s*[([][^)\]]*(soundtrack|score|motion picture|music from|edition|deluxe|remaster)[^)\]]*[)\]]/gi, '')
		.replace(/\s*[-–—:,]?\s*\b(the\s+)?(original\s+)?(motion picture|film|movie)?\s*(soundtrack|score)\b.*$/i, '')
		.replace(/\s*[-–—:,]\s*(original\s+)?(music from|motion picture).*$/i, '')
		.trim();
}

export function saveMovie(db: DB, m: Movie) {
	db.prepare(
		`INSERT INTO movies (id, title, year, poster_path) VALUES (@id, @title, @year, @poster_path)
		 ON CONFLICT(id) DO UPDATE SET title = excluded.title, year = excluded.year, poster_path = excluded.poster_path`
	).run({ id: m.id, title: m.title, year: m.year ?? null, poster_path: m.poster_path ?? null });
}

export async function searchMovies(query: string, apiKey: string, fetcher = fetch, year?: number): Promise<Movie[]> {
	const url = new URL('https://api.themoviedb.org/3/search/movie');
	url.search = new URLSearchParams({ query, include_adult: 'false', api_key: apiKey, ...(year ? { year: String(year) } : {}) }).toString();
	const res = await fetcher(url, { signal: AbortSignal.timeout(8000) });
	if (!res.ok) throw new Error(`TMDB search failed (${res.status})`);
	const { results } = (await res.json()) as {
		results: { id: number; title: string; release_date?: string; poster_path: string | null }[];
	};
	return results.slice(0, 10).map((m) => ({
		id: m.id,
		title: m.title,
		year: m.release_date ? Number(m.release_date.slice(0, 4)) : null,
		poster_path: m.poster_path
	}));
}
