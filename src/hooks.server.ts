import type { Handle } from '@sveltejs/kit/hooks';
import { adminEnabled, adminHost } from '#lib/server/app.ts';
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
	return resolve(event);
};
