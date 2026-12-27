import { json } from '@sveltejs/kit';
import { db, today, untilTomorrow } from '#lib/server/app.ts';
import { freezePast } from '#lib/server/archive.ts';
import { clipForDate } from '#lib/server/schedule.ts';

export const GET = () => {
	const date = today();
	freezePast(db, date);
	const clip = clipForDate(db, date);
	return json(
		{ date, clip: clip ? `/clips/${clip.file}` : null, nextIn: untilTomorrow() },
		{ headers: { 'cache-control': 'no-store' } }
	);
};
