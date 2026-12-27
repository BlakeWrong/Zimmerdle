import { error, json } from '@sveltejs/kit';
import { db, today } from '#lib/server/app.ts';
import { setSchedule } from '#lib/server/schedule.ts';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ request }) => {
	const { date, clipId } = await request.json();
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today()) error(400, 'Pick today or a future date');
	setSchedule(db, date, clipId);
	return json({ ok: true });
};
