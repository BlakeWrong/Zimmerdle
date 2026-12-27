import { error, json } from '@sveltejs/kit';
import { albumSongs, searchAlbums, searchSongs } from '#lib/server/wanted.ts';
import { filmSongs, type FilmSong } from '#lib/server/appearances.ts';
import type { RequestHandler } from './$types';

/** Kept while the server runs: they rarely change, and Wikipedia limits how often it can be asked. */
const used = new Map<string, FilmSong[]>();

/** ?movie=Title lists soundtrack albums; ?id=123 lists one album's songs; ?song=words finds any song;
 *  ?uses=Title&year=2016 lists songs the movie uses, on an album or not. */
export const GET: RequestHandler = async ({ url }) => {
	const id = Number(url.searchParams.get('id'));
	const movie = url.searchParams.get('movie') ?? '';
	const song = url.searchParams.get('song')?.trim();
	if (song) return json(await searchSongs(song).catch(() => error(502, 'Song search is unavailable right now')));
	const uses = url.searchParams.get('uses');
	if (uses) {
		const year = Number(url.searchParams.get('year')) || null;
		const key = `${uses}|${year}`;
		try {
			const songs = used.get(key) ?? (await filmSongs(uses, year));
			used.set(key, songs);
			return json(songs);
		} catch (e) {
			console.error('film songs failed:', (e as Error).message);
			error(502, 'Song lookup is unavailable right now');
		}
	}
	if (!id && !movie) error(400, 'Pick a movie first');
	return json(await (id ? albumSongs(id) : searchAlbums(movie)).catch(() => error(502, 'Album search is unavailable right now')));
};
