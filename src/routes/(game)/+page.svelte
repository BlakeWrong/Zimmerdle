<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { countdown, isOver } from '#lib/game.ts';
	import Game from './Game.svelte';
	import { getProgress } from './progress.svelte.ts';
	import ShareButton from './ShareButton.svelte';

	const progress = getProgress();
	let status = $state<'loading' | 'ready' | 'empty' | 'error'>('loading');
	let date = $state('');
	let clip = $state('');
	let nextAt = 0;
	let left = $state(0);
	let leaving = false;

	/** False when today's game couldn't be fetched. */
	async function load(): Promise<boolean> {
		const res = await fetch('/api/today').catch(() => null);
		const game = res?.ok ? await res.json().catch(() => null) : null;
		if (!game) return false;
		nextAt = Date.now() + game.nextIn;
		left = game.nextIn;
		progress.read();
		date = game.date;
		clip = game.clip ?? '';
		status = clip ? 'ready' : 'empty';
		return true;
	}
	onMount(() => {
		void load().then((ok) => { if (!ok) status = 'error'; });
		let loading = false;
		const timer = setInterval(async () => {
			left = nextAt - Date.now();
			// Bring in the new song once this one is finished with. If that fails, try again in a while.
			if (loading || leaving || left > 0 || !(status === 'empty' || isOver(progress.history.get(date)))) return;
			loading = true;
			if (!(await load())) nextAt = Date.now() + 30_000;
			loading = false;
		}, 1000);
		return () => clearInterval(timer);
	});
	/** Finished after midnight, so it's a past day now. Show the result there. */
	function finished(late: boolean) {
		if (!late) return;
		leaving = true;
		void goto(`/archive/${date}`, { replace: true, refreshAll: true });
	}
</script>

<svelte:head>
	<title>Zimmerdle</title>
	<meta name="description" content="A daily movie music game. Hear a clip from a score or soundtrack and guess which movie it’s from." />
</svelte:head>

{#if status === 'ready'}
	{#key `${date} ${progress.erased}`}
		<Game {date} {clip} onfinish={finished} onreset={load}>
			{#snippet bar(guesses)}
				<div><div class="dim">Next song in</div><div class="clock" role="timer">{countdown(left)}</div></div>
				<div class="buttons"><button class="b" onclick={() => (progress.modal = 'stats')}>See stats</button><ShareButton {date} {guesses} main /></div>
			{/snippet}
			{#snippet below()}<a class="b" href="/archive">Play a past day</a>{/snippet}
		</Game>
	{/key}
{:else}
	<main>
		{#if status === 'loading'}<p class="dim">Loading…</p>
		{:else if status === 'empty'}<p>There’s no song for today yet. Check back soon.</p>
		{:else}<p>Today’s song couldn’t be loaded. Reload to try again.</p>{/if}
	</main>
{/if}

<style>
	main { flex: 1; width: 100%; max-width: 700px; margin: 0 auto; padding: 20px 16px 24px; }
</style>
