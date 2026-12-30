import { error } from '@sveltejs/kit';
import { db, gameUrl, tmdbKey, today } from '#lib/server/app.ts';
import { findFranchises, songFranchises } from '#lib/server/franchises.ts';
import { getResults, nameGuesses } from '#lib/server/plays.ts';
import type { PageServerLoad } from './$types';
import type { AdminClip, Scheduled } from './clips.ts';
import { movieFromAlbum, type Movie } from '#lib/server/movies.ts';

interface Track { id: number; title: string; artist: string | null; file_title: string; file_artist: string | null; album: string | null; duration: number; missing: number; path: string; mtime: number; version_job: string | null; clips: number; movie_id: number | null; movie_title: string | null; movie_year: number | null; movie_poster: string | null }
interface Request { id: number; title: string; movie_id: number; requested_at: string; track_id: number | null; movie: string; poster_path: string | null }

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.adminBlocked) error(404, 'Not Found');
	const song = Number(url.searchParams.get('song'));
	// So its franchise is there on opening. If the lookup is slow, it shows up on a later refresh.
	if (song) await Promise.race([findFranchises(db, tmdbKey, { song }).catch(() => {}), new Promise((done) => setTimeout(done, 1500))]);
	const showResults = !song && url.searchParams.get('view') === 'results';
	if (showResults) await Promise.race([nameGuesses(db, tmdbKey).catch(() => {}), new Promise((done) => setTimeout(done, 1500))]);
	// A song whose file has gone is kept while it has clips, so those can still be managed.
	const tracks = db
		.prepare(
			`SELECT * FROM (
			   SELECT t.id, n.title, n.artist, t.title AS file_title, t.artist AS file_artist, t.album, t.duration, t.missing, t.path, t.mtime, t.version_of, t.version_job,
			     (SELECT COUNT(*) FROM clips c WHERE c.track_id = t.id) AS clips,
			     m.id AS movie_id, m.title AS movie_title, m.year AS movie_year, m.poster_path AS movie_poster
			   FROM tracks t JOIN song_names n ON n.track_id = t.id
			   LEFT JOIN wanted w ON w.id = (SELECT MIN(id) FROM wanted WHERE track_id = t.id)
			   LEFT JOIN movies m ON m.id = COALESCE(t.movie_id, w.movie_id)
			  ) WHERE (missing = 0 AND version_of IS NULL) OR clips > 0 ORDER BY album, path`
		)
		.all() as Track[];
	const clips = db
		.prepare(
			`SELECT c.id, c.track_id, c.movie_id, m.poster_path, c.name, c.file, c.enabled, c.start_s, c.end_s, c.cut_from <> t.path AS outdated,
			   m.title AS movie, m.year, n.title AS track, n.artist
			 FROM clips c JOIN movies m ON m.id = c.movie_id JOIN song_names n ON n.track_id = c.track_id JOIN tracks t ON t.id = c.track_id
			 ORDER BY m.title, n.title, c.id`
		)
		.all() as Omit<AdminClip, 'also'>[];
	const also = Map.groupBy(
		db.prepare('SELECT tm.track_id, m.id, m.title, m.year, m.poster_path FROM track_movies tm JOIN movies m ON m.id = tm.movie_id ORDER BY m.title').all() as (Movie & { track_id: number })[],
		(m) => m.track_id
	);
	const others = (trackId: number): Movie[] => (also.get(trackId) ?? []).map(({ track_id, ...m }) => m);
	// Songs still on their way, and ones that arrived but have no clip yet.
	const requests = db
		.prepare(
			`SELECT w.id, w.title, w.movie_id, w.requested_at, w.track_id, m.title AS movie, m.poster_path
			 FROM wanted w JOIN movies m ON m.id = w.movie_id LEFT JOIN tracks t ON t.id = w.track_id
			 WHERE w.track_id IS NULL OR (t.missing = 0 AND NOT EXISTS (SELECT 1 FROM clips c WHERE c.track_id = t.id))
			 ORDER BY w.track_id IS NULL, w.requested_at DESC, w.id`
		)
		.all() as Request[];
	return {
		clips: clips.map((c): AdminClip => ({ ...c, also: others(c.track_id).filter((m) => m.id !== c.movie_id) })),
		/** Of the song that's open */
		franchises: songFranchises(db, song),
		/** Only on its own screen */
		results: showResults ? getResults(db, today()) : null,
		requests, gameUrl, today: today(),
		schedule: db.prepare('SELECT date, clip_id, source FROM schedule').all() as Scheduled,
		tracks: tracks.map((t) => ({
			id: t.id, title: t.title, artist: t.artist, file: { title: t.file_title, artist: t.file_artist }, album: t.album === 'Singles' ? null : t.album, // what downloads without an album are tagged
			 duration: t.duration, clips: t.clips, missing: !!t.missing, changing: t.version_job !== null, file_id: `${t.path}@${t.mtime}`, also: others(t.id),
			movie: t.movie_id === null ? null : { id: t.movie_id, title: t.movie_title!, year: t.movie_year, poster_path: t.movie_poster },
			guess: t.album ? movieFromAlbum(t.album) : ''
		}))
	};
};
