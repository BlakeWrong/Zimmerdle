import { error, redirect } from '@sveltejs/kit';
import { isDate } from '#lib/dates.ts';
import { db, today } from '#lib/server/app.ts';
import { pastClip } from '#lib/server/archive.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const now = today();
	if (params.date === now) redirect(307, '/');
	const file = isDate(params.date) ? pastClip(db, params.date, now) : undefined;
	if (!file) error(404, 'Not Found');
	return { date: params.date, clip: `/clips/${file}` };
};
