import { error, json } from '@sveltejs/kit';
import { join } from 'node:path';
import { clipsDir, db, ffmpeg, musicDir, today } from '#lib/server/app.ts';
import { freezePast } from '#lib/server/archive.ts';
import { cutClip } from '#lib/server/audio.ts';
import { saveMovie } from '#lib/server/movies.ts';
import type { RequestHandler } from './$types';

/** Create a clip or, with clipId, re-cut an existing one so its scheduled days keep it. */
export const POST: RequestHandler = async ({ request }) => {
	const { trackId, clipId, movie, start, end, ...rest } = await request.json();
	const name = String(rest.name ?? '').trim().slice(0, 80);
	// What players see for the song. Kept as saved, so nothing can change it later.
	const [title, artist] = [rest.title, rest.artist].map((s) => String(s ?? '').trim().slice(0, 200));
	if (!title) error(400, 'Players need to see a song title');
	const track = db.prepare('SELECT path, duration FROM tracks WHERE id = ?').get(trackId) as
		| { path: string; duration: number }
		| undefined;
	if (!track) error(404, 'No such track');
	const old = db.prepare('SELECT start_s, end_s, file, cut_from FROM clips WHERE id = ? AND track_id = ?').get(clipId ?? 0, trackId) as
		| { start_s: number; end_s: number; file: string; cut_from: string | null }
		| undefined;
	if (clipId && !old) error(404, 'No such clip');
	if (!Number.isInteger(movie?.id) || !movie.title) error(400, 'Pick a movie first');
	if (!(start >= 0 && end - start >= 5 && end - start <= 30.5 && end <= track.duration + 0.5))
		error(400, 'Clips must be 5 to 30 seconds long');
	// Renaming or changing the movie doesn't need the audio cut again.
	const same = old && (old.cut_from ?? track.path) === track.path && Math.abs(old.start_s - start) < 0.001 && Math.abs(old.end_s - end) < 0.001;
	const file = same ? old.file : await cutClip(ffmpeg, join(musicDir, track.path), clipsDir, start, end);
	// A re-cut gets a new file name, so nobody hears a cached copy. The old file stays for
	// anyone in the middle of a game.
	freezePast(db, today());
	const id = db.transaction(() => {
		saveMovie(db, movie);
		db.prepare('UPDATE tracks SET shown_title = ?, shown_artist = ? WHERE id = ?').run(title, artist, trackId);
		if (clipId) {
			db.prepare('UPDATE clips SET movie_id = ?, start_s = ?, end_s = ?, file = ?, name = ?, cut_from = ? WHERE id = ?').run(
				movie.id, start, end, file, name, track.path, clipId
			);
			return Number(clipId);
		}
		return Number(
			db.prepare('INSERT INTO clips (track_id, movie_id, start_s, end_s, file, name, cut_from) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
				trackId, movie.id, start, end, file, name, track.path
			).lastInsertRowid
		);
	})();
	return json({ id });
};
