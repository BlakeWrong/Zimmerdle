import { expect, it } from 'vitest';
import type { Saved } from '../src/lib/game';
import { movePage, receive } from '../src/lib/move';

const day = 'zimmerdle:v2:2027-01-01';
const answer = { title: 'Dune', year: 2021, poster_path: null, track: 'x', artist: null };
const won: Saved = { guesses: [{ title: 'Dune (2021)', correct: true }], answer };
const lost: Saved = { guesses: Array(6).fill({ title: null, correct: false }), answer };
const started: Saved = { guesses: [{ title: null, correct: false }], answer: null };

function store(items: Record<string, unknown> = {}) {
	const map = new Map(Object.entries(items).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
	return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => map.set(k, v) } as unknown as Storage & { map: Map<string, string> };
}
const link = (items: Record<string, unknown>, from = 'old.test') =>
	'#moved=' + encodeURIComponent(JSON.stringify({ from, items: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])) }));
const saved = (s: { map: Map<string, string> }) => JSON.parse(s.map.get(day) ?? 'null');

it('brings results and settings, but nothing else', () => {
	const s = store();
	receive(link({ [day]: won, 'zimmerdle:volume': '{"level":0.2}', 'zimmerdle:seen-help': '1', other: 'x', 'zimmerdle:v2:soon': won, 'zimmerdle:moved:a': '1' }), s);
	expect([...s.map.keys()].sort()).toEqual(['zimmerdle:moved:old.test', 'zimmerdle:seen-help', day, 'zimmerdle:volume'].sort());
	expect(saved(s)).toEqual(won);
});
it('keeps the better of two games for a day, and settings already chosen here', () => {
	const after = (here: Saved, theirs: Saved) => { const s = store({ [day]: here, 'zimmerdle:volume': 'mine' }); receive(link({ [day]: theirs, 'zimmerdle:volume': 'theirs' }), s); expect(s.map.get('zimmerdle:volume')).toBe('mine'); return saved(s); };
	expect(after(started, won)).toEqual(won);
	expect(after(won, started)).toEqual(won);
	expect(after(lost, won)).toEqual(lost);
	expect(after({ ...won, late: true }, lost)).toEqual(lost);
});
it('takes each old address once, so erased results stay erased', () => {
	const s = store();
	receive(link({ [day]: won }), s);
	s.map.delete(day);
	receive(link({ [day]: won }), s);
	expect(saved(s)).toBeNull();
	receive(link({ [day]: lost }, 'www.old.test'), s);
	expect(saved(s)).toEqual(lost);
});
it('ignores saves that would break the game', () => {
	for (const bad of [{ guesses: [null], answer: null }, { guesses: Array(7).fill(started.guesses[0]), answer: null }, { guesses: [{ title: 3, correct: true }], answer }, { ...won, answer: {} }, { ...won, answer: { ...answer, also: [null] } }, '{oops']) {
		const s = store();
		receive(link({ [day]: bad }), s);
		expect(saved(s)).toBeNull();
	}
	for (const hash of ['', '#moved=', '#moved=%', '#moved=null', '#moved={}', '#moved={"from":"a"}']) { const s = store(); receive(hash, s); expect(s.map.size).toBe(0); }
});
it("can't be made to run a visitor's own markup", () => {
	const page = movePage('https://new.test/</script><script>x()"&');
	expect(page.match(/<script>/g)).toHaveLength(1);
	expect(page).not.toContain('href="https://new.test/</');
});
