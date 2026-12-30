<script lang="ts">
	import Bars from '#lib/Bars.svelte';
	import { percent } from '#lib/game.ts';
	import type { Spread } from '#lib/server/plays.ts';

	let { date, now }: { date: string; /** Guesses it took this player, 0 for a miss. */ now: number } = $props();
	let all = $state.raw<Spread | null>(null);
	$effect(() => {
		let stale = false;
		void fetch(`/api/results?date=${date}`).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((r) => { if (!stale) all = r; });
		return () => { stale = true; };
	});
	const row = (n: number, label: string, mine: boolean) => ({ n, label, now: mine, text: percent(n, all!.finished) });
</script>

{#if all}
	<section aria-label="How everyone did">
		<h3>How everyone did</h3>
		<p class="dim">{percent(all.finished - all.missed, all.finished)} got it, out of {all.finished.toLocaleString('en-US')} {all.finished === 1 ? 'person' : 'people'} so far. Your result is in green.</p>
		<Bars rows={[...all.wins.map((n, i) => row(n, String(i + 1), now === i + 1)), row(all.missed, 'Missed', now === 0)]} />
	</section>
{/if}

<style>
	section { border-top: 1px solid var(--mid); padding-top: 18px; }
	h3 { font-size: 18px; }
	p { margin: 4px 0 12px; font-size: 15px; }
</style>
