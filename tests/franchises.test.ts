import { beforeEach, expect, it } from 'vitest';
import { shareText } from '../src/lib/game';
import { checkGuess } from '../src/lib/server/answers';
import { openDb, type DB } from '../src/lib/server/db';
import { addToFranchise, createFranchise, deleteFranchise, fillFranchise, findFranchises, removeFromFranchise, sameName, searchFranchises, setSongFranchises, songFranchises } from '../src/lib/server/franchises';
import { setSchedule } from '../src/lib/server/schedule';

let db: DB;
const DAY = '2027-01-01';
const film = (id: number, title: string) => ({ id, title, year: 2012, poster_path: null });
let asked: string[] = [];
let parts = [1, 2, 3];
/** Movies 1 to 3 are a collection; the rest are on their own. */
const fetcher = (async (url: string) => {
	asked.push(url.replace(/.*\/3\/|\?.*/g, ''));
	if (url.includes('/search/')) return Response.json({ results: [{ id: 77, name: 'The Avengers Collection' }, { id: 78, name: 'Other Collection' }] });
	const [, kind, id] = /\/(movie|collection)\/(\d+)/.exec(url)!;
	return Response.json(kind === 'movie' ? { belongs_to_collection: Number(id) <= 3 ? { id: 77, name: 'The Avengers Collection' } : null } : { parts: parts.map((n) => ({ ...film(n, `Avengers ${n}`), release_date: '2012-01-01' })) });
}) as unknown as typeof fetch;
const find = () => findFranchises(db, 'key', { fetcher });
const age = () => db.exec("UPDATE movies SET checked_at = '2020-01-01'; UPDATE franchises SET checked_at = '2020-01-01'");
const guess = (id: unknown) => { const r = checkGuess(db, DAY, id)!; return r.correct ? 'right' : r.close ? 'close' : 'wrong'; };
const only = () => songFranchises(db, 1)!.groups[0];

beforeEach(() => {
	asked = []; parts = [1, 2, 3];
	db = openDb(':memory:');
	db.exec(`INSERT INTO tracks (id, path, title, duration, mtime) VALUES (1, 'a', 'Theme', 60, 0), (2, 'b', 'Other', 60, 0);
		INSERT INTO movies (id, title, year) VALUES (1, 'Avengers 1', 2012), (4, 'Iron Man', 2008), (5, 'Up', 2009);
		INSERT INTO clips (id, track_id, movie_id, start_s, end_s, file) VALUES (1, 1, 1, 0, 30, 'x'), (2, 2, 5, 0, 30, 'y')`);
	setSchedule(db, DAY, 1);
});

it('fills franchises in by itself, and marks a guess from the same one as close', async () => {
	expect(guess(2)).toBe('wrong');
	await find();
	expect([1, 2, 3, 4, 5, null, '2'].map(guess)).toEqual(['right', 'close', 'close', 'wrong', 'wrong', 'wrong', 'wrong']);
	expect(only()).toMatchObject({ name: 'The Avengers', auto: true, songs: 1 });
	expect(songFranchises(db, 2)!.groups).toEqual([]);
	asked = [];
	await find();
	expect(asked).toEqual([]);
});
it('counts an extra right answer as right, not close', async () => {
	await find();
	db.exec('INSERT INTO track_movies VALUES (1, 2)');
	expect([guess(2), guess(3)]).toEqual(['right', 'close']);
});
it('picks up sequels later, but leaves out what was taken out by hand', async () => {
	await find();
	removeFromFranchise(db, only().id, 2);
	db.prepare("UPDATE franchises SET name = 'Avengers'").run();
	parts = [1, 2, 3, 6];
	age();
	await find();
	expect([guess(2), guess(6), only().name]).toEqual(['wrong', 'close', 'Avengers']);
	addToFranchise(db, only().id, film(2, 'Avengers 2'));
	expect(guess(2)).toBe('close');
});
it('lets a song use a hand-made franchise instead, and go back', async () => {
	await find();
	const id = createFranchise(db, 'Marvel', 1);
	addToFranchise(db, id, film(4, 'Iron Man'));
	expect([guess(2), guess(4)]).toEqual(['close', 'close']);
	setSongFranchises(db, 1, [id]);
	expect([guess(2), guess(4)]).toEqual(['wrong', 'close']);
	age();
	await find();
	expect(guess(2)).toBe('wrong');
	setSongFranchises(db, 1, []);
	expect([guess(2), guess(4)]).toEqual(['wrong', 'wrong']);
	setSongFranchises(db, 1, null);
	expect([guess(2), guess(4)]).toEqual(['close', 'wrong']);
	expect(deleteFranchise(db, only().id)).toBe(false);
	setSongFranchises(db, 2, [id]);
	expect(deleteFranchise(db, id)).toBe(true);
	expect(songFranchises(db, 2)).toMatchObject({ manual: false, groups: [] });
});
it('turns a hand-made one into the automatic one instead of making a second', async () => {
	const id = createFranchise(db, 'avengers', 1);
	addToFranchise(db, id, film(1, 'Avengers 1'));
	addToFranchise(db, id, film(2, 'Avengers 2'));
	addToFranchise(db, id, film(4, 'Iron Man'));
	await find();
	expect(songFranchises(db, 1)!.all).toEqual([{ id, name: 'avengers', movies: 3 }]);
	expect([guess(2), guess(3), guess(4)]).toEqual(['close', 'wrong', 'close']);
	parts = [1, 2, 3, 6];
	age();
	await find();
	expect([guess(3), guess(6)]).toEqual(['wrong', 'close']);
});
it('fills an empty hand-made one, and offers only collections not here yet', async () => {
	expect((await searchFranchises(db, 'a', 'key', fetcher)).map((c) => c.name)).toEqual(['The Avengers', 'Other']);
	const id = createFranchise(db, 'The Avengers', 1);
	expect(await fillFranchise(db, { id: 77, name: 'The Avengers Collection' }, 'key', fetcher)).toBe(id);
	expect(guess(3)).toBe('close');
	expect((await searchFranchises(db, 'a', 'key', fetcher)).map((c) => c.name)).toEqual(['Other']);
	expect([sameName(db, ' avengers')?.id, sameName(db, 'Avengers', id)]).toEqual([id, undefined]);
});
it('tries again after a failed lookup', async () => {
	await expect(findFranchises(db, 'key', { fetcher: (async () => new Response('', { status: 500 })) as unknown as typeof fetch })).rejects.toThrow();
	await find();
	expect(guess(2)).toBe('close');
});
it('shares a close guess as yellow', () => {
	expect(shareText([{ title: 'a', correct: false, close: true }, { title: 'b', correct: false }, { title: 'c', correct: true }], DAY)).toContain('🟨🟥🟩⬜⬜⬜');
});
