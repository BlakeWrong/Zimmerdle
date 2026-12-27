import { error } from '@sveltejs/kit';
import { previewVersion } from '#lib/server/songrequest.ts';
import type { RequestHandler } from './$types';

/** Audio of a version that hasn't been downloaded. */
export const GET: RequestHandler = async ({ url, request }) => {
	const get = (name: string) => url.searchParams.get(name) ?? '';
	const res = await previewVersion(
		{ source: get('source'), video_id: get('video_id'), source_url: get('source_url') || null, title: get('title'), artist: get('artist') }, request.headers.get('range')
	).catch(() => null);
	const type = res?.headers.get('content-type') ?? '';
	if (!res?.ok || !/^(audio|video)\/|octet-stream/.test(type)) { void res?.body?.cancel(); error(404, 'No preview'); }
	const headers = new Headers({ 'content-type': type, 'cache-control': 'no-store' });
	for (const name of ['content-length', 'content-range', 'accept-ranges']) if (res.headers.has(name)) headers.set(name, res.headers.get(name)!);
	return new Response(res.body, { status: res.status, headers });
};
