import type { RequestEvent } from '@sveltejs/kit';

/** The address a request came from, as passed on by whatever is in front of the app. */
export function sender({ request, getClientAddress }: Pick<RequestEvent, 'request' | 'getClientAddress'>): string {
	return request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? getClientAddress();
}
