import { artistNames, shareArtist } from '../artists';
import { movieFromAlbum, searchMovies, type Movie } from './movies';
import type { SongResult } from './wanted';

/** Something that says a song is in a movie, with the page to read it on. */
export interface Source { text: string; url: string | null; /** The sentence that says so. */ quote?: string }
/** A movie a song may be in, by name, and what says so. */
export interface Lead { name: string; year: number | null; why: Source }
export type Suggestion = Movie & { why: Source[] };

const link = (url?: string) => (url?.startsWith('https://') ? url : null);
/** An article, opened at the first mention of some words in browsers that can do that. */
const articleUrl = (title: string, words: string) =>
	`https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}#:~:text=${encodeURIComponent(words).replaceAll('-', '%2D')}`;

const HEADERS = { 'user-agent': 'soundtrack-lookup/1.0' };
const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const phrase = (s: string) => `"${s.replace(/[\\"]/g, ' ').trim()}"`;
const withoutExtras = (title: string) => title.replace(/\s*[([].*$/, '') || title;
const baseTitle = (s: string) => plain(withoutExtras(s));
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

interface Recording { releases?: { title: string; date?: string; 'release-group'?: { id?: string; title?: string; 'secondary-types'?: string[] } }[] }

/** Soundtrack albums in MusicBrainz, with the album's first year. */
export async function soundtracksWith(title: string, artist: string | null, fetcher = fetch, wait = 1100): Promise<Lead[]> {
	const names = artistNames(artist).slice(0, 12).map(phrase);
	const url = new URL('https://musicbrainz.org/ws/2/recording');
	url.search = new URLSearchParams({
		fmt: 'json', limit: '100',
		query: `recording:${phrase(withoutExtras(title))}${names.length ? ` AND artist:(${names.join(' OR ')})` : ''} AND secondarytype:soundtrack`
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
			if (!known) { if (name) found.set(plain(name), { name, year, why: { text: `On the album ${album}`, url: group.id ? `https://musicbrainz.org/release-group/${group.id}` : null } }); }
			else if (year && year < (known.year ?? Infinity)) known.year = year;
		}
	return [...found.values()];
}

/** Soundtrack albums on iTunes. It dates the song and not the album, so there are no years. */
export async function albumsWith(title: string, artist: string | null, fetcher = fetch, wait = 1100): Promise<Lead[]> {
	if (!artist) return [];
	// With several names, also look by title alone: a long credit finds little, and any one name may be the wrong one.
	const names = artistNames(artist);
	const terms = names.length > 1 ? [`${withoutExtras(title)} ${names[1]}`, withoutExtras(title)] : [`${withoutExtras(title)} ${names[0] ?? ''}`];
	const results = (await Promise.all(terms.map((term) =>
		getJson<{ results: { trackName?: string; artistName?: string; collectionName?: string; collectionViewUrl?: string }[] }>(
			`https://itunes.apple.com/search?${new URLSearchParams({ media: 'music', entity: 'song', limit: '200', term })}`, fetcher, wait)
	))).flatMap((r) => r.results);
	const found = new Map<string, Lead>();
	for (const { trackName = '', artistName = '', collectionName: album = '', collectionViewUrl } of results) {
		if (baseTitle(trackName) !== baseTitle(title) || !shareArtist(artist, artistName)) continue;
		if (!/soundtrack|motion picture|music from|\bscore\b/i.test(album) || /\b(tv|television|series|season|episode)\b/i.test(album)) continue;
		const name = movieFromAlbum(album);
		if (name && !found.has(plain(name))) found.set(plain(name), { name, year: null, why: { text: `On the album ${album}`, url: link(collectionViewUrl) } });
	}
	return [...found.values()];
}

interface Page { title: string; index?: number; description?: string; revisions?: { slots: { main: { content: string } } }[] }

const wikipedia = (params: Record<string, string>, fetcher: typeof fetch, wait: number) =>
	getJson<{ query?: { pages?: Page[] }; continue?: Record<string, string> }>(
		`https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params })}`, fetcher, wait);
const text = (p: Page) => p.revisions?.[0]?.slots.main.content ?? '';

/** Movies linked from the song's Wikipedia article, which also covers uses that never made it onto an album. */
export async function articleMovies(title: string, artist: string | null, fetcher = fetch, wait = 1500): Promise<Lead[]> {
	const names = artistNames(artist).map(plain);
	if (!names.length) return [];
	const ask = (params: Record<string, string>) => wikipedia(params, fetcher, wait);
	const search = await ask({
		generator: 'search', gsrsearch: `intitle:${phrase(withoutExtras(title))}`, gsrlimit: '20',
		prop: 'revisions', rvprop: 'content', rvslots: 'main'
	});
	const credited = (p: Page) => { const all = ` ${plain(text(p))} `; return names.filter((n) => all.includes(` ${n} `)).length; };
	const article = (search.query?.pages ?? [])
		.filter((p) => baseTitle(p.title) === baseTitle(title) && /^[^(]*(\(.*\b(song|composition|instrumental|single)\))?$/.test(p.title) && credited(p) > 0)
		.sort((a, b) => credited(b) - credited(a) || Number(b.title.includes('(')) - Number(a.title.includes('(')))[0];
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
		return film && year && linked.has(plain(page)) ? [{
			name: withoutExtras(page), year,
			why: { text: 'In the song’s Wikipedia article', url: articleUrl(article.title, withoutExtras(page)), quote: shorten(sentenceAbout(text(article), page)) || undefined }
		}] : [];
	});
}

/** Wikipedia's markup as plain text. */
function unmark(s: string): string {
	let out = s.replace(/<!--.*?-->/gs, '').replace(/<ref[^>]*\/>|<ref.*?(<\/ref>|$)/gs, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1');
	// Lists keep their items; other templates go. Innermost first.
	for (let i = 0; i < 4; i++) out = out.replace(/\{\{([^{}]*)\}\}/g, (_, t: string) => (/^\s*(hlist|flatlist|plainlist|ubl|unbulleted list|nowrap)\s*\|/i.test(t) ? t.replace(/^[^|]*\|/, '').replace(/\|/g, ', ') : ''));
	return out.replace(/<br\s*\/?>/gi, ', ').replace(/<[^>]*>/g, '').replace(/'{2,}/g, '').replace(/^\s*[*#:]+\s*/gm, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}
/** A field of an article's first info box. */
const field = (content: string, name: string) => unmark(content.match(new RegExp(`^\\s*\\|\\s*${name}\\s*=([^\\n]*(?:\\n\\s*\\*[^\\n]*)*)`, 'mi'))?.[1] ?? '').replace(/^[,\s]+/, '');

/** The sentence of an article that links to a page. */
function sentenceAbout(content: string, page: string): string {
	const at = content.toLowerCase().indexOf(`[[${page.toLowerCase()}`);
	if (at < 0) return '';
	const from = content.lastIndexOf('\n', at) + 1;
	const end = content.indexOf('\n', at);
	const line = content.slice(from, end < 0 ? undefined : end);
	const mark = '\u0001'; // survives the clean-up, to find the place again
	const plainLine = unmark(line.slice(0, at - from) + mark + line.slice(at - from));
	return plainLine.split(/(?<=[.!?]["”]?)\s+(?=["“\u0001A-Z])/).find((s) => s.includes(mark))?.trim() ?? '';
}

/** Cuts a long sentence down to its start and the part around the marked movie. */
function shorten(sentence: string): string {
	const at = sentence.indexOf('\u0001');
	const s = sentence.replace('\u0001', '');
	if (s.length <= 170) return s;
	const start = at < 100 ? 0 : s.indexOf(' ', at - 70) + 1;
	const end = start + 150 >= s.length ? s.length : s.lastIndexOf(' ', start + 150);
	return `${start ? '… ' : ''}${s.slice(start, end)}${end < s.length ? ' …' : ''}`;
}

export type FilmSong = SongResult & { /** The sentence that ties it to the movie. */ context: string; /** The article it's from. */ source: string };

/** Songs a movie uses, on its album or not: those whose own Wikipedia article mentions the movie. */
export async function filmSongs(title: string, year: number | null, fetcher = fetch, wait = 1500): Promise<FilmSong[]> {
	const ask = (params: Record<string, string>) => wikipedia(params, fetcher, wait);
	const films = await ask({ generator: 'search', gsrsearch: `intitle:${phrase(title)} ${year ?? ''} film`, gsrlimit: '10', prop: 'description' });
	const film = (films.query?.pages ?? [])
		.sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
		.find((p) => {
			const made = yearOf(p.title.match(/\(.*\)$/)?.[0]) ?? yearOf(p.description);
			return [baseTitle(p.title), plain(p.title)].some((t) => t === baseTitle(title) || t === plain(title)) && /\bfilm\b/i.test(p.description ?? '')
				&& !/soundtrack|score|series|franchise/i.test(p.description!) && (!year || !made || Math.abs(made - year) <= 1);
		})?.title;
	if (!film) return [];
	const songs: Page[] = [];
	let more: Record<string, string> | undefined = {};
	for (let i = 0; more && i < 2; i++) {
		const part: Awaited<ReturnType<typeof ask>> = await ask({ generator: 'search', gsrsearch: `linksto:${phrase(film)} insource:${phrase(film)}`, gsrlimit: '500', prop: 'description', ...more });
		songs.push(...(part.query?.pages ?? []));
		more = part.continue;
	}
	const titles = songs
		.filter(({ description: d = '' }) => /\b(song|single|composition|instrumental|aria|concerto|symphony|sonata)\b/i.test(d) && !/\b(album|film|singer|songwriter|musician|series)\b/i.test(d))
		.map((p) => p.title).slice(0, 50);
	if (!titles.length) return [];
	const articles = await ask({ titles: titles.join('|'), prop: 'revisions|description', rvprop: 'content', rvslots: 'main' });
	return (articles.query?.pages ?? []).flatMap((p) => {
		const context = sentenceAbout(text(p), film);
		// A video made to look like the film, or a line of lyrics about it, isn't the film using the song.
		if (!context || !/\b(uses?|used|usage|featur\w*|appear\w*|plays?|played|playing|soundtracks?|heard|includ\w*|inclusion|themes?|opens|credits|recorded for|sings?|sung|sang|perform\w*)\b/i.test(context)) return [];
		if (/\b(video|inspired|homage|lyrics?|references?|parod\w+|sampl\w+|filming|aesthetics?|style|reminiscent)\b/i.test(context)) return [];
		const artist = field(text(p), 'artist') || p.description?.match(/\bby (.+)$/)?.[1] || field(text(p), 'composer') || '';
		return artist ? [{ title: p.title.replace(/\s*\([^)]*\)$/, ''), artist, album: '', duration: null, url: null, context: shorten(context), source: articleUrl(p.title, withoutExtras(film)) }] : [];
	});
}

interface Used { name: string; movies?: { name: string; air_date?: string; tunefind_url?: string }[] }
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
	const artists = new Set(artistNames(artist).slice(0, 12).map(slug));
	const songs = await Promise.all([
		...[...artists].filter(Boolean).map(async (a) => ((await get<{ songs?: Used[] }>(`/artist/${a}`))?.songs ?? []).filter((s) => baseTitle(s.name) === baseTitle(title))),
		// A search only lists the songs; what they're used in is on each song.
		...isrcs.slice(0, 3).map(async (code) => {
			const list = (await get<{ songs?: { id: number }[] }>(`/song?isrc=${encodeURIComponent(code)}`))?.songs ?? [];
			return (await Promise.all(list.slice(0, 5).map((s) => get<Used>(`/song/${s.id}`)))).filter((s) => s !== null);
		})
	]);
	const used = songs.flat().flatMap((s) => s.movies ?? []);
	return [...new Map(used.map((m) => [m.name, { name: m.name, year: yearOf(m.air_date), why: { text: 'Listed on Tunefind', url: link(m.tunefind_url) } }])).values()];
}

/** The search result that fits a lead: made around the same time, or failing that the same name. */
export function bestMatch(name: string, year: number | null, results: Movie[]): Movie | undefined {
	const same = results.filter((m) => plain(m.title) === plain(name));
	const near = (m: Movie) => !!year && !!m.year && Math.abs(m.year - year) <= 1;
	return same.find(near) ?? (year ? results.find(near) : undefined) ?? same[0];
}

/** Each reason once, and only the first album: sources word its name differently. */
const reasons = (why: Source[]) => why.filter((w, i) => why.findIndex((x) => x.text === w.text || (x.text.startsWith('On ') && w.text.startsWith('On '))) === i);

/** Leads to the same movie become one. A lead without a year joins any of the same name. */
export function mergeLeads(leads: Lead[]): { name: string; year: number | null; why: Source[] }[] {
	const out: { name: string; year: number | null; why: Source[] }[] = [];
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
