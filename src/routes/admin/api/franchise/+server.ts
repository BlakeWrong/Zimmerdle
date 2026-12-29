import { error, json } from '@sveltejs/kit';
import { db, tmdbKey } from '#lib/server/app.ts';
import { addSongFranchise, addToFranchise, createFranchise, deleteFranchise, fillFranchise, removeFromFranchise, sameName, searchFranchises, setSongFranchises } from '#lib/server/franchises.ts';
import type { RequestHandler } from './$types';

const exists = (table: 'tracks' | 'franchises', id: unknown): number =>
	Number.isInteger(id) && db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id) ? (id as number) : error(404, table === 'tracks' ? 'No such song' : 'That franchise is gone');
function named(input: unknown, id = 0): string {
	const name = typeof input === 'string' ? input.trim().slice(0, 80) : '';
	if (!name) error(400, 'Give it a name first');
	const same = sameName(db, name, id);
	return same ? error(400, `You already have a franchise called ${same.name}`) : name;
}

/** Ready-made ones that could be added. */
export const GET: RequestHandler = async ({ url }) => {
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 80);
	if (q.length < 2 || !tmdbKey) return json([]);
	return json(await searchFranchises(db, q, tmdbKey).catch(() => error(502, 'Franchise search is unavailable')));
};

/** Make a franchise, or bring in a ready-made one, for a song. */
export const POST: RequestHandler = async ({ request }) => {
	const { trackId, name, collection } = await request.json();
	if (collection) {
		exists('tracks', trackId);
		if (!Number.isInteger(collection.id) || typeof collection.name !== 'string' || !collection.name) error(400, 'Bad franchise');
		const id = await fillFranchise(db, collection, tmdbKey).catch(() => error(502, 'Couldn’t get that franchise. Try again.'));
		addSongFranchise(db, trackId, id);
		return json({ id });
	}
	return json({ id: createFranchise(db, named(name), exists('tracks', trackId)) });
};

/** Choose a song's franchises; null for automatic. */
export const PUT: RequestHandler = async ({ request }) => {
	const { trackId, ids } = await request.json();
	if (ids !== null && !(Array.isArray(ids) && ids.every(Number.isInteger))) error(400, 'Bad franchises');
	setSongFranchises(db, exists('tracks', trackId), ids);
	return json({ ok: true });
};

/** Rename one, or add or remove a movie. */
export const PATCH: RequestHandler = async ({ request }) => {
	const { id, name, add, remove } = await request.json();
	exists('franchises', id);
	if (name !== undefined) db.prepare('UPDATE franchises SET name = ? WHERE id = ?').run(named(name, id), id);
	if (add !== undefined) {
		if (!Number.isInteger(add?.id) || !add.title) error(400, 'Pick a movie first');
		addToFranchise(db, id, add);
	}
	if (Number.isInteger(remove)) removeFromFranchise(db, id, remove);
	return json({ ok: true });
};

export const DELETE: RequestHandler = async ({ request }) => {
	const { id } = await request.json();
	if (!deleteFranchise(db, exists('franchises', id))) error(400, 'This one is filled in automatically, so it can’t be deleted');
	return json({ ok: true });
};
