import { error, json } from '@sveltejs/kit';
import { albumSongs, searchAlbums } from '#lib/server/wanted.ts';
import type { RequestHandler } from './$types';

/** ?movie=Title lists soundtrack albums; ?id=123 lists one album's songs. */
export const GET: RequestHandler = async ({ url }) => {
	const id = Number(url.searchParams.get('id'));
	const movie = url.searchParams.get('movie') ?? '';
	if (!id && !movie) error(400, 'Pick a movie first');
	return json(await (id ? albumSongs(id) : searchAlbums(movie)).catch(() => error(502, 'Album search is unavailable right now')));
};
