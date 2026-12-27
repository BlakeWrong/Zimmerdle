import { beforeEach, expect, it, vi } from 'vitest';
import { openDb, type DB } from '../src/lib/server/db';
import { linkWanted, matchWanted, normalize, sameDownload, storePreview, withoutCopies } from '../src/lib/server/wanted';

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
it('accepts the file downloaded for a song when only its title is written differently', () => {
	const cases: [string, string, string, string, string | null, number, boolean][] = [
		['James Bond Theme', 'John Barry', 'The James Bond Theme', 'John Barry', 'Singles', 121, true],
		['The Godfather Waltz (Main Title)', 'Nino Rota', 'Main Title', 'Nino Rota', 'Singles', 185, true],
		['Halloween Theme (Main Title)', 'John Carpenter', 'Halloween Theme / Main Title', 'John Carpenter', 'Halloween', 175, true],
		['The Murder', 'Bernard Herrmann', 'The Murder from "Psycho"', 'Bernard Herrmann', 'Psycho (The Complete Original Motion Picture Score)', 63, true],
		['How Far I’ll Go', 'Auli’i Cravalho', 'How Far I\'ll Go (Moana OST) by Auli\'i Cravalho (cover by) Just No One', 'Just No One', null, 77, false],
		['Also sprach Zarathustra', 'Richard Strauss', 'Also sprach Zarathustra – Herbert von Karajan, 1974', 'Richard Strauss', null, 2110, false],
		['Time Warp', 'Richard O’Brien', 'The Time Warp', 'Richard O’Brien & Little Nell', 'The Rocky Horror Picture Show (karaoke)', 199, false],
		['The Ecstasy of Gold', 'Ennio Morricone', 'The Ecstasy Of Gold - Theremin  Voice', 'Ennio Morricone', 'Ennio Morricone Remixes', 168, false],
		['Live and Let Die', 'Wings', 'Live and Let Die (Main Title)', 'Wings', 'Singles', 190, true],
		['Circle of Life', 'Elton John', 'Hakuna Matata', 'Elton John', 'Singles', 190, false]
	];
	const files = new Map<number, string>();
	const want = db.prepare("INSERT INTO wanted (movie_id, title, artist, album) VALUES (1, ?, ?, '')");
	for (const [title, artist, got, by, album, seconds] of cases) {
		const path = db.prepare('SELECT path FROM tracks WHERE id = ?').pluck().get(track(got, album as string, by, seconds)) as string;
		files.set(Number(want.run(title, artist).lastInsertRowid), path);
	}
	matchWanted(db, files);
	expect(linked().map((id) => id !== null)).toEqual(cases.map((c) => c[6]));
});
it('takes a version picked by hand as it is, for every movie waiting on it', () => {
	const insert = db.prepare("INSERT INTO wanted (movie_id, title, artist, album, import_id, import_line, job_id, chosen) VALUES (?, ?, 'A', '', 'i', ?, ?, ?)");
	insert.run(1, 'Main Title', 0, 'j', 1); insert.run(2, 'Main Title', 0, 'j', 1); insert.run(1, 'Other', 1, null, 0);
	expect([sameDownload(db, 1), sameDownload(db, 3)]).toEqual([[1, 2], [3]]);
	const id = track('Something (From "Jaws")', 'Jaws (Soundtrack)', 'B', 5000);
	const path = db.prepare('SELECT path FROM tracks').pluck().get() as string;
	expect(matchWanted(db, new Map([[1, path], [2, path]]))).toHaveLength(2);
	matchWanted(db); // and it isn't taken back for naming another movie
	expect(linked()).toEqual([id, id, null]);
	expect(db.prepare('SELECT movie_id FROM track_movies').pluck().all()).toEqual([2]);
	linkWanted(db, 3, Number(id));
	expect(linked()).toEqual([id, id, id]);
});
it('finds a sample of the same recording, not another version', async () => {
	const song = (trackName: string, artistName: string, seconds: number, previewUrl: string) => ({ trackName, artistName, trackTimeMillis: seconds * 1000, previewUrl });
	vi.stubGlobal('fetch', async () => Response.json({ results: [
		song('The Ecstasy of Gold', 'Metallica', 173, 'cover'), song('The Ecstasy of Gold', 'Ennio Morricone', 203, 'long'), song('The Ecstasy of Gold', 'Ennio Morricone', 174, 'right'), song('The Trio', 'Ennio Morricone', 173, 'other')
	] }));
	const title = 'Morricone: The Ecstasy Of Gold (From "The Good, The Bad And The Ugly")';
	expect(await storePreview(title, 'Ennio Morricone & Czech National Symphony Orchestra, Prague', 173)).toBe('right');
	expect(await storePreview(title, 'Ennio Morricone', 90)).toBeNull();
	expect(await storePreview(title, 'Ennio Morricone', null)).toBeNull();
	vi.unstubAllGlobals();
});
