import { isGeneric, withMovie } from '../titles';

export interface SongRequest { title: string; artist: string | null; movie: string }

/** One "Artist - Title" line, the only form Music Grabber accepts. It ignores lines over 200 characters. */
export function requestLine({ title, artist, movie }: SongRequest): string {
	// It splits on the first spaced dash, so the artist can't contain one.
	const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
	const by = tidy((artist || movie).replace(/\s[-–—]\s/g, ' '));
	// Many movies have a "Main Title", so say which one.
	const song = tidy(isGeneric(title) ? withMovie(title, movie) : title).slice(0, 120);
	return `${by.slice(0, 197 - song.length).trim()} - ${song}`;
}

async function grabber<T>(path: string, init: RequestInit = {}): Promise<T> {
	const { SONG_REQUEST_URL: base, SONG_REQUEST_KEY: key } = process.env;
	const res = await fetch(new URL(path, base), {
		...init,
		headers: { 'content-type': 'application/json', ...(key ? { 'x-api-key': key } : {}) },
		signal: AbortSignal.timeout(init.method === 'POST' ? 60_000 : 8000)
	});
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return res.json() as Promise<T>;
}

/** Ask Music Grabber to download songs. Returns its id for the batch, null when it isn't set up, false when it couldn't be asked. */
export async function requestSongs(songs: SongRequest[]): Promise<string | null | false> {
	if (!process.env.SONG_REQUEST_URL || !songs.length) return null;
	try {
		const { import_id, total_tracks } = await grabber<{ import_id: string; total_tracks: number }>('/api/bulk-import-async', {
			method: 'POST', body: JSON.stringify({ songs: songs.map(requestLine).join('\n') })
		});
		if (total_tracks !== songs.length) throw new Error(`accepted ${total_tracks} of ${songs.length} songs`);
		return import_id;
	} catch (e) {
		console.error('song request failed:', (e as Error).message);
		return false;
	}
}

export type DownloadState = 'searching' | 'queued' | 'downloading' | 'downloaded' | 'unmatched' | 'review' | 'failed' | 'cancelled';
export interface Download { state: DownloadState; error: string | null }
export interface Track { status: string; error: string | null; job_id: string | null }
export interface Job { id: string; status: string; error: string | null; completed_at: string | null; final_path?: string | null }

/** A downloaded song is normally matched within two minutes. After this long, it won't be. */
const MATCH_MS = 3 * 60_000;

/** What is happening to a song that hasn't arrived. A track has no job until a download has been found for it. */
export function downloadState(track: Track, job: Job | undefined, now = Date.now()): Download {
	const { status, error } = job ?? track;
	const is = (state: DownloadState) => ({ state, error: error ?? track.error });
	switch (status) {
		case 'pending': case 'searching': return is('searching');
		case 'queued': return is('queued');
		case 'downloading': return is('downloading');
		case 'unsure': return is('review');
		case 'cancelled': return is('cancelled');
		case 'skipped': return is('unmatched'); // Music Grabber already has a copy, but it isn't the one we want
		case 'completed': case 'completed_with_errors':
			return is(job?.completed_at && now - Date.parse(job.completed_at) < MATCH_MS ? 'downloaded' : 'unmatched');
		default: return is('failed');
	}
}

/** The state of each requested song by its id. Songs whose state can't be found out are left out. */
export async function downloadStates(songs: { id: number; import_id: string; import_line: number }[]): Promise<Record<number, Download>> {
	const states: Record<number, Download> = {};
	if (!process.env.SONG_REQUEST_URL) return states;
	await Promise.all([...new Set(songs.map((s) => s.import_id))].map(async (batch) => {
		const id = encodeURIComponent(batch);
		try {
			const [{ tracks }, { jobs }] = await Promise.all([
				grabber<{ tracks: Track[] }>(`/api/bulk-import/${id}/status`),
				grabber<{ jobs: Job[] }>(`/api/jobs?import_id=${id}`)
			]);
			for (const s of songs) {
				const track = s.import_id === batch ? tracks[s.import_line] : undefined;
				if (track) states[s.id] = downloadState(track, jobs.find((j) => j.id === track.job_id));
			}
		} catch { /* asked again in a few seconds */ }
	}));
	return states;
}

/** The file each finished download was saved as, by request id, relative to the music folder. */
export async function downloadedFiles(songs: { id: number; title: string; import_id: string; import_line: number }[]): Promise<Map<number, string>> {
	const files = new Map<number, string>();
	if (!process.env.SONG_REQUEST_URL) return files;
	await Promise.all([...new Set(songs.map((s) => s.import_id))].map(async (batch) => {
		const id = encodeURIComponent(batch);
		try {
			const [{ tracks }, { jobs }] = await Promise.all([
				grabber<{ tracks: Track[] }>(`/api/bulk-import/${id}/status`),
				grabber<{ jobs: Job[] }>(`/api/jobs?import_id=${id}`)
			]);
			for (const s of songs) {
				if (s.import_id !== batch) continue;
				const job = jobs.find((j) => j.id === tracks[s.import_line]?.job_id);
				// "Already exists" means it found an older file by that name. A generic one may be another movie's.
				if (job?.status.startsWith('completed') && job.final_path && !(isGeneric(s.title) && job.error?.startsWith('Already exists')))
					files.set(s.id, job.final_path.replace(/^\/music\//, ''));
			}
		} catch { /* asked again in a minute */ }
	}));
	return files;
}
