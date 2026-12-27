import { afterEach, expect, it, vi } from 'vitest';
import { downloadedFiles, downloadVersion, downloadState, downloadStates, requestLine, requestSongs } from '../src/lib/server/songrequest';

const song = { title: 'Cornfield Chase', artist: 'Hans Zimmer', movie: 'Interstellar' };
const reply = (body: unknown, status = 200) => {
	const mock = vi.fn(async (_url: URL, _init: RequestInit) => Response.json(body, { status }));
	vi.stubGlobal('fetch', mock);
	return mock;
};
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it('writes one short "Artist - Title" line', () => {
	expect(requestLine(song)).toBe('Hans Zimmer - Cornfield Chase');
	expect(requestLine({ ...song, artist: null })).toBe('Interstellar - Cornfield Chase');
	expect(requestLine({ ...song, artist: 'A - B', title: 'One\nTwo - Three' })).toBe('A B - One Two - Three');
	const long = requestLine({ ...song, artist: 'x'.repeat(300) });
	expect(long.length).toBeLessThanOrEqual(200);
	expect(long).toMatch(/ - Cornfield Chase$/);
});
it('sends every song in one request, with the key if set', async () => {
	vi.stubEnv('SONG_REQUEST_URL', 'https://songs.test');
	vi.stubEnv('SONG_REQUEST_KEY', 'k');
	const mock = reply({ import_id: 'abc', total_tracks: 2 });
	expect(await requestSongs([song, { ...song, title: 'Mountains' }])).toBe('abc');
	const [url, init] = mock.mock.calls[0];
	expect(String(url)).toBe('https://songs.test/api/bulk-import-async');
	expect(init.headers).toMatchObject({ 'x-api-key': 'k' });
	expect(JSON.parse(init.body as string)).toEqual({ songs: 'Hans Zimmer - Cornfield Chase\nHans Zimmer - Mountains' });
});
it('does nothing when not set up or nothing is new, and reports failures', async () => {
	const mock = reply({}, 500);
	vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.stubEnv('SONG_REQUEST_URL', '');
	expect(await requestSongs([song])).toBe(null);
	vi.stubEnv('SONG_REQUEST_URL', 'https://songs.test');
	expect(await requestSongs([])).toBe(null);
	expect(mock).not.toHaveBeenCalled();
	expect(await requestSongs([song])).toBe(false);
});
it('reports what is happening to a download', () => {
	const now = Date.parse('2026-01-01T00:10:00Z');
	const track = (status: string, error: string | null = null) => ({ status, error, job_id: 'j' });
	const job = (status: string, completed_at: string | null = null) => ({ id: 'j', status, error: null, completed_at });
	expect(downloadState(track('pending'), undefined, now).state).toBe('searching');
	expect(downloadState(track('failed', 'No results'), undefined, now)).toEqual({ state: 'failed', error: 'No results' });
	expect(downloadState(track('queued'), job('downloading'), now).state).toBe('downloading');
	expect(downloadState(track('completed'), job('completed', '2026-01-01T00:09:00Z'), now).state).toBe('downloaded');
	expect(downloadState(track('completed'), job('completed', '2026-01-01T00:01:00Z'), now).state).toBe('unmatched');
	expect(downloadState(track('unsure'), job('unsure'), now).state).toBe('review');
});
it('looks up each song by its place in the batch, and skips batches it cannot read', async () => {
	vi.stubEnv('SONG_REQUEST_URL', 'https://songs.test');
	vi.stubGlobal('fetch', vi.fn(async (url: URL) => {
		if (String(url).includes('gone')) return new Response('', { status: 404 });
		if (url.pathname === '/api/jobs') return Response.json({ jobs: [{ id: 'j2', status: 'downloading', error: null, completed_at: null }] });
		return Response.json({ tracks: [{ status: 'searching', error: null, job_id: null }, { status: 'queued', error: null, job_id: 'j2' }] });
	}));
	const states = await downloadStates([
		{ id: 7, title: 'S', import_id: 'a', import_line: 1 }, { id: 8, title: 'S', import_id: 'a', import_line: 0 }, { id: 9, title: 'S', import_id: 'gone', import_line: 0 }
	]);
	expect(states).toEqual({ 7: { state: 'downloading', error: null }, 8: { state: 'searching', error: null } });
});
it('adds the movie to titles many movies share', () => {
	const by = (title: string, movie = 'Jaws') => requestLine({ title, artist: 'John Williams', movie });
	expect(by('Main Title')).toBe('John Williams - Main Title from Jaws');
	expect(by('Main Title (Theme from Jaws)')).toBe('John Williams - Main Title from Jaws');
	expect(by('Theme from Jaws')).toBe('John Williams - Theme from Jaws');
	expect(by('End Credits', 'Spider-Man: Homecoming')).toBe('John Williams - End Credits from Spider-Man: Homecoming');
	expect(by('Main Street')).toBe('John Williams - Main Street');
});
it('knows which file each request was saved as', async () => {
	vi.stubEnv('SONG_REQUEST_URL', 'https://songs.test');
	const done = (id: string, error: string | null = null) => ({ id, status: 'completed', error, completed_at: null, final_path: `/music/Singles/${id}.flac` });
	vi.stubGlobal('fetch', vi.fn(async (url: URL) => Response.json(url.pathname === '/api/jobs' ? { jobs: [done('b'), done('a'), done('c', 'Already exists: x')] } : { tracks: ['a', 'b', 'c'].map((job_id) => ({ status: 'completed', error: null, job_id })) })));
	expect([...(await downloadedFiles([0, 1, 2].map((n) => ({ id: n + 10, title: 'Main Title', import_id: 'i', import_line: n }))))]).toEqual([[10, 'Singles/a.flac'], [11, 'Singles/b.flac']]);
});
it('follows a version picked by hand instead of its batch', async () => {
	vi.stubEnv('SONG_REQUEST_URL', 'https://songs.test');
	const mock = vi.fn(async (url: URL) => Response.json({ id: url.pathname.split('/').pop(), status: 'completed', error: url.pathname.endsWith('old') ? 'Already exists: x' : null, completed_at: null, final_path: '/music/S/a.flac' }));
	vi.stubGlobal('fetch', mock);
	const song = (id: number, job_id: string) => ({ id, title: 'Song', import_id: 'i', import_line: 0, job_id });
	expect([...(await downloadedFiles([song(1, 'new'), song(2, 'new'), song(3, 'old')]))]).toEqual([[1, 'S/a.flac'], [2, 'S/a.flac']]);
	expect(mock.mock.calls.map(([u]) => u.pathname)).toEqual(['/api/jobs/new', '/api/jobs/old']); // each asked once
});
it('downloads a version under the song’s own name', async () => {
	vi.stubEnv('SONG_REQUEST_URL', 'https://songs.test');
	const mock = reply({ job_id: 'j' });
	const v = { title: 'Main Title (Live)', artist: 'Chan', album: null, duration: '1:02:05', quality: null, source: 'youtube', video_id: 'x', source_url: null, search_token: 't' };
	const sent = async (haveNamesake: boolean, album: string | null = null) => {
		expect(await downloadVersion({ ...v, album }, { title: 'Main Title', artist: 'John Williams', movie: 'Jaws' }, haveNamesake)).toBe('j');
		return JSON.parse(mock.mock.calls.at(-1)![1].body as string);
	};
	expect(await sent(false)).toEqual({ video_id: 'x', source: 'youtube', source_url: null, search_token: 't', selected_duration_secs: 3725, title: 'Main Title from Jaws', artist: 'John Williams', selected_album: null });
	expect((await sent(true)).selected_album).toBe('Jaws');
	expect((await sent(true, 'Best Of')).selected_album).toBe('Best Of');
});
