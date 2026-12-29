import { parseSave, saveKey, type Saved } from './game';

// Browsers keep results per address. When the game moves to a new one, the old address sends each
// visitor on with their results after the #, a part of the link that is never sent to a server.

const ALL = 'zimmerdle:';
const DAY = saveKey('');
const MARK = '#moved=';
/** Set once an address's results have arrived, so results erased since don't come back. */
const movedKey = (host: string) => `${ALL}moved:${host}`;

/** The page an old address answers with. `to` is the same page on the new one. */
export function movePage(to: string): string {
	const attr = to.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
	const js = (value: string) => JSON.stringify(value).replaceAll('<', '\\u003c');
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Zimmerdle</title>
<link rel="canonical" href="${attr}" />
<style>body { background: #121212; color: #fff; font: 18px sans-serif; text-align: center; padding: 60px 16px } a { color: #8fd97b }</style>
<script>
var to = ${js(to)};
try {
	var items = {}, any = false;
	for (var i = 0; i < localStorage.length; i++) {
		var key = localStorage.key(i);
		if (key.indexOf(${js(ALL)}) === 0) { items[key] = localStorage.getItem(key); any = true; }
	}
	if (any) to += ${js(MARK)} + encodeURIComponent(JSON.stringify({ from: location.host, items: items }));
} catch (e) { /* storage is blocked, so there's nothing to bring */ }
location.replace(to);
</script>
<noscript><meta http-equiv="refresh" content="0; url=${attr}" /></noscript>
</head>
<body><p>Zimmerdle has moved. <a href="${attr}">Keep playing</a></p></body>
</html>
`;
}

// Anyone can write a link, so take only what the game itself could have saved.
const text = (v: unknown) => typeof v === 'string';
const orNull = (v: unknown, ok: (v: unknown) => boolean) => v === null || v === undefined || ok(v);
const isFilm = (f: any) => !!f && text(f.title) && orNull(f.year, Number.isFinite) && orNull(f.poster_path, text);
function readDay(value: unknown): Saved | null {
	const saved = typeof value === 'string' ? parseSave(value) : null;
	if (!saved || saved.guesses.length > 6) return null;
	if (!saved.guesses.every((g: any) => !!g && orNull(g.title, text) && typeof g.correct === 'boolean')) return null;
	const a = saved.answer;
	if (a && !(isFilm(a) && text(a.track) && orNull(a.artist, text) && (a.also === undefined || (Array.isArray(a.also) && a.also.every(isFilm))))) return null;
	return saved;
}
/** Finished beats unfinished, then on its own day beats late, then further along. */
const rank = (s: Saved | null) => (!s ? -1 : s.answer ? (s.late ? 100 : 200) : s.guesses.length);

/** Adds what a link brought to what this browser has. */
export function receive(hash: string, storage: Storage): void {
	if (!hash.startsWith(MARK)) return;
	let sent: { from?: unknown; items?: Record<string, unknown> } | null;
	try { sent = JSON.parse(decodeURIComponent(hash.slice(MARK.length))); } catch { return; }
	if (typeof sent?.from !== 'string' || !sent.items || typeof sent.items !== 'object') return;
	if (storage.getItem(movedKey(sent.from))) return;
	for (const [key, value] of Object.entries(sent.items)) {
		if (typeof value !== 'string') continue;
		if (key.startsWith(DAY)) {
			const theirs = /^\d{4}-\d\d-\d\d$/.test(key.slice(DAY.length)) ? readDay(value) : null;
			if (theirs && rank(theirs) > rank(parseSave(storage.getItem(key)))) storage.setItem(key, JSON.stringify(theirs));
		} else if ((key === 'zimmerdle:volume' || key === 'zimmerdle:seen-help') && storage.getItem(key) === null) storage.setItem(key, value);
	}
	storage.setItem(movedKey(sent.from), '1');
}
export const hasArrived = (hash: string) => hash.startsWith(MARK);
