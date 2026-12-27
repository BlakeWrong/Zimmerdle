import { error, json } from '@sveltejs/kit';
import { musicDir } from '#lib/server/app.ts';
import { importMusic } from '#lib/server/importer.ts';

export const POST = async () =>
	json(await importMusic().catch((e) => error(500, `Couldn't read ${musicDir}: ${e.message}`)));
