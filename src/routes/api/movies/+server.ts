import { error, json } from '@sveltejs/kit';
import { tmdbKey } from '#lib/server/app.ts';
import { searchMovies, type Movie } from '#lib/server/movies.ts';
import type { RequestHandler } from './$types';

const cache = new Map<string, Movie[]>();

export const GET: RequestHandler = async ({ url }) => {
	const q = (url.searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 80);
	if (q.length < 2) return json([]);
	if (!tmdbKey) error(503, 'TMDB_API_KEY is not set');
	let movies = cache.get(q);
	if (!movies) {
		movies = await searchMovies(q, tmdbKey).catch(() => error(502, 'Movie search is unavailable'));
		if (cache.size >= 2000) cache.delete(cache.keys().next().value!);
		cache.set(q, movies);
	}
	return json(movies);
};
