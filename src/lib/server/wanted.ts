import { artistNames, shareArtist } from '../artists';
import { baseTitle, claimsMovie, isGeneric, looksLike, namesMovie, normalize } from '../titles';
import type { DB } from './db';

export interface AlbumResult { id: number; name: string; artist: string; tracks: number }
export interface SongResult { title: string; artist: string; album: string; /** Null when the version isn't known. */ duration: number | null; url: string | null }

export { normalize };

interface Row { id: number; path?: string; title: string; artist: string | null; album: string | null; duration: number | null }

/** How sure it is that a file with a generic title is from a movie: 0 is no. `own` is a file that was downloaded for it. */
export function genericScore(t: { title: string; album: string | null }, movie: string, own = false): number {
	if (namesMovie(`${t.title} / ${t.album ?? ''}`, movie)) return own ? 5 : 4;
	return own && !claimsMovie(t.title, t.album) ? 3 : 0;
}

/** Marks a request as arrived. A song requested for several movies is right for all of them; the first stays its main movie. */
export function linkWanted(db: DB, id: number, trackId: number) {
	db.prepare('UPDATE wanted SET track_id = ? WHERE id = ?').run(trackId, id);
	db.prepare('UPDATE tracks SET version_of = NULL WHERE id = ?').run(trackId); // now a song in its own right
	db.prepare(`INSERT OR IGNORE INTO track_movies (track_id, movie_id)
		SELECT track_id, movie_id FROM wanted WHERE track_id = @t AND movie_id <> (SELECT movie_id FROM wanted WHERE track_id = @t ORDER BY id LIMIT 1)`).run({ t: trackId });
}

/** A request, with any others waiting on the same download: the same song for other movies. */
export const sameDownload = (db: DB, id: number) =>
	db.prepare(`SELECT o.id FROM wanted w JOIN wanted o ON o.id = w.id OR (o.track_id IS NULL AND o.import_id = w.import_id AND o.import_line = w.import_line)
		WHERE w.id = ? ORDER BY o.id`).pluck().all(id) as number[];

/**
 * Link wanted songs to files that have arrived. The title must match, and so must the length if it's known.
 * Generic titles ("Main Title") must also name the movie, or be in `files`: what was downloaded for each request.
 * For other songs, `files` allows for a title that's written differently.
 */
export function matchWanted(db: DB, files = new Map<number, string>()): { title: string; movie: string }[] {
	// A later download can take the place of a file with the same name. Then the earlier request is open again.
	const arrived = db.prepare(`SELECT w.id, w.title, m.title AS movie, t.title AS track, t.album FROM wanted w JOIN movies m ON m.id = w.movie_id JOIN tracks t ON t.id = w.track_id
		WHERE NOT w.chosen AND t.path NOT LIKE '%Zimmerdle uploads/%' AND NOT EXISTS (SELECT 1 FROM clips WHERE track_id = t.id)`).all() as { id: number; title: string; movie: string; track: string; album: string | null }[];
	for (const w of arrived)
		if (isGeneric(w.title) && claimsMovie(w.track, w.album) && !namesMovie(`${w.track} / ${w.album ?? ''}`, w.movie))
			db.prepare('UPDATE wanted SET track_id = NULL WHERE id = ?').run(w.id);

	const wanted = db
		.prepare(
			`SELECT w.id, w.title, w.artist, w.album, w.duration, w.movie_id, w.job_id, m.title AS movie FROM wanted w
			 JOIN movies m ON m.id = w.movie_id WHERE w.track_id IS NULL`
		)
		.all() as (Row & { movie: string; movie_id: number; job_id: string | null })[];
	if (!wanted.length) return [];
	const tracks = db.prepare('SELECT id, path, title, artist, album, duration FROM tracks WHERE missing = 0 AND version_of IS NULL').all() as (Row & { path: string })[];
	const byTitle = Map.groupBy(tracks, (t) => (isGeneric(t.title) ? baseTitle(t.title) : normalize(t.title)));
	const taken = db.prepare('SELECT 1 FROM wanted WHERE track_id = ? AND movie_id <> ?');
	const matched: { title: string; movie: string }[] = [];
	for (const w of wanted) {
		const generic = isGeneric(w.title);
		const file = files.get(w.id);
		const got = file ? tracks.find((t) => t.path === file || t.path.endsWith(`/${file}`)) : undefined;
		if (got && w.job_id) { // picked by hand
			linkWanted(db, w.id, got.id);
			matched.push({ title: w.title, movie: w.movie });
			continue;
		}
		// A file that's only called "Main Title" could still be another movie's.
		const fits = (t: Row) => shareArtist(t.artist, w.artist) && looksLike(t, w.title)
			&& (!isGeneric(t.title) || !!genericScore(t, w.movie, true)) && !(isGeneric(t.title) && taken.get(t.id, w.movie_id));
		const own = got && (generic || fits(got)) ? got : undefined;
		const named = byTitle.get(generic ? baseTitle(w.title) : normalize(w.title)) ?? [];
		const best = [...new Set(own ? [own, ...named] : named)]
			.map((t) => {
				const album = normalize(t.album ?? '');
				const sameAlbum = !!album && (` ${album} `.includes(` ${normalize(w.movie)} `) || album === normalize(w.album ?? ''));
				const sameArtist = shareArtist(t.artist, w.artist);
				const off = w.duration === null || t === own ? 0 : Math.abs(t.duration! - w.duration);
				let score = Number(sameAlbum) * 2 + Number(sameArtist);
				if (generic) {
					const sure = genericScore(t, w.movie, t === own);
					// Without a name to go by, the right length and artist will do, as long as no other movie has it.
					const likely = w.duration !== null && score > 0 && !claimsMovie(t.title, t.album);
					score = sure >= 4 || ((sure || likely || sameAlbum) && !taken.get(t.id, w.movie_id)) ? sure * 4 + score : 0;
				}
				return { t, off, score };
			})
			.filter((c) => c.score > 0 && c.off <= 4)
			.sort((a, b) => b.score - a.score || a.off - b.off)[0];
		if (!best) continue;
		linkWanted(db, w.id, best.t.id);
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

/** A sample of a recording from a store's catalog. The length has to match too, so it isn't of another version. */
export async function storePreview(title: string, artist: string, seconds: number | null): Promise<string | null> {
	if (!seconds) return null;
	const name = normalize(title);
	// "Morricone: The Ecstasy of Gold" and "The Ecstasy of Gold" are the same piece.
	const same = (other: string) => ` ${name} `.includes(` ${normalize(other)} `) || ` ${normalize(other)} `.includes(` ${name} `);
	const results = (await Promise.all(artistNames(artist).slice(0, 2).map((who) =>
		itunes('search', { media: 'music', entity: 'song', limit: '50', term: `${name} ${who}` })))).flat();
	const match = results
		.filter((r) => r.previewUrl && same(r.trackName) && shareArtist(r.artistName, artist) && Math.abs(r.trackTimeMillis / 1000 - seconds) <= 2)
		.sort((a, b) => Math.abs(a.trackTimeMillis / 1000 - seconds) - Math.abs(b.trackTimeMillis / 1000 - seconds))[0];
	return match?.previewUrl ?? null;
}
