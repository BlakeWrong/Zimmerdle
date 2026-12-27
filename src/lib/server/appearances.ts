import { movieFromAlbum, searchMovies, type Movie } from './movies';

/** A movie a song may be in, by name, and what says so. */
export interface Lead { name: string; year: number | null; why: string }
export type Suggestion = Movie & { why: string[] };

const HEADERS = { 'user-agent': 'soundtrack-lookup/1.0' };
const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const phrase = (s: string) => `"${s.replace(/[\\"]/g, ' ').trim()}"`;
const withoutExtras = (title: string) => title.replace(/\s*[([].*$/, '') || title;
const baseTitle = (s: string) => plain(withoutExtras(s));
const leadArtist = (artist: string) => artist.split(/\s*(?:[;,&/]|\bfeat\b|\bft\b)/i)[0].trim();
const yearOf = (s?: string) => Number(s?.match(/\b(?:19|20)\d\d\b/)?.[0]) || null;

async function getJson<T>(url: URL | string, fetcher: typeof fetch, wait: number): Promise<T> {
	const ask = () => fetcher(url, { headers: HEADERS, signal: AbortSignal.timeout(9000) });
	let res = await ask();
	for (let i = 1; i <= 2 && (res.status === 503 || res.status === 429); i++) { // busy, or asked too often
		await new Promise((done) => setTimeout(done, wait * i));
		res = await ask();
	}
	if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
	return res.json() as Promise<T>;
}

interface Recording { releases?: { title: string; date?: string; 'release-group'?: { title?: string; 'secondary-types'?: string[] } }[] }

/** Soundtrack albums in MusicBrainz, with the album's first year. */
export async function soundtracksWith(title: string, artist: string | null, fetcher = fetch, wait = 1100): Promise<Lead[]> {
	const lead = artist && leadArtist(artist);
	const url = new URL('https://musicbrainz.org/ws/2/recording');
	url.search = new URLSearchParams({
		fmt: 'json', limit: '100',
		query: `recording:${phrase(withoutExtras(title))}${lead ? ` AND artist:${phrase(lead)}` : ''} AND secondarytype:soundtrack`
	}).toString();
	const found = new Map<string, Lead>();
	for (const r of (await getJson<{ recordings: Recording[] }>(url, fetcher, wait)).recordings)
		for (const release of r.releases ?? []) {
			const group = release['release-group'];
			if (!group?.['secondary-types']?.includes('Soundtrack')) continue;
			const album = group.title ?? release.title;
			const name = movieFromAlbum(album);
			const year = yearOf(release.date);
			const known = found.get(plain(name));
			if (!known) { if (name) found.set(plain(name), { name, year, why: `On ${album}` }); }
			else if (year && year < (known.year ?? Infinity)) known.year = year;
		}
	return [...found.values()];
}

/** Soundtrack albums on iTunes. It dates the song and not the album, so there are no years. */
export async function albumsWith(title: string, artist: string | null, fetcher = fetch, wait = 1100): Promise<Lead[]> {
	if (!artist) return [];
	const lead = leadArtist(artist);
	const params = new URLSearchParams({ media: 'music', entity: 'song', limit: '200', term: `${withoutExtras(title)} ${lead}` });
	const { results } = await getJson<{ results: { trackName?: string; artistName?: string; collectionName?: string }[] }>(`https://itunes.apple.com/search?${params}`, fetcher, wait);
	const found = new Map<string, Lead>();
	for (const { trackName = '', artistName = '', collectionName: album = '' } of results) {
		if (baseTitle(trackName) !== baseTitle(title) || !` ${plain(artistName)} `.includes(` ${plain(lead)} `)) continue;
		if (!/soundtrack|motion picture|music from|\bscore\b/i.test(album) || /\b(tv|television|series|season|episode)\b/i.test(album)) continue;
		const name = movieFromAlbum(album);
		if (name && !found.has(plain(name))) found.set(plain(name), { name, year: null, why: `On ${album}` });
	}
	return [...found.values()];
}

interface Page { title: string; description?: string; revisions?: { slots: { main: { content: string } } }[] }

/** Movies linked from the song's Wikipedia article, which also covers uses that never made it onto an album. */
export async function articleMovies(title: string, artist: string | null, fetcher = fetch, wait = 1500): Promise<Lead[]> {
	if (!artist) return [];
	const lead = leadArtist(artist);
	const ask = (params: Record<string, string>) =>
		getJson<{ query?: { pages?: Page[] }; continue?: Record<string, string> }>(
			`https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params })}`, fetcher, wait);
	const search = await ask({
		generator: 'search', gsrsearch: `intitle:${phrase(withoutExtras(title))} ${phrase(lead)}`, gsrlimit: '5',
		prop: 'revisions', rvprop: 'content', rvslots: 'main'
	});
	const text = (p: Page) => p.revisions?.[0]?.slots.main.content ?? '';
	const article = (search.query?.pages ?? [])
		.filter((p) => baseTitle(p.title) === baseTitle(title) && /^[^(]*(\(.*\b(song|composition|instrumental|single)\))?$/.test(p.title) && plain(text(p)).includes(plain(lead)))
		.sort((a, b) => Number(b.title.includes('(')) - Number(a.title.includes('(')))[0];
	if (!article) return [];
	// Only links in the article's own text; the boxes at its foot link to everything the artist has done.
	const linked = new Set([...text(article).matchAll(/\[\[([^\]|#]+)/g)].map((m) => plain(m[1])));
	const pages: Page[] = [];
	let more: Record<string, string> | undefined = {};
	for (let i = 0; more && i < 3; i++) {
		const part: Awaited<ReturnType<typeof ask>> = await ask({ generator: 'links', titles: article.title, gplnamespace: '0', gpllimit: '500', prop: 'description', ...more });
		pages.push(...(part.query?.pages ?? []));
		more = part.continue;
	}
	return pages.flatMap(({ title: page, description = '' }) => {
		const year = yearOf(description) ?? yearOf(page.match(/\(.*\)$/)?.[0]);
		const film = /\bfilm\b/i.test(description) && (/\(soundtrack\)$/.test(page) || !/soundtrack|score|album|song|concert|documentary|director|festival|website|magazine|company|series/i.test(description));
		return film && year && linked.has(plain(page)) ? [{ name: withoutExtras(page), year, why: 'In the song’s Wikipedia article' }] : [];
	});
}

interface Used { name: string; movies?: { name: string; air_date?: string }[] }
const slug = (s: string) => plain(s.replace(/['’]/g, '')).replaceAll(' ', '-');

/** Movies Tunefind lists a song in. Every version by the artist counts. Empty when it isn't set up. */
export async function placementsOf(title: string, artist: string | null, isrcs: string[] = [], fetcher = fetch, env = process.env): Promise<Lead[]> {
	const { TUNEFIND_API_URL: base, TUNEFIND_API_ID: id, TUNEFIND_API_KEY: key } = env;
	if (!base || !id || !key) return [];
	const get = async <T>(path: string): Promise<T | null> => {
		const res = await fetcher(base + path, {
			headers: { accept: 'application/json', authorization: `Basic ${btoa(`${id}:${key}`)}` }, signal: AbortSignal.timeout(10_000)
		});
		if (res.status === 404) return null;
		if (!res.ok) throw new Error(`Placement lookup failed (${res.status})`);
		return res.json() as Promise<T>;
	};
	const artists = new Set(artist ? [slug(artist), slug(leadArtist(artist))] : []);
	const songs = await Promise.all([
		...[...artists].filter(Boolean).map(async (a) => ((await get<{ songs?: Used[] }>(`/artist/${a}`))?.songs ?? []).filter((s) => baseTitle(s.name) === baseTitle(title))),
		// A search only lists the songs; what they're used in is on each song.
		...isrcs.slice(0, 3).map(async (code) => {
			const list = (await get<{ songs?: { id: number }[] }>(`/song?isrc=${encodeURIComponent(code)}`))?.songs ?? [];
			return (await Promise.all(list.slice(0, 5).map((s) => get<Used>(`/song/${s.id}`)))).filter((s) => s !== null);
		})
	]);
	const used = songs.flat().flatMap((s) => s.movies ?? []);
	return [...new Map(used.map((m) => [m.name, { name: m.name, year: yearOf(m.air_date), why: 'Listed as playing in it' }])).values()];
}

/** The search result that fits a lead: made around the same time, or failing that the same name. */
export function bestMatch(name: string, year: number | null, results: Movie[]): Movie | undefined {
	const same = results.filter((m) => plain(m.title) === plain(name));
	const near = (m: Movie) => !!year && !!m.year && Math.abs(m.year - year) <= 1;
	return same.find(near) ?? (year ? results.find(near) : undefined) ?? same[0];
}

/** Each reason once, and only the first album: sources word its name differently. */
const reasons = (why: string[]) => why.filter((w, i) => why.findIndex((x) => x === w || (x.startsWith('On ') && w.startsWith('On '))) === i);

/** Leads to the same movie become one. A lead without a year joins any of the same name. */
export function mergeLeads(leads: Lead[]): { name: string; year: number | null; why: string[] }[] {
	const out: { name: string; year: number | null; why: string[] }[] = [];
	for (const l of [...leads].sort((a, b) => Number(a.year === null) - Number(b.year === null))) {
		const same = out.find((o) => plain(o.name) === plain(l.name) && (!l.year || !o.year || Math.abs(o.year - l.year) <= 1));
		if (!same) out.push({ name: l.name, year: l.year, why: [l.why] });
		else same.why = reasons([...same.why, l.why]);
	}
	return out;
}

/** Movies a song may be in, best supported first. `partial` when a source didn't answer; fails only if none did. */
export async function suggestMovies(title: string, artist: string | null, isrcs: string[], apiKey: string): Promise<{ movies: Suggestion[]; partial: boolean }> {
	const sources = await Promise.allSettled([soundtracksWith(title, artist), albumsWith(title, artist), articleMovies(title, artist), placementsOf(title, artist, isrcs)]);
	const failed = sources.filter((s) => s.status === 'rejected');
	for (const s of failed) console.error('movie suggestions:', (s.reason as Error).message);
	// The last source answers with nothing when it isn't set up, so it doesn't count here.
	if (sources.slice(0, 3).every((s) => s.status === 'rejected')) throw new Error('no source answered');
	const leads = mergeLeads(sources.flatMap((s) => (s.status === 'fulfilled' ? s.value : []))).slice(0, 40);
	const found = new Map<number, Suggestion>();
	await Promise.all(leads.map(async ({ name, year, why }) => {
		const m = bestMatch(name, year, await searchMovies(name, apiKey));
		if (m) found.set(m.id, { ...m, why: reasons([...(found.get(m.id)?.why ?? []), ...why]) });
	}));
	return { movies: [...found.values()].sort((a, b) => b.why.length - a.why.length || (b.year ?? 0) - (a.year ?? 0)), partial: failed.length > 0 };
}
