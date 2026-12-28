import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openDb, type DB } from '../src/lib/server/db';
import { takeVersions, unusedAlbum, useVersion, versionDownload } from '../src/lib/server/versions';
import { linkWanted, matchWanted } from '../src/lib/server/wanted';

let db: DB;
beforeEach(() => {
	db = openDb(':memory:');
	db.exec(`INSERT INTO tracks (id, path, title, artist, album, duration, mtime) VALUES (1, 'old', 'Daylight (cover)', 'Nobody', 'Singles', 60, 1), (2, 'new', 'Daylight', 'Max', 'Blue', 90, 2), (3, 'other', 'Else', 'X', 'Y', 50, 3);
		INSERT INTO movies (id, title) VALUES (1, 'Arrival'), (2, 'Hamnet');
		INSERT INTO clips (id, track_id, movie_id, start_s, end_s, file) VALUES (1, 1, 1, 0, 30, 'x'), (2, 3, 2, 0, 30, 'z')`);
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.SONG_REQUEST_URL; });
const track = (id: number) => db.prepare('SELECT path, duration, version_of, version_job FROM tracks WHERE id = ?').get(id) as any;
const outdated = () => !!db.prepare('SELECT c.cut_from <> t.path FROM clips c JOIN tracks t ON t.id = c.track_id WHERE c.id = 1').pluck().get();
const names = () => db.prepare('SELECT title, artist FROM song_names WHERE track_id = 1').get();
function job(body: object) {
	process.env.SONG_REQUEST_URL = 'http://x';
	db.exec("UPDATE tracks SET version_job = 'j' WHERE id = 1");
	vi.stubGlobal('fetch', async () => Response.json({ id: 'j', error: null, completed_at: new Date().toISOString(), ...body }));
}

it('swaps the file and keeps the song, there and back', () => {
	expect(useVersion(db, 1, 2)).toBe(true);
	expect(track(1)).toMatchObject({ path: 'new', duration: 90, version_of: null });
	expect(track(2)).toMatchObject({ path: 'old', duration: 60, version_of: 1 });
	expect(names()).toEqual({ title: 'Daylight (cover)', artist: 'Nobody' });
	expect(outdated()).toBe(true);
	expect(useVersion(db, 1, 2)).toBe(true);
	expect(track(1).path).toBe('old');
	expect(outdated()).toBe(false);
});
it('never takes over a song that has clips, or another song’s version', () => {
	expect(useVersion(db, 1, 3)).toBe(false);
	useVersion(db, 1, 2);
	expect(useVersion(db, 3, 2)).toBe(false);
	expect(track(3).path).toBe('other');
});
it('moves a request that had claimed the new file', () => {
	db.exec("INSERT INTO wanted (id, movie_id, title) VALUES (1, 1, 'Daylight'), (2, 2, 'Daylight')");
	linkWanted(db, 1, 1);
	linkWanted(db, 2, 2);
	useVersion(db, 1, 2);
	expect(db.prepare('SELECT track_id, chosen FROM wanted').all()).toEqual([{ track_id: 1, chosen: 1 }, { track_id: 1, chosen: 1 }]);
	expect(db.prepare('SELECT movie_id FROM track_movies WHERE track_id = 1').pluck().all()).toEqual([2]);
});
it('does not give an earlier version to a new request, unless picked by hand', () => {
	useVersion(db, 1, 2);
	db.exec("INSERT INTO wanted (id, movie_id, title, artist) VALUES (1, 2, 'Daylight (cover)', 'Nobody')");
	expect(matchWanted(db)).toEqual([]);
	linkWanted(db, 1, 2);
	expect(track(2).version_of).toBe(null);
});
it('finds an album name no copy has', () => {
	expect(unusedAlbum(db, ['Daylight'], 'Memoryhouse')).toBe('Memoryhouse');
	expect(unusedAlbum(db, ['Daylight'], 'Blue')).toBe('Blue (version 2)');
	db.exec("INSERT INTO tracks (path, title, album, duration, mtime) VALUES ('q', 'Daylight', 'blue: Version 2', 1, 1)");
	expect(unusedAlbum(db, ['Daylight'], 'Blue')).toBe('Blue (version 3)');
});
it('switches when the download is in the library', async () => {
	job({ status: 'downloading' });
	await takeVersions(db);
	expect(track(1).path).toBe('old');
	job({ status: 'completed', final_path: '/music/not-scanned-yet' });
	await takeVersions(db);
	expect(track(1).version_job).toBe('j');
	job({ status: 'completed', final_path: '/music/new' });
	await takeVersions(db);
	expect(track(1)).toMatchObject({ path: 'new', version_job: null });
});
it('does not take a file the downloader already had for the one picked', async () => {
	job({ status: 'completed', final_path: '/music/new', error: 'Already exists: new' });
	await takeVersions(db);
	expect(track(1).path).toBe('old');
	expect(await versionDownload(db, 1)).toMatchObject({ state: 'unmatched' });
	expect(await versionDownload(db, 2)).toBe(null);
});
it('marks clips when the new file overwrote the old one', async () => {
	job({ status: 'completed', final_path: '/music/old' });
	await takeVersions(db);
	expect(track(1)).toMatchObject({ path: 'old', version_job: null });
	expect(outdated()).toBe(true);
});
