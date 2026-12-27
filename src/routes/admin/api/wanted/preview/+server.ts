import { error } from '@sveltejs/kit';
import { previewVersion, seconds } from '#lib/server/songrequest.ts';
import { storePreview } from '#lib/server/wanted.ts';
import type { RequestHandler } from './$types';

const playable = (res: Response | null) => !!res?.ok && /^(audio|video)\/|octet-stream/.test(res.headers.get('content-type') ?? '');

/** Audio of a version that hasn't been downloaded. */
export const GET: RequestHandler = async ({ url, request }) => {
	const get = (name: string) => url.searchParams.get(name) ?? '';
	const range = request.headers.get('range');
	let res = await previewVersion({ source: get('source'), video_id: get('video_id'), source_url: get('source_url') || null, title: get('title'), artist: get('artist') }, range).catch(() => null);
	if (!playable(res)) {
		void res?.body?.cancel();
		const sample = await storePreview(get('title'), get('artist'), seconds(get('duration'))).catch(() => null);
		res = sample ? await fetch(sample, { headers: range ? { range } : {}, signal: AbortSignal.timeout(20_000) }).catch(() => null) : null;
	}
	if (!res || !playable(res)) { void res?.body?.cancel(); error(404, 'No preview'); }
	const headers = new Headers({ 'content-type': res.headers.get('content-type')!, 'cache-control': 'no-store' });
	for (const name of ['content-length', 'content-range', 'accept-ranges']) if (res.headers.has(name)) headers.set(name, res.headers.get(name)!);
	return new Response(res.body, { status: res.status, headers });
};
