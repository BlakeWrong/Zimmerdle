import { beforeEach, expect, it } from 'vitest';
import { openDb, type DB } from '../src/lib/server/db';
import { movieFinder, parseList, planImport, saveImport } from '../src/lib/server/importlist';
import type { Movie } from '../src/lib/server/movies';
import { matchWanted } from '../src/lib/server/wanted';

const film = (id: number, title: string, year: number | null = 2000): Movie => ({ id, title, year, poster_path: null });
const FILMS = [film(1, 'Arrival', 2016), film(2, 'Hamnet', 2025), film(3, 'Jaws', 1975)];
const find = async (name: string) => FILMS.find((m) => m.title === name);
const plan = (text: string) => planImport(db, parseList(`movie,year,song,artist\n${text}`), find);
let db: DB;
beforeEach(() => { db = openDb(':memory:'); });
const arrive = (id: number, title: string, artist: string) => db.prepare("INSERT INTO tracks (id, path, title, artist, duration, mtime) VALUES (?, ?, ?, ?, 100, 0)").run(id, String(id), title, artist);

it('reads CSV with quotes, any column order, fences and Windows line ends', () => {
	expect(parseList('```csv\r\nSong,Artist,Year,Movie\r\n"Don\'t You, ""Forget""",Simple Minds,1985,"Good, Bad"\r\n\r\nB,C,,D\r\n```')).toEqual([
		{ title: 'Don\'t You, "Forget"', artist: 'Simple Minds', year: 1985, movie: 'Good, Bad' }, { title: 'B', artist: 'C', year: null, movie: 'D' }
	]);
	expect(parseList('movie\tyear\tsong\tartist\nA, B\t1999\tC\tD')).toEqual([{ movie: 'A, B', year: 1999, title: 'C', artist: 'D' }]);
});
it('reads JSON, and says when nothing could be read', () => {
	expect(parseList('{"songs":[{"film":"Up","year":2009,"title":"Married Life","artist":"Michael Giacchino"}]}')).toEqual([{ movie: 'Up', year: 2009, title: 'Married Life', artist: 'Michael Giacchino' }]);
	expect(() => parseList('[{]')).toThrow('mistake');
	expect(() => parseList('hello there')).toThrow('first line');
	expect(() => parseList('')).toThrow('No songs');
});
it('says what each row would do, and changes nothing', async () => {
	arrive(1, 'Daylight', 'Ann & Max Richter');
	db.exec("INSERT INTO movies (id, title) VALUES (1, 'Arrival'); INSERT INTO track_movies VALUES (1, 1); INSERT INTO wanted (movie_id, title, artist, album) VALUES (1, 'Asked', 'X', 'Some album')");
	const items = await plan('Arrival,2016,Daylight,Max Richter\nHamnet,2025,Daylight,Max Richter\nArrival,2016,Asked,X\nJaws,1975,New,Y\nJaws,1975,new,Y\nNope,1,Song,Z\nJaws,1975,Main Title (Theme from Jaws),John Williams\nJaws,1975,Lonely,');
	expect(items.map((i) => i.status)).toEqual(['library', 'link', 'requested', 'new', 'repeat', 'no-movie', 'new', 'incomplete']);
	expect(db.prepare('SELECT COUNT(*) FROM wanted').pluck().get()).toBe(1);
});
it('downloads a song in two movies once, and both are right when it arrives', async () => {
	const out = saveImport(db, await plan('Arrival,2016,Daylight,Max Richter\nHamnet,2025,Daylight,Max Richter\nJaws,1975,Shark,Y'));
	expect([out.requested, out.linked, out.download.map((d) => d.title), out.copies]).toEqual([3, 0, ['Daylight', 'Shark'], [{ id: 2, of: 1 }]]);
	expect(saveImport(db, await plan('Arrival,2016,Daylight,Max Richter')).requested).toBe(0); // importing again adds nothing
	arrive(7, 'Daylight', 'Ann & Max Richter');
	expect(matchWanted(db)).toHaveLength(2);
	expect(db.prepare('SELECT track_id, movie_id FROM track_movies').all()).toEqual([{ track_id: 7, movie_id: 2 }]);
	expect(saveImport(db, await plan('Jaws,1975,Daylight,Max Richter')).linked).toBe(1);
	expect(db.prepare('SELECT COUNT(*) FROM track_movies').pluck().get()).toBe(2);
});
it('looks again by year when the right movie isn’t among the first results, and remembers', async () => {
	const asked: (number | undefined)[] = [];
	const finder = movieFinder('k', async (_q, _k, _f, year) => { asked.push(year); return year ? [film(9, 'Drive', 2011)] : [film(8, 'Drive', 1997)]; });
	expect((await finder('Drive', 2011))?.id).toBe(9);
	expect((await finder('drive', 2011))?.id).toBe(9);
	expect(asked).toEqual([undefined, 2011]);
	expect(await movieFinder('k', async () => [film(8, 'Drive', 1997)])('Drive', 2011)).toBeUndefined();
});
it('keeps each movie’s "Main Title" apart', async () => {
	const add = (id: number, title: string, album: string | null) => db.prepare("INSERT INTO tracks (id, path, title, artist, album, duration, mtime) VALUES (?, ?, ?, 'John Williams', ?, 100, 0)").run(id, `S/${id}.flac`, title, album);
	add(1, 'Main Title (From "Hamnet")', null);
	const rows = 'Jaws,1975,Main Title,John Williams\nArrival,2016,Main Title,John Williams\nHamnet,2025,Main Title,John Williams';
	const items = await plan(rows);
	expect(items.map((i) => i.status)).toEqual(['new', 'new', 'link']);
	const { download, copies } = saveImport(db, items);
	expect([download.length, copies]).toEqual([2, []]); // one download each, not shared
	const [jaws, arrival] = download.map((d) => d.id);
	add(2, 'Main Title', 'Best of John Williams');
	expect(matchWanted(db)).toEqual([]); // could be anyone's
	add(3, "Main Title From 'Jaws'", null);
	expect(matchWanted(db, new Map([[arrival, 'S/3.flac']])).map((m) => m.movie)).toEqual(['Jaws']); // downloaded for Arrival, but says Jaws
	expect(matchWanted(db, new Map([[arrival, 'S/2.flac']])).map((m) => m.movie)).toEqual(['Arrival']);
	expect(db.prepare('SELECT id, track_id FROM wanted ORDER BY id').all()).toEqual([{ id: jaws, track_id: 3 }, { id: arrival, track_id: 2 }]);
	db.exec("UPDATE tracks SET title = 'Main Title (From \"Superman\")' WHERE id = 3"); // replaced by a later download
	matchWanted(db);
	expect(db.prepare('SELECT track_id FROM wanted WHERE id = ?').pluck().get(jaws)).toBeNull();
});
