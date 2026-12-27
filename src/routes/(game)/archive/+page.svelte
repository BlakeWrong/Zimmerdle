<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { addDays, daysBetween, formatDate, weekday } from '#lib/dates.ts';
	import { hasWon, isOver, STEPS } from '#lib/game.ts';
	import { getProgress } from '../progress.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const progress = getProgress();
	const wide = new MediaQuery('min-width: 560px', true);

	/** Newest first */
	const months = $derived([...new Set(daysBetween(data.first, data.today).map((d) => d.slice(0, 7)))].reverse());
	const asked = $derived(page.url.searchParams.get('month') ?? '');
	const month = $derived(months.includes(asked) ? asked : months[0]);
	const at = $derived(months.indexOf(month));
	const show = (m: string) => goto(`/archive?month=${m}`, { replace: true, reset: false });

	const playable = (d: string) => d >= data.first && d <= data.today && !data.missing.includes(d);
	const cells = $derived.by(() => {
		const first = `${month}-01`;
		return daysBetween(first, addDays(`${addDays(first, 31).slice(0, 7)}-01`, -1)).map((date) => {
			const saved = progress.history.get(date);
			const now = date === data.today;
			const tries = saved?.guesses.length ?? 0;
			const over = isOver(saved), won = over && hasWon(saved!.guesses), late = !!saved?.late;
			const state = !playable(date) ? 'off' : won ? (late ? 'later' : 'won') : over ? 'missed' : tries ? 'started' : 'new';
			const said = {
				off: date > data.today ? 'not out yet' : date < data.first ? 'before the first song' : 'no song that day',
				won: `got it in ${tries}`, later: `got it in ${tries}, played later`, missed: 'missed',
				started: `started, ${tries} of ${STEPS.length} tries used`, new: 'not played'
			}[state];
			return { date, now, tries, state, day: Number(date.slice(8)), label: `${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}, ${said}` };
		});
	});
	const summary = $derived.by(() => {
		const out = cells.filter((c) => c.state !== 'off');
		const won = out.filter((c) => c.state === 'won' || c.state === 'later').length;
		return `${won + out.filter((c) => c.state === 'missed').length} of ${out.length} played, ${won} won`;
	});
	const unplayed = $derived(daysBetween(data.first, addDays(data.today, -1)).filter((d) => playable(d) && !isOver(progress.history.get(d))));
	const random = () => goto(`/archive/${unplayed[Math.floor(Math.random() * unplayed.length)]}`);
</script>

<svelte:head>
	<title>Archive | Zimmerdle</title>
	<meta name="description" content="Every past Zimmerdle. Pick any day, hear the clip, and guess which movie it’s from." />
</svelte:head>

{#snippet cross(size: number)}<svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="#ff5a5a" stroke-width="2.2" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" /></svg>{/snippet}

<main>
	<div class="head"><h2>Archive</h2><button class="b" disabled={!progress.ready || !unplayed.length} onclick={random}>Random unplayed day</button></div>
	<div class="bar">
		<div class="month">
			<button class="i" disabled={at === months.length - 1} aria-label="Previous month" onclick={() => show(months[at + 1])}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" aria-hidden="true"><path d="M15 4l-8 8 8 8" /></svg></button>
			<select aria-label="Month" value={month} onchange={(e) => show(e.currentTarget.value)}>{#each months as m (m)}<option value={m}>{formatDate(`${m}-01`, { month: 'long', year: 'numeric' })}</option>{/each}</select>
			<button class="i" disabled={at === 0} aria-label="Next month" onclick={() => show(months[at - 1])}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" aria-hidden="true"><path d="M9 4l8 8-8 8" /></svg></button>
		</div>
		<div class="dim" aria-live="polite">{progress.ready ? summary : ''}</div>
	</div>
	<div>
		<div class="grid names" aria-hidden="true">{#each ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as name}<span>{name}</span>{/each}</div>
		<div class="grid">
			{#each cells as c (c.date)}
				<svelte:element this={c.state === 'off' ? 'div' : 'a'} class={['cell', c.state, { now: c.now }]} style:grid-column-start={c.day === 1 ? weekday(c.date) + 1 : undefined}
					role={c.state === 'off' ? 'img' : undefined} href={c.state === 'off' ? undefined : c.now ? '/' : `/archive/${c.date}`} aria-label={c.label}>
					<span class="date">{c.now && wide.current ? 'Today' : c.day}</span>
					<span class="mark">
						{#if c.state === 'won' || c.state === 'later'}{c.tries}
						{:else if c.state === 'missed'}{@render cross(20)}
						{:else if c.state === 'started'}<span class="part"><span style:width="{(c.tries / STEPS.length) * 100}%"></span></span>
						{:else if c.now}<svg width="22" height="22" viewBox="0 0 24 24" fill="#8fd97b" aria-hidden="true"><path d="M7 3.5v17L20.5 12z" /></svg>{/if}
					</span>
				</svelte:element>
			{/each}
		</div>
	</div>
	{#if progress.ready && !progress.history.size}<div class="fresh"><strong>Nothing played yet</strong><p class="dim">Pick any day to play it. Your results will fill in here as you go.</p></div>{/if}
	<ul aria-label="What the squares mean">
		<li><span class="key won" aria-hidden="true">3</span>Got it that day</li>
		<li><span class="key later" aria-hidden="true">3</span>Got it later</li>
		<li><span class="key missed" aria-hidden="true">{@render cross(12)}</span>Missed</li>
		<li><span class="key" aria-hidden="true"><span class="part"><span style:width="40%"></span></span></span>Started</li>
		<li><span class="key" aria-hidden="true"></span>Not played</li>
	</ul>
	<p class="dim note">The number is how many tries it took. Past days count in your stats, but not toward your streaks.</p>
</main>

<style>
	main { flex: 1; width: 100%; max-width: 700px; margin: 0 auto; padding: 20px 16px 32px; display: flex; flex-direction: column; gap: 16px; }
	.head { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
	h2 { font-size: 24px; line-height: 1.2; }
	.bar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 4px 16px; }
	.month { display: flex; align-items: center; margin-left: -12px; }
	select { height: 48px; padding: 0 6px; background: var(--bg); color: #fff; border: 0; font: inherit; font-size: 19px; font-weight: 700; cursor: pointer; }
	.grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 7px; }
	.names { padding-bottom: 6px; font-size: 14px; color: var(--dim); text-align: center; }
	.cell { min-width: 0; height: 82px; display: flex; flex-direction: column; border: 1px solid var(--line); text-decoration: none; }
	a.cell, a.cell:hover { color: #fff; }
	a.cell:hover { outline: 2px solid var(--line); outline-offset: 1px; }
	.date { padding: 3px 0 0 6px; font-size: 13px; line-height: 1.3; }
	.mark { flex: 1; display: grid; place-items: center; padding-bottom: 6px; font-size: 26px; font-weight: 700; line-height: 1; }
	.now { border-color: #fff; }
	.now .date { font-weight: 700; }
	.off { border-color: #2e2e2e; color: #7d7d7d; }
	.won { background: var(--good); border-color: var(--good); }
	.later { border-color: #4caf50; }
	.later .mark, .key.later { color: #8fd97b; }
	.missed { border-color: var(--bad); }
	.part { display: block; width: 46px; height: 10px; border: 1px solid #fff; }
	.part span { display: block; height: 100%; background: #fff; }
	.fresh { border: 1px solid var(--line); padding: 16px 18px; }
	ul { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 10px 20px; font-size: 15px; }
	li { display: flex; gap: 8px; align-items: center; }
	.key { width: 26px; height: 26px; display: grid; place-items: center; border: 1px solid var(--line); font-size: 14px; font-weight: 700; }
	.key.won { border-color: var(--good); }
	.key.later { border-color: #4caf50; }
	.key.missed { border-color: var(--bad); }
	.key .part { width: 16px; height: 7px; }
	.note { font-size: 15px; }
	@media (max-width: 559.98px) {
		.grid { gap: 5px; }
		.cell { height: 58px; }
		.mark { font-size: 21px; }
		.cell .part { width: 30px; }
	}
</style>
