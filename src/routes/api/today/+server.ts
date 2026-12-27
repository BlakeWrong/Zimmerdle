import { json } from '@sveltejs/kit';
import { db, today, untilTomorrow } from '#lib/server/app.ts';
import { clipForDate } from '#lib/server/schedule.ts';

export const GET = () => {
	const date = today();
	const clip = clipForDate(db, date);
	return json(
		{ date, clip: clip ? `/clips/${clip.file}` : null, nextIn: untilTomorrow() },
		{ headers: { 'cache-control': 'no-store' } }
	);
};
