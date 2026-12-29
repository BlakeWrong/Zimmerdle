import { error, json } from '@sveltejs/kit';
import { STEPS } from '#lib/game.ts';
import { isDate } from '#lib/dates.ts';
import { checkGuess } from '#lib/server/answers.ts';
import { db, today } from '#lib/server/app.ts';
import { freezePast } from '#lib/server/archive.ts';
import type { RequestHandler } from './$types';

/** Checked on the server so the answer isn't sitting in the page source. */
export const POST: RequestHandler = async ({ request }) => {
	const { date, movieId, attempt } = await request.json();
	const now = today();
	if (typeof date !== 'string' || !isDate(date) || date > now) error(400, 'Bad date');
	if (date < now) freezePast(db, now);
	const result = checkGuess(db, date, movieId);
	if (!result) error(404, 'No game for that date');
	const done = result.correct || Number(attempt) >= STEPS.length;
	return json({ correct: result.correct, close: result.close, answer: done ? result.answer : null, late: date < now });
};
