import type { Handle } from '@sveltejs/kit/hooks';
import { movePage } from '#lib/move.ts';
import { adminEnabled, adminHost, gameUrl, oldHosts } from '#lib/server/app.ts';
import { startImporter } from '#lib/server/importer.ts';

if (adminEnabled) startImporter();

export const handle: Handle = async ({ event, resolve }) => {
	const onAdminHost = !!adminHost && event.url.host.toLowerCase() === adminHost;
	// Match on the resolved route, so odd URL encodings can't slip past.
	if (event.route.id?.startsWith('/admin') && !(adminEnabled && (onAdminHost || !adminHost))) {
		// The page itself answers like any address that doesn't exist; see its load. Nothing else gets that far.
		if (event.route.id === '/admin' && event.request.method === 'GET') {
			event.locals.adminBlocked = true;
			const page = await resolve(event);
			if (page.status === 404) return page;
		}
		return new Response('Not found', { status: 404 });
	}
	if (onAdminHost && event.route.id === '/(game)')
		return new Response(null, { status: 302, headers: { location: '/admin' } });
	// Pages only: a tab that was open on the old address can still finish its game.
	const { url, request, route } = event;
	if (oldHosts.has(url.host.toLowerCase()) && request.method === 'GET' && !event.isDataRequest && !/^\/(api|clips)\//.test(route.id ?? ''))
		return new Response(movePage(new URL(gameUrl).origin + url.pathname + url.search), {
			headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
		});
	return resolve(event);
};
