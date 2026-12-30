import { error, json } from '@sveltejs/kit';
import { STEPS } from '#lib/game.ts';
import { isDate } from '#lib/dates.ts';
import { checkGuess } from '#lib/server/answers.ts';
import { db, today } from '#lib/server/app.ts';
import { freezePast } from '#lib/server/archive.ts';
import { isPlayer, mayCount, recordGuess } from '#lib/server/plays.ts';
import { sender } from '#lib/server/sender.ts';
import type { RequestHandler } from './$types';

/** Checked on the server so the answer isn't sitting in the page source. */
export const POST: RequestHandler = async (event) => {
	const { date, movieId, attempt, player } = await event.request.json();
	const now = today();
	if (typeof date !== 'string' || !isDate(date) || date > now) error(400, 'Bad date');
	if (date < now) freezePast(db, now);
	const result = checkGuess(db, date, movieId);
	if (!result) error(404, 'No game for that date');
	if (isPlayer(player)) {
		// Counting must never get in the way of the game.
		try {
			if (mayCount(db, player, sender(event))) recordGuess(db, { player, date, late: date < now, attempt, movieId, correct: result.correct, close: result.close });
		} catch (e) { console.error('Guess not counted:', e); }
	}
	const done = result.correct || Number(attempt) >= STEPS.length;
	return json({ correct: result.correct, close: result.close, answer: done ? result.answer : null, late: date < now });
};
