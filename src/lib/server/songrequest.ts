import { isGeneric, withMovie } from '../titles';

export interface SongRequest { title: string; artist: string | null; movie: string }

/** Many movies have a "Main Title", so say which one. */
export const searchTitle = (title: string, movie: string) => (isGeneric(title) && movie ? withMovie(title, movie) : title);

/** One "Artist - Title" line, the only form Music Grabber accepts. It ignores lines over 200 characters. */
export function requestLine({ title, artist, movie }: SongRequest): string {
	// It splits on the first spaced dash, so the artist can't contain one.
	const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
	const by = tidy((artist || movie).replace(/\s[-–—]\s/g, ' '));
	const song = tidy(searchTitle(title, movie)).slice(0, 120);
	return `${by.slice(0, 197 - song.length).trim()} - ${song}`;
}

async function grabber<T>(path: string, init: RequestInit = {}): Promise<T> {
	const { SONG_REQUEST_URL: base, SONG_REQUEST_KEY: key } = process.env;
	const res = await fetch(new URL(path, base), {
		...init,
		headers: { 'content-type': 'application/json', ...(key ? { 'x-api-key': key } : {}) },
		signal: init.signal ?? AbortSignal.timeout(init.method === 'POST' ? 60_000 : 8000)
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

export interface Requested { id: number; title: string; import_id: string | null; import_line: number | null; job_id?: string | null }

/** What became of each requested song, by its id. Songs that can't be looked up are left out. */
export async function lookUp(songs: Requested[]): Promise<Map<number, { track: Track; job?: Job }>> {
	const found = new Map<number, { track: Track; job?: Job }>();
	if (!process.env.SONG_REQUEST_URL) return found;
	const picked = Map.groupBy(songs.filter((s) => s.job_id), (s) => s.job_id!);
	const batches = Map.groupBy(songs.filter((s) => !s.job_id && s.import_id), (s) => s.import_id!);
	const quietly = (p: Promise<void>) => p.catch(() => {}); // asked again soon
	await Promise.all([
		...[...picked].map(([id, same]) => quietly((async () => {
			const job = await grabber<Job>(`/api/jobs/${encodeURIComponent(id)}`);
			for (const s of same) found.set(s.id, { track: { status: job.status, error: job.error, job_id: id }, job });
		})())),
		...[...batches].map(([batch, same]) => quietly((async () => {
			const id = encodeURIComponent(batch);
			const [{ tracks }, { jobs }] = await Promise.all([
				grabber<{ tracks: Track[] }>(`/api/bulk-import/${id}/status`),
				grabber<{ jobs: Job[] }>(`/api/jobs?import_id=${id}`)
			]);
			for (const s of same) {
				const track = tracks[s.import_line!];
				if (track) found.set(s.id, { track, job: jobs.find((j) => j.id === track.job_id) });
			}
		})()))
	]);
	return found;
}

/** The state of each requested song by its id. */
export async function downloadStates(songs: Requested[]): Promise<Record<number, Download>> {
	return Object.fromEntries([...(await lookUp(songs))].map(([id, { track, job }]) => [id, downloadState(track, job)]));
}

/** A finished download's file, relative to the music folder. */
export const fileOf = (job?: Job) => job?.final_path?.replace(/^\/music\//, '') || null;

/** The file each finished download was saved as, by request id. */
export async function downloadedFiles(songs: Requested[]): Promise<Map<number, string>> {
	const found = await lookUp(songs);
	return new Map(songs.flatMap((s) => {
		const job = found.get(s.id)?.job;
		const file = fileOf(job);
		// "Already exists" means it found an older file by that name, not the version picked. A generic one may be another movie's.
		const older = job?.error?.startsWith('Already exists') && (isGeneric(s.title) || s.job_id);
		return file && job!.status.startsWith('completed') && !older ? [[s.id, file] as const] : [];
	}));
}

/** One version of a song that could be downloaded. The fields after `quality` are passed back to download it. */
export interface Version {
	title: string; artist: string; album: string | null; duration: string; quality: string | null;
	source: string; video_id: string; source_url: string | null; search_token: string | null;
}

export async function searchVersions(query: string): Promise<Version[]> {
	const { results, search_token } = await grabber<{ results: Record<string, any>[]; search_token: string | null }>('/api/search', {
		method: 'POST', body: JSON.stringify({ query, limit: 20, timeout_secs: 20 })
	});
	return results.filter((r) => !r.is_playlist && !r.slskd_filename).map((r) => ({
		title: r.title, artist: r.artist ?? r.channel ?? '', album: r.album ?? null, duration: r.duration ?? '', quality: r.quality ?? null,
		source: r.source, video_id: r.video_id, source_url: r.source_url ?? null, search_token
	}));
}

/** "3:05" -> 185 */
export const seconds = (clock: string) => clock.split(':').reduce((total, part) => total * 60 + Number(part), 0) || null;

/** Downloads one version, filed under the song's own name. Returns its job's id. */
export async function downloadVersion(v: Version, song: SongRequest, haveNamesake: boolean): Promise<string> {
	const { job_id } = await grabber<{ job_id: string }>('/api/download', {
		method: 'POST',
		body: JSON.stringify({
			video_id: v.video_id, source: v.source, source_url: v.source_url, search_token: v.search_token, selected_duration_secs: seconds(v.duration),
			title: searchTitle(song.title, song.movie), artist: song.artist || v.artist,
			// It won't download a song that's in the library already unless it's from another album.
			selected_album: v.album ?? (haveNamesake ? song.movie : null)
		})
	});
	return job_id;
}

/** Tries the next version of a failed download. False when there's nothing to carry on from. */
export const retryNext = (jobId: string) =>
	grabber(`/api/jobs/${encodeURIComponent(jobId)}/retry-next`, { method: 'POST' }).then(() => true, () => false);

/** Audio to hear a version before it's downloaded. Not every source has any. */
export async function previewVersion(v: Pick<Version, 'source' | 'video_id' | 'source_url' | 'title' | 'artist'>, range: string | null): Promise<Response> {
	const params = new URLSearchParams({ source: v.source, url: v.source_url ?? '', artist: v.artist, title: v.title });
	const { url } = await grabber<{ url: string }>(`/api/preview/${encodeURIComponent(v.video_id)}?${params}`, { signal: AbortSignal.timeout(30_000) });
	const { SONG_REQUEST_URL: base, SONG_REQUEST_KEY: key } = process.env;
	const full = new URL(url, base);
	const ours = full.origin === new URL(base!).origin;
	return fetch(full, { headers: { ...(range ? { range } : {}), ...(ours && key ? { 'x-api-key': key } : {}) } });
}
