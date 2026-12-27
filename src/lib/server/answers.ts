import type { Answer } from '../game';
import type { DB } from './db';
import { saveMovie, type Movie } from './movies';

/** Marks a guess for a date, and gives the answer to show. Null when no song is set for the date. */
export function checkGuess(db: DB, date: string, movieId: unknown): { correct: boolean; answer: Answer } | null {
	const clip = db
		.prepare(
			`SELECT c.id, c.movie_id, n.title AS track, n.artist FROM schedule s
			 JOIN clips c ON c.id = s.clip_id JOIN song_names n ON n.track_id = c.track_id WHERE s.date = ?`
		)
		.get(date) as { id: number; movie_id: number; track: string; artist: string | null } | undefined;
	if (!clip) return null;
	const movies = db
		.prepare(
			`SELECT m.id, m.title, m.year, m.poster_path FROM clip_answers a JOIN movies m ON m.id = a.movie_id
			 WHERE a.clip_id = ? ORDER BY m.id <> ?, m.year, m.title`
		)
		.all(clip.id, clip.movie_id) as Movie[];
	const guessed = movies.find((m) => m.id === movieId);
	const shown = guessed ?? movies[0]; // the movie they named, or else the clip's own
	const show = ({ title, year, poster_path }: Movie) => ({ title, year, poster_path });
	return {
		correct: !!guessed,
		answer: { ...show(shown), track: clip.track, artist: clip.artist, also: movies.filter((m) => m !== shown).map(show) }
	};
}

/** Makes a movie a right answer for every clip from a song. */
export const addMovie = (db: DB, trackId: number, movie: Movie) =>
	db.transaction(() => {
		saveMovie(db, movie);
		db.prepare('INSERT OR IGNORE INTO track_movies (track_id, movie_id) VALUES (?, ?)').run(trackId, movie.id);
		db.prepare('DELETE FROM track_not_movies WHERE track_id = ? AND movie_id = ?').run(trackId, movie.id);
	})();

/** Puts a movie first on every clip from a song. The ones it replaces, and `previous`, stay right. */
export const makeMain = (db: DB, trackId: number, movie: Movie, previous: Movie | null = null) =>
	db.transaction(() => {
		addMovie(db, trackId, movie);
		if (previous) addMovie(db, trackId, previous);
		db.prepare('INSERT OR IGNORE INTO track_movies (track_id, movie_id) SELECT track_id, movie_id FROM clips WHERE track_id = ?').run(trackId);
		db.prepare('DELETE FROM track_movies WHERE track_id = ? AND movie_id = ?').run(trackId, movie.id);
		db.prepare('UPDATE clips SET movie_id = ? WHERE track_id = ?').run(movie.id, trackId);
		db.prepare('UPDATE tracks SET movie_id = ? WHERE id = ?').run(movie.id, trackId);
	})();
