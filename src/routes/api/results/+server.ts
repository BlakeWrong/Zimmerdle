import { error, json } from '@sveltejs/kit';
import { isDate } from '#lib/dates.ts';
import { db, today } from '#lib/server/app.ts';
import { crowd, importGames, isPlayer, mayCount } from '#lib/server/plays.ts';
import { sender } from '#lib/server/sender.ts';
import type { RequestHandler } from './$types';

/** How a day went for everyone, or null while too few have played. */
export const GET: RequestHandler = ({ url }) => {
	const date = url.searchParams.get('date') ?? '';
	if (!isDate(date) || date > today()) error(400, 'Bad date');
	// In development there's nobody else playing, so show it right away.
	return json(crowd(db, date, import.meta.env.DEV ? 1 : undefined), { headers: { 'cache-control': 'no-store' } });
};

/** Games a browser finished before everyone's results were kept. */
export const POST: RequestHandler = async (event) => {
	const { player, games } = await event.request.json();
	if (!isPlayer(player)) error(400, 'Bad player');
	return json({ added: mayCount(db, player, sender(event)) ? importGames(db, player, games, today()) : 0 });
};
