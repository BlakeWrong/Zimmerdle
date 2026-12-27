<script lang="ts">
	import type { Stats } from '#lib/game.ts';
	let { stats, now }: { stats: Stats; /** The row for the day on screen: guesses it took, 0 for a miss, null while unfinished. */ now: number | null } = $props();
	const totals = $derived([[stats.played, 'Played'], [`${stats.wonPercent}%`, 'Won'], [stats.streak, 'Current streak'], [stats.best, 'Best streak']]);
	const rows = $derived([...stats.wins.map((n, i) => ({ n, label: String(i + 1), now: now === i + 1 })), { n: stats.missed, label: 'Missed', now: now === 0 }]);
	const most = $derived(Math.max(1, ...rows.map((r) => r.n)));
</script>

<div class="totals">{#each totals as [n, label] (label)}<div><strong>{n}</strong><span>{label}</span></div>{/each}</div>
<h3>Guesses it took</h3>
<div class="rows">
	{#each rows as r (r.label)}<div><span class="label">{r.label}</span><span class="track"><span class={['fill', { now: r.now }]} style:width="{(r.n / most) * 100}%">{r.n}</span></span></div>{/each}
</div>

<style>
	.totals { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
	.totals div { display: flex; flex-direction: column; }
	.totals strong { font-size: 26px; line-height: 1.2; }
	.totals span { font-size: 14px; line-height: 1.25; color: var(--dim); }
	h3 { margin: 24px 0 10px !important; font-size: 16px; }
	.rows { display: flex; flex-direction: column; gap: 5px; }
	.rows div { display: flex; gap: 10px; align-items: center; font-size: 15px; }
	.label { width: 52px; flex: none; color: var(--dim); }
	.track { flex: 1; }
	.fill { display: block; min-width: 26px; padding: 2px 8px; background: var(--mid); text-align: right; font-weight: 700; }
	.now { background: var(--good); }
</style>
