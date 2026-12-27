import { beforeEach, expect, it } from 'vitest';
import { addMovie, checkGuess, makeMain } from '../src/lib/server/answers';
import { albumsWith, articleMovies, bestMatch, filmSongs, mergeLeads, placementsOf, soundtracksWith } from '../src/lib/server/appearances';
import { shareArtist } from '../src/lib/artists';
import { openDb, type DB } from '../src/lib/server/db';
import { clipForDate, setSchedule } from '../src/lib/server/schedule';

let db: DB;
const DAY = '2027-01-01';
beforeEach(() => {
	db = openDb(':memory:');
	db.exec(`INSERT INTO tracks (id, path, title, artist, duration, mtime) VALUES (1, 'a', 'Daylight', 'Max', 60, 0), (2, 'b', 'Other', NULL, 60, 0);
		INSERT INTO movies (id, title, year) VALUES (1, 'Arrival', 2016), (2, 'Shutter Island', 2010), (3, 'Hamnet', 2025), (4, 'Up', 2009);
		INSERT INTO clips (id, track_id, movie_id, start_s, end_s, file) VALUES (1, 1, 1, 0, 30, 'x'), (2, 1, 2, 5, 30, 'y'), (3, 2, 4, 0, 30, 'z');
		INSERT INTO track_movies VALUES (1, 2), (1, 3)`);
	setSchedule(db, DAY, 1);
});
const titles = (a?: { title: string }[]) => a?.map((m) => m.title);

it('accepts any movie the song is in, and leads with the one guessed', () => {
	const main = checkGuess(db, DAY, 1)!;
	expect([main.correct, main.answer.title, titles(main.answer.also)]).toEqual([true, 'Arrival', ['Shutter Island', 'Hamnet']]);
	const other = checkGuess(db, DAY, 3)!;
	expect([other.correct, other.answer.title, titles(other.answer.also)]).toEqual([true, 'Hamnet', ['Arrival', 'Shutter Island']]);
});
it('shows the clip’s own movie after a wrong guess or a skip', () => {
	for (const guess of [4, null, '1']) expect(checkGuess(db, DAY, guess)).toMatchObject({ correct: false, answer: { title: 'Arrival', track: 'Daylight' } });
	expect(checkGuess(db, '2027-01-02', 1)).toBeNull();
});
it('leaves songs in one movie as they were', () => {
	setSchedule(db, DAY, 3);
	expect(checkGuess(db, DAY, 4)).toMatchObject({ correct: true, answer: { title: 'Up', also: [] } });
	expect(checkGuess(db, DAY, 2)!.correct).toBe(false);
});
it('keeps autopilot off a movie that was just an answer through another song', () => {
	db.exec('INSERT INTO track_movies VALUES (2, 3); INSERT INTO movies (id, title) VALUES (5, \'Jaws\'); INSERT INTO tracks (id, path, title, duration, mtime) VALUES (3, \'c\', \'Shark\', 60, 0); INSERT INTO clips (id, track_id, movie_id, start_s, end_s, file) VALUES (4, 3, 5, 0, 30, \'w\')');
	expect(clipForDate(db, '2027-01-02')!.id).toBe(4);
});

it('makes another movie the main one on every clip, keeping the old ones right', () => {
	const up = { id: 4, title: 'Up', year: 2009, poster_path: null };
	const before = { id: 9, title: 'Big', year: 1988, poster_path: null };
	db.exec('INSERT INTO track_not_movies VALUES (1, 4)');
	makeMain(db, 1, up, before);
	expect(db.prepare('SELECT DISTINCT movie_id FROM clips WHERE track_id = 1').pluck().all()).toEqual([4]);
	expect(db.prepare('SELECT movie_id FROM tracks WHERE id = 1').pluck().get()).toBe(4);
	expect(db.prepare('SELECT COUNT(*) FROM track_not_movies').pluck().get()).toBe(0);
	const { answer } = checkGuess(db, DAY, null)!;
	expect([answer.title, titles(answer.also)!.sort()]).toEqual(['Up', ['Arrival', 'Big', 'Hamnet', 'Shutter Island']]);
	for (const id of [1, 2, 3, 4, 9]) expect(checkGuess(db, DAY, id)!.correct).toBe(true);
	expect(db.prepare('SELECT movie_id FROM clips WHERE id = 3').pluck().get()).toBe(4); // another song's clip
	addMovie(db, 2, before);
	setSchedule(db, DAY, 3);
	expect(checkGuess(db, DAY, 9)!.correct).toBe(true);
});

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const release = (title: string, date?: string, types = ['Soundtrack']) => ({ title, date, 'release-group': { id: 'g1', title, 'secondary-types': types } });
it('reads movie names off soundtrack albums, retrying when busy', async () => {
	const urls: string[] = [];
	const answers = [reply({}, 503), reply({ recordings: [
		{ releases: [release('Shutter Island: Music From the Motion Picture'), release('Greatest Hits', '2004', ['Compilation'])] },
		{ releases: [release('Hamnet: Original Motion Picture Soundtrack', '2026-01-01'), release('Hamnet', '2025')] }
	] })];
	const found = await soundtracksWith('On "the" Day (Remastered)', 'Max Richter & Friends', (async (u: URL) => { urls.push(u.searchParams.get('query')!); return answers.shift(); }) as unknown as typeof fetch, 0);
	expect(found).toEqual([{ name: 'Shutter Island', year: null, why: { text: 'On the album Shutter Island: Music From the Motion Picture', url: 'https://musicbrainz.org/release-group/g1' } }, { name: 'Hamnet', year: 2025, why: { text: 'On the album Hamnet: Original Motion Picture Soundtrack', url: 'https://musicbrainz.org/release-group/g1' } }]);
	expect(urls).toHaveLength(2);
	expect(urls[0]).toBe('recording:"On  the  Day" AND artist:("Max Richter & Friends" OR "Max Richter" OR "Friends") AND secondarytype:soundtrack');
});
it('picks the movie from around the album’s year', () => {
	const m = (id: number, title: string, year: number | null) => ({ id, title, year, poster_path: null });
	expect(bestMatch('Disconnect', 2013, [m(1, 'Disconnect', 2018), m(2, 'Disconnect', 2012)])?.id).toBe(2);
	expect(bestMatch('La French', 2014, [m(3, 'The Connection', 2014)])?.id).toBe(3);
	expect(bestMatch('Up', null, [m(4, 'Up in the Air', 2009), m(5, 'Up', 2009)])?.id).toBe(5);
	expect(bestMatch('Countryfile: The Album', 2018, [m(6, 'Country', 1984)])).toBeUndefined();
});
it('collects movies from every version of a song by the artist, and by recording code', async () => {
	const env = { TUNEFIND_API_URL: 'https://x/v2', TUNEFIND_API_ID: 'a', TUNEFIND_API_KEY: 'b' } as unknown as NodeJS.ProcessEnv;
	const film = (name: string, year: number) => ({ name, air_date: `${year}-01-01T00:00:00+00:00` });
	const pages: Record<string, unknown> = {
		'/artist/max-richter': { songs: [{ name: 'On the Nature of Daylight', movies: [film('Arrival', 2016)] }, { name: 'On The Nature Of Daylight (Orchestral Version)', movies: [film('Shutter Island', 2010)] }, { name: 'Other', movies: [film('Wrong', 2000)] }] },
		'/song?isrc=DE1': { songs: [{ id: 5 }] }, '/song/5': { name: 'x', movies: [film('Hamnet', 2025)] }
	};
	const asked: string[] = [];
	const fetcher = (async (u: string) => { const p = u.slice(12); asked.push(p); return pages[p] ? reply(pages[p]) : reply({}, 404); }) as unknown as typeof fetch;
	expect((await placementsOf('On the Nature of Daylight', 'Max Richter & Louisa Fuller', ['DE1'], fetcher, env)).map((l) => [l.name, l.year])).toEqual([['Arrival', 2016], ['Shutter Island', 2010], ['Hamnet', 2025]]);
	expect(asked).toContain('/artist/max-richter-louisa-fuller');
	expect((await placementsOf('x', 'y', [], fetcher, {} as NodeJS.ProcessEnv))).toEqual([]);
	await expect(placementsOf('x', 'y', [], (async () => reply({}, 403)) as unknown as typeof fetch, env)).rejects.toThrow('403');
});
it('reads soundtrack albums by the same artist, leaving out TV and other songs', async () => {
	const row = (trackName: string, artistName: string, collectionName: string) => ({ trackName, artistName, collectionName });
	const fetcher = (async () => reply({ results: [
		row('Tiny Dancer (Remastered)', 'Elton John', 'Almost Famous (Music from the Motion Picture)'), row('Tiny Dancer', 'Taron Egerton', 'Rocketman (Music from the Motion Picture)'),
		row('Other', 'Elton John', 'Gnomeo & Juliet (Soundtrack)'), row('Tiny Dancer', 'Elton John', 'Greatest Hits'), row('Tiny Dancer', 'Elton John', 'Show: Season 2 (Original Soundtrack)')
	] })) as unknown as typeof fetch;
	expect((await albumsWith('Tiny Dancer', 'Elton John', fetcher)).map((l) => l.name)).toEqual(['Almost Famous']);
});
it('reads films linked in the text of the right article', async () => {
	const page = (title: string, content: string) => ({ title, revisions: [{ slots: { main: { content } } }] });
	const answers = [
		{ query: { pages: [page('Nightcall (disambiguation)', 'Kavinsky'), page('Nightcall (album)', 'Kavinsky'), page('Nightcall (song)', 'By Kavinsky, in [[Drive (2011 film)|Drive]], [[Elio (film)#Music|Elio]], [[Up (soundtrack)]] and [[Cannes]]. {{Kavinsky}}')] } },
		{ query: { pages: [{ title: 'Drive (2011 film)', description: 'American action drama film' }, { title: 'Cannes', description: '1946 film festival' }] }, continue: { gplcontinue: 'x' } },
		{ query: { pages: [{ title: 'Elio (film)', description: '2025 film by A' }, { title: 'Only In A Navbox', description: '1999 film' }, { title: 'Up (soundtrack)', description: '2009 film score' }] } }
	];
	const urls: URL[] = [];
	const fetcher = (async (u: string) => { urls.push(new URL(u)); return reply(answers.shift()); }) as unknown as typeof fetch;
	expect((await articleMovies('Nightcall', 'Kavinsky & Lovefoxxx', fetcher)).map((l) => [l.name, l.year])).toEqual([['Drive', 2011], ['Elio', 2025], ['Up', 2009]]);
	expect([urls[1].searchParams.get('titles'), urls[2].searchParams.get('gplcontinue')]).toEqual(['Nightcall (song)', 'x']);
	expect(await articleMovies('Nightcall', 'Kavinsky', (async () => reply({ query: { pages: [page('Nightcall (song)', 'By someone else')] } })) as unknown as typeof fetch)).toEqual([]);
});
const why = (text: string) => ({ text, url: null });
it('names one album per movie', () => {
	expect(mergeLeads([{ name: 'Up', year: 2009, why: why('On Up (Score)') }, { name: 'Up', year: null, why: why('On Up: Music') }, { name: 'Up', year: 2009, why: why('Listed') }])[0].why).toEqual([why('On Up (Score)'), why('Listed')]);
});
it('joins what several sources say about one movie', () => {
	expect(mergeLeads([{ name: 'Hamnet', year: null, why: why('a') }, { name: 'Up', year: 2009, why: why('a') }, { name: 'hamnet', year: 2025, why: why('b') }, { name: 'Up', year: 1984, why: why('b') }])).toEqual([
		{ name: 'Up', year: 2009, why: [why('a')] }, { name: 'hamnet', year: 2025, why: [why('b'), why('a')] }, { name: 'Up', year: 1984, why: [why('b')] }
	]);
});
it('finds the songs a film uses from their own articles', async () => {
	const page = (title: string, content: string, description: string) => ({ title, description, revisions: [{ slots: { main: { content } } }] });
	const answers = [
		{ query: { pages: [{ title: 'Arrival (soundtrack)', index: 1, description: '2016 film score' }, { title: 'Arrival (film)', index: 2, description: '2016 American film' }] } },
		{ query: { pages: [{ title: 'Daylight', description: '2004 composition by Max' }, { title: 'Amy Adams', description: 'American actress' }, { title: 'Video Song', description: '2017 single by B' }] } },
		{ query: { pages: [
			page('Daylight (Max song)', "{{Infobox song\n| name = Daylight\n| artist = {{hlist|[[Max Richter|Max]]|[[Ann]]}}\n}}\nIt is slow. The piece opens ''[[Arrival (film)|Arrival]]'' (2016).<ref>x. Y</ref> It won.", '2004 composition by Max'),
			page('Video Song', '| artist = B\nThe music video copies [[Arrival (film)]].', '2017 single by B')
		] } }
	];
	const urls: URL[] = [];
	const found = await filmSongs('Arrival', 2016, (async (u: string) => { urls.push(new URL(u)); return reply(answers.shift()); }) as unknown as typeof fetch);
	expect(found).toEqual([{ title: 'Daylight', artist: 'Max, Ann', album: '', duration: null, url: null, context: 'The piece opens Arrival (2016).', source: 'https://en.wikipedia.org/wiki/Daylight_(Max_song)#:~:text=Arrival' }]);
	expect(urls[2].searchParams.get('titles')).toBe('Daylight|Video Song');
	expect(await filmSongs('Arrival', 1996, (async () => reply({ query: { pages: [{ title: 'Arrival (film)', description: '2016 American film' }] } })) as unknown as typeof fetch)).toEqual([]);
});
it('finds a song whose best-known artist is buried in the credit', async () => {
	const credit = 'Natalia Bonner & Louisa Fuller & John Metcalfe & Max Richter & Philip Sheppard & Chris Worsey';
	const asked: string[] = [];
	const itunes = (async (u: string) => { asked.push(new URL(u).searchParams.get('term')!); return reply({ results: [{ trackName: 'On the Nature of Daylight', artistName: 'Max Richter Orchestra & Lorenz Dangel', collectionName: 'Hamnet (Original Motion Picture Soundtrack)' }] }); }) as unknown as typeof fetch;
	expect((await albumsWith('On the Nature of Daylight', credit, itunes)).map((l) => l.name)).toEqual(['Hamnet']);
	expect(asked).toContain('On the Nature of Daylight');
	const answers = [
		{ query: { pages: [{ title: 'On the Nature of Daylight', revisions: [{ slots: { main: { content: 'By [[Max Richter]], in [[Arrival (film)|Arrival]].' } } }] }] } },
		{ query: { pages: [{ title: 'Arrival (film)', description: '2016 American film' }] } }
	];
	expect((await articleMovies('On the Nature of Daylight', credit, (async () => reply(answers.shift())) as unknown as typeof fetch))).toEqual([
		{ name: 'Arrival', year: 2016, why: { text: 'In the song’s Wikipedia article', url: 'https://en.wikipedia.org/wiki/On_the_Nature_of_Daylight#:~:text=Arrival', quote: 'By Max Richter, in Arrival.' } }
	]);
});
it('compares credits by everyone in them', () => {
	expect(shareArtist('Natalia Bonner & Max Richter', 'Max Richter')).toBe(true);
	expect(shareArtist('Simon & Garfunkel', 'Simon & Garfunkel')).toBe(true);
	expect(shareArtist('the Shangri-Las', 'Shangri-Las')).toBe(true);
	expect(shareArtist('Kavinsky featuring Lovefoxxx', 'Kavinsky & Lovefoxxx')).toBe(true);
	expect(shareArtist('Max', 'Maxwell')).toBe(false);
	expect(shareArtist('Various Artists', 'Various Artists')).toBe(false);
	expect(shareArtist(null, null)).toBe(false);
});

it('names the song as set, or as requested, or as the file is tagged', () => {
	const shown = () => { const { track, artist } = checkGuess(db, DAY, 1)!.answer; return [track, artist]; };
	expect(shown()).toEqual(['Daylight', 'Max']);
	db.exec("INSERT INTO wanted (movie_id, title, artist, track_id) VALUES (1, 'On the Nature of Daylight', 'Max Richter', 1)");
	expect(shown()).toEqual(['On the Nature of Daylight', 'Max Richter']);
	db.exec("UPDATE tracks SET shown_title = 'Mine', shown_artist = '' WHERE id = 1; UPDATE tracks SET title = 'Rescanned' WHERE id = 1");
	expect(shown()).toEqual(['Mine', '']);
});
