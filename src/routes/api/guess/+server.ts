import { error, json } from '@sveltejs/kit';
import { STEPS } from '#lib/game.ts';
import { db, today } from '#lib/server/app.ts';
import type { RequestHandler } from './$types';

/** Checked on the server so the answer isn't sitting in the page source. */
export const POST: RequestHandler = async ({ request }) => {
	const { date, movieId, attempt } = await request.json();
	if (typeof date !== 'string' || date > today()) error(400, 'Bad date');
	const answer = db
		.prepare(
			`SELECT m.id, m.title, m.year, m.poster_path, t.title AS track, t.artist
			 FROM schedule s JOIN clips c ON c.id = s.clip_id
			 JOIN movies m ON m.id = c.movie_id JOIN tracks t ON t.id = c.track_id
			 WHERE s.date = ?`
		)
		.get(date) as { id: number } | undefined;
	if (!answer) error(404, 'No game for that date');
	const correct = movieId === answer.id;
	const done = correct || Number(attempt) >= STEPS.length;
	return json({ correct, answer: done ? answer : null });
};
