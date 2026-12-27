import { shareArtist } from '../artists';
import type { DB } from './db';

export interface AlbumResult { id: number; name: string; artist: string; tracks: number }
export interface SongResult { title: string; artist: string; album: string; /** Null when the version isn't known. */ duration: number | null; url: string | null }

/** Lowercase, and drop accents, punctuation and bracketed extras like "(From ...)". */
export function normalize(s: string): string {
	const plain = s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '');
	const clean = (x: string) => x.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
	return clean(plain.replace(/[([][^)\]]*[)\]]/g, ' ')) || clean(plain);
}

interface Row { id: number; title: string; artist: string | null; album: string | null; duration: number | null }

/**
 * Link wanted songs to files that have arrived. The title must match, and so must the
 * length; short or generic titles ("Main Title") would otherwise match the wrong film.
 */
export function matchWanted(db: DB): { title: string; movie: string }[] {
	const wanted = db
		.prepare(
			`SELECT w.id, w.title, w.artist, w.album, w.duration, m.title AS movie FROM wanted w
			 JOIN movies m ON m.id = w.movie_id WHERE w.track_id IS NULL`
		)
		.all() as (Row & { movie: string })[];
	if (!wanted.length) return [];
	const byTitle = new Map<string, Row[]>();
	for (const t of db.prepare('SELECT id, title, artist, album, duration FROM tracks WHERE missing = 0').all() as Row[]) {
		const key = normalize(t.title);
		byTitle.set(key, [...(byTitle.get(key) ?? []), t]);
	}
	const link = db.prepare('UPDATE wanted SET track_id = ? WHERE id = ?');
	// A song requested for several movies is right for all of them. The first one stays its main movie.
	const share = db.prepare(`INSERT OR IGNORE INTO track_movies (track_id, movie_id)
		SELECT track_id, movie_id FROM wanted WHERE track_id = @id AND movie_id <> (SELECT movie_id FROM wanted WHERE track_id = @id ORDER BY id LIMIT 1)`);
	const matched: { title: string; movie: string }[] = [];
	for (const w of wanted) {
		const best = (byTitle.get(normalize(w.title)) ?? [])
			.map((t) => {
				const album = normalize(t.album ?? '');
				const sameAlbum = !!album && (` ${album} `.includes(` ${normalize(w.movie)} `) || album === normalize(w.album ?? ''));
				const sameArtist = shareArtist(t.artist, w.artist);
				const off = w.duration === null ? 0 : Math.abs(t.duration! - w.duration);
				return { t, off, score: Number(sameAlbum) * 2 + Number(sameArtist) };
			})
			.filter((c) => c.score > 0 && c.off <= 4)
			.sort((a, b) => b.score - a.score || a.off - b.off)[0];
		if (!best) continue;
		link.run(best.t.id, w.id);
		share.run({ id: best.t.id });
		matched.push({ title: w.title, movie: w.movie });
	}
	return matched;
}

async function itunes(path: string, params: Record<string, string>) {
	const res = await fetch(`https://itunes.apple.com/${path}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(8000) });
	if (!res.ok) throw new Error(`Album search failed (${res.status})`);
	return ((await res.json()) as { results: Record<string, any>[] }).results;
}

export async function searchAlbums(movie: string): Promise<AlbumResult[]> {
	const results = await itunes('search', { media: 'music', entity: 'album', limit: '25', term: `${movie} soundtrack` });
	const name = normalize(movie);
	return results
		.map((r) => ({ id: r.collectionId, name: r.collectionName, artist: r.artistName, tracks: r.trackCount }))
		// Albums named after the film first, then fuller albums ahead of singles and covers.
		.sort((a, b) => Number(normalize(b.name).startsWith(name)) - Number(normalize(a.name).startsWith(name)) || b.tracks - a.tracks)
		.slice(0, 12);
}

const toSongs = (results: Record<string, any>[]): SongResult[] =>
	results
		.filter((r) => r.wrapperType === 'track' && r.kind === 'song')
		.map((r) => ({ title: r.trackName, artist: r.artistName, album: r.collectionName, duration: r.trackTimeMillis / 1000, url: r.trackViewUrl ?? null }));

export const albumSongs = async (id: number) => toSongs(await itunes('lookup', { id: String(id), entity: 'song', limit: '200' }));

/** Any song, for ones a movie uses that aren't on its album. */
export async function searchSongs(query: string): Promise<SongResult[]> {
	return withoutCopies(toSongs(await itunes('search', { media: 'music', entity: 'song', limit: '60', term: query }))).slice(0, 30);
}
/** The same recording comes back once for every album it's on; keep the first. */
export const withoutCopies = (songs: SongResult[]) =>
	songs.filter((s, i) => songs.findIndex((o) => normalize(o.title) === normalize(s.title) && normalize(o.artist) === normalize(s.artist) && Math.abs((o.duration ?? 0) - (s.duration ?? 0)) <= 2) === i);
