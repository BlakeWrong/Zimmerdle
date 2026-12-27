import { afterEach, expect, it, vi } from 'vitest';
import { downloadState, downloadStates, requestLine, requestSongs } from '../src/lib/server/songrequest';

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
		{ id: 7, import_id: 'a', import_line: 1 }, { id: 8, import_id: 'a', import_line: 0 }, { id: 9, import_id: 'gone', import_line: 0 }
	]);
	expect(states).toEqual({ 7: { state: 'downloading', error: null }, 8: { state: 'searching', error: null } });
});
