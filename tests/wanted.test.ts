import { beforeEach, expect, it } from 'vitest';
import { openDb, type DB } from '../src/lib/server/db';
import { matchWanted, normalize, withoutCopies } from '../src/lib/server/wanted';

let db: DB;
beforeEach(() => {
	db = openDb(':memory:');
	db.prepare("INSERT INTO movies (id, title) VALUES (1, 'Up'), (2, 'Interstellar')").run();
});
let n = 0;
const track = (title: string, album: string, artist: string, duration: number) =>
	db.prepare('INSERT INTO tracks (path, title, album, artist, duration, mtime) VALUES (?, ?, ?, ?, ?, 0)').run(`f${n++}`, title, album, artist, duration).lastInsertRowid;
const want = (movie: number, title: string, artist: string, duration: number, album = 'Album') =>
	db.prepare('INSERT INTO wanted (movie_id, title, artist, album, duration) VALUES (?, ?, ?, ?, ?)').run(movie, title, artist, album, duration);
const linked = () => (db.prepare('SELECT track_id FROM wanted').all() as { track_id: number | null }[]).map((w) => w.track_id);

it('normalizes titles', () => {
	expect(normalize('Won’t Back Down (feat. X) [Remix]')).toBe('wont back down');
	expect(normalize('Amélie & Co.')).toBe('amelie and co');
	expect(normalize('(Intro)')).toBe('intro');
});
it('matches despite tag differences, once', () => {
	want(2, 'Cornfield Chase', 'Hans Zimmer', 126.96);
	const id = track('Cornfield Chase (Bonus)', 'Interstellar: OST', 'Zimmer, Hans', 127.4);
	expect(matchWanted(db)).toEqual([{ title: 'Cornfield Chase', movie: 'Interstellar' }]);
	expect(linked()).toEqual([id]);
	expect(matchWanted(db)).toEqual([]);
});
it('rejects a wrong length, or a title with nothing else in common', () => {
	want(2, 'Main Title', 'Hans Zimmer', 120);
	track('Main Title', 'Interstellar', 'Hans Zimmer', 200);
	track('Main Title', 'Jaws', 'John Williams', 120);
	expect(matchWanted(db)).toEqual([]);
});
it('needs whole words for short movie names, and prefers the right album', () => {
	want(1, 'Theme', 'Michael Giacchino', 100);
	track('Theme', 'Superman', 'Someone', 100);
	expect(matchWanted(db)).toEqual([]);
	track('Theme', 'Best Of', 'Michael Giacchino', 100);
	const right = track('Theme', 'Up (Soundtrack)', 'Michael Giacchino', 102);
	matchWanted(db);
	expect(linked()).toEqual([right]);
});
it('lists a recording once, however many albums it is on', () => {
	const song = (title: string, artist: string, duration: number, album: string) => ({ title, artist, album, duration, url: null });
	const songs = [song('Daylight', 'Max', 371, 'A'), song('Daylight', 'Max', 371.4, 'B'), song('Daylight', 'Max', 396, 'C'), song('Daylight', 'Anna', 371, 'D')];
	expect(withoutCopies(songs).map((s) => s.album)).toEqual(['A', 'C', 'D']);
});
