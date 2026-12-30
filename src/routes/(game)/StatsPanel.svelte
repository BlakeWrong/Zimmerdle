<script lang="ts">
	import Bars from '#lib/Bars.svelte';
	import type { Stats } from '#lib/game.ts';
	let { stats, now }: { stats: Stats; /** The row for the day on screen: guesses it took, 0 for a miss, null while unfinished. */ now: number | null } = $props();
	const totals = $derived([[stats.played, 'Played'], [`${stats.wonPercent}%`, 'Won'], [stats.streak, 'Current streak'], [stats.best, 'Best streak']]);
	const rows = $derived([...stats.wins.map((n, i) => ({ n, label: String(i + 1), now: now === i + 1 })), { n: stats.missed, label: 'Missed', now: now === 0 }]);
</script>

<div class="totals">{#each totals as [n, label] (label)}<div><strong>{n}</strong><span>{label}</span></div>{/each}</div>
<h3>Guesses it took</h3>
<Bars {rows} />

<style>
	.totals { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
	.totals div { display: flex; flex-direction: column; }
	.totals strong { font-size: 26px; line-height: 1.2; }
	.totals span { font-size: 14px; line-height: 1.25; color: var(--dim); }
	h3 { margin: 24px 0 10px !important; font-size: 16px; }
</style>
