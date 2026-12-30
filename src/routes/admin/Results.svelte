<script lang="ts">
	import Bars from '#lib/Bars.svelte';
	import { percent } from '#lib/game.ts';
	import type { DayResult, Results, Spread } from '#lib/server/plays.ts';
	import { weekdayDate } from './clips.ts';

	let { results, today, onsong }: { results: Results; today: string; onsong: (id: number) => void } = $props();

	let order = $state<'newest' | 'hardest' | 'easiest'>('newest');
	let picked = $state('');
	const got = (s: Spread) => s.finished - s.missed;
	const share = (s: Spread, n: number) => (s.finished ? percent(n, s.finished) : '–');
	/** Average guesses, counting a miss as one more than the last try. */
	const effort = (d: DayResult) => [...d.wins, d.missed].reduce((sum, n, i) => sum + n * (i + 1), 0) / d.finished;
	const days = $derived.by(() => {
		if (order === 'newest') return results.days;
		const way = order === 'hardest' ? 1 : -1;
		return results.days.filter((d) => d.finished).sort((a, b) => way * (got(a) / a.finished - got(b) / b.finished || effort(b) - effort(a)));
	});
	const day = $derived(results.days.find((d) => d.date === picked) ?? days[0]);
	const rows = (s: Spread) => [...s.wins.map((n, i) => ({ label: String(i + 1), n })), { label: 'Missed', n: s.missed }].map((r) => ({ ...r, text: s.finished ? `${r.n} (${percent(r.n, s.finished)})` : '0' }));
	const totals = $derived([
		[results.players.toLocaleString('en-US'), 'Players'],
		[results.all.finished.toLocaleString('en-US'), 'Games finished'],
		[share(results.all, got(results.all)), 'Got it'],
		[share(results.all, results.all.wins[0]), 'Got it on the first try'],
		[results.unfinished.toLocaleString('en-US'), 'Started, not finished'],
		[results.archive.toLocaleString('en-US'), 'Played from the archive']
	]);
</script>

<div class="top">
	<h1>Results</h1>
	<p class="dim">Each browser counts once a day, so someone on a phone and a laptop counts twice. Archive plays are included.</p>
</div>
<div class="totals">{#each totals as [n, label] (label)}<div><strong>{n}</strong><span class="small">{label}</span></div>{/each}</div>

<div class="split">
	<section aria-label="Days">
		<div class="head"><h2>Days</h2>
			<div class="orders" role="group" aria-label="Order">{#each ['newest', 'hardest', 'easiest'] as const as o (o)}<button class={['b', { on: order === o }]} aria-pressed={order === o} onclick={() => { order = o; picked = ''; }}>{o[0].toUpperCase() + o.slice(1)}</button>{/each}</div>
		</div>
		{#if days.length}
			<div class="scroll">
				<table>
					<thead><tr><th>Day</th><th>Song</th><th class="num">Finished</th><th class="num">Got it</th><th class="num">First try</th><th class="num">Unfinished</th><th class="num">From archive</th></tr></thead>
					<tbody>
						{#each days as d (d.date)}
							<tr class={['row', { on: d === day }]} onclick={() => (picked = d.date)}>
								<td><button class="n" aria-pressed={d === day} onclick={() => (picked = d.date)}>{d.date === today ? 'Today' : weekdayDate(d.date)}</button></td>
								<td>{d.track}<span class="small film">{d.movie}</span></td>
								<td class="num">{d.finished}</td><td class="num">{share(d, got(d))}</td><td class="num">{share(d, d.wins[0])}</td><td class="num">{d.unfinished}</td><td class="num">{d.archive}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}<p class="dim">Nobody has finished a day yet.</p>{/if}
	</section>

	<div class="side">
		{#if day}
			<section aria-label="One day">
				<h2>{day.date === today ? 'Today' : weekdayDate(day.date)}</h2>
				<p>{day.track}<span class="small film">{day.movie}</span></p>
				<h3>Guesses it took</h3>
				<Bars rows={rows(day)} />
				<h3>Most common wrong guesses</h3>
				{#if day.wrong.length}
					<ol>{#each day.wrong as w (w.movie_id)}<li><span>{w.title}{w.year ? ` (${w.year})` : ''}{#if w.close}<span class="small warn film">Right franchise</span>{/if}</span><span>{w.n}</span></li>{/each}</ol>
				{:else}<p class="dim">None yet.</p>{/if}
				{#if day.close}<p class="near">{day.close} {day.close === 1 ? 'person' : 'people'} guessed the right franchise but the wrong movie.</p>{/if}
				<button class="b" onclick={() => onsong(day.track_id)}>Open song</button>
			</section>
		{/if}
		<section aria-label="Every day">
			<h2>Every day together</h2>
			<h3>Guesses it took</h3>
			<Bars rows={rows(results.all)} />
		</section>
	</div>
</div>

<style>
	.top p { margin-top: 4px; }
	.totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 16px; margin: 20px 0 28px; }
	.totals div { display: flex; flex-direction: column; }
	.totals strong { font-size: 28px; line-height: 1.2; }
	.split { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 40px; align-items: start; }
	.head { display: flex; flex-wrap: wrap; gap: 12px; justify-content: space-between; align-items: center; margin-bottom: 16px; }
	.orders { display: flex; }
	.orders button + button { margin-left: -1px; }
	.orders .on { background: #2a2a2a; border-color: #fff; position: relative; }
	.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
	th:first-child, td:first-child { padding-left: 12px; white-space: nowrap; }
	tbody tr { cursor: pointer; }
	tbody .on { background: #1c2a1a; }
	.film { display: block; }
	.side { display: flex; flex-direction: column; gap: 32px; }
	.side p { margin-top: 4px; }
	h3 { margin: 20px 0 10px; font-size: 16px; }
	ol { list-style: none; margin: 0; padding: 0; }
	li { display: flex; justify-content: space-between; gap: 16px; padding: 8px 0; border-bottom: 1px solid var(--mid); overflow-wrap: anywhere; }
	.side .near { margin-top: 12px; }
	.side .b { margin-top: 18px; }
	@media (max-width: 1099.98px) { .split { grid-template-columns: minmax(0, 1fr); gap: 32px; } }
</style>
