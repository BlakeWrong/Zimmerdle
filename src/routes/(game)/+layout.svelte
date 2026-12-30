<script lang="ts">
	import '@fontsource/gelasio/latin-700.css';
	import '../game.css';
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { countdown, getStats, hasWon, isOver } from '#lib/game.ts';
	import Modal from './Modal.svelte';
	import ResetStats from './ResetStats.svelte';
	import { setProgress, stored } from './progress.svelte.ts';
	import ShareButton from './ShareButton.svelte';
	import StatsPanel from './StatsPanel.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const progress = setProgress();

	const todays = $derived(progress.history.get(data.today));
	/** The day on screen; its row is picked out in the stats. */
	const shown = $derived(progress.history.get(page.params.date ?? data.today));
	/** Opens on the month of the day being looked at. */
	const archiveHref = $derived(page.params.date ? `/archive?month=${page.params.date.slice(0, 7)}` : '/archive');

	onMount(() => {
		progress.read();
		void progress.sendEarlier();
		progress.countFrom(data.nextIn);
		let loading = false;
		const timer = setInterval(async () => {
			progress.left = progress.nextAt - Date.now();
			// A new day: there's one more in the archive. If that fails, try again in a while.
			if (loading || progress.left > 0) return;
			loading = true;
			const before = data.today;
			await invalidateAll().catch(() => {});
			progress.countFrom(data.today === before ? 30_000 : data.nextIn);
			loading = false;
		}, 1000);
		return () => clearInterval(timer);
	});
	function closeModal() {
		if (progress.modal === 'help') stored((s) => s.setItem('zimmerdle:seen-help', '1'));
		progress.modal = '';
	}
</script>

{#snippet credit()}Movie data and posters from <a href="https://www.themoviedb.org">TMDB</a>. This product uses the TMDB API but is not endorsed or certified by TMDB.{/snippet}

<!-- Another tab may have played a day -->
<svelte:window onstorage={() => progress.read()} onpageshow={(e) => { if (e.persisted) progress.read(); }} />

<div class="game">
	<header>
		<div class="inner">
			<div><button class="i" aria-label="About" title="About" onclick={() => (progress.modal = 'about')}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9.5" /><path d="M12 11v6M12 7v1.8" /></svg></button><a class="i" href={archiveHref} aria-label="Archive" title="Archive" aria-current={page.route.id === '/(game)/archive' ? 'page' : undefined}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" aria-hidden="true"><path d="M3.5 5.5h17v15h-17zM3.5 10h17M8 2.5v5M16 2.5v5M8 14h1.5M14.5 14H16M8 17.5h1.5" /></svg></a></div>
			<h1><a href="/" title="Today’s song">Zimmerdle</a></h1>
			<div class="right">
				<button class="i" aria-label="Your stats" title="Your stats" onclick={() => (progress.modal = 'stats')}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" aria-hidden="true"><path d="M3 21h18M4.5 21v-7h4v7M10 21V4h4v17M15.5 21V10h4v11" /></svg></button>
				<button class="i" aria-label="How to play" title="How to play" onclick={() => (progress.modal = 'help')}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9.5" /><path d="M9.2 9.5a2.8 2.8 0 1 1 4.3 2.4c-1 .6-1.5 1.1-1.5 2.1M12 16v1.8" /></svg></button>
			</div>
		</div>
	</header>

	{@render children()}

	<footer><p>{@render credit()}</p></footer>

	{#if progress.modal === 'stats'}
		<Modal title="Your stats" onclose={closeModal}>
			<StatsPanel stats={getStats(progress.history, data.today)} now={shown && isOver(shown) ? (hasWon(shown.guesses) ? shown.guesses.length : 0) : null} />
			<div class="days"><p class="dim">Past days count here, but not toward your streaks.</p><a class="b" href="/archive" onclick={closeModal}>See every day</a></div>
			{#if todays && isOver(todays)}<div class="after"><div><div class="dim">Next song in</div><div class="clock" role="timer">{countdown(progress.left)}</div></div><ShareButton date={data.today} guesses={todays.guesses} main /></div>{/if}
			<ResetStats />
		</Modal>
	{:else if progress.modal === 'help'}
		<Modal title="How to play" onclose={closeModal}>
			<div class="help">
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l11-2v13" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="17.5" cy="16" r="2.5" /></svg>
				<p>Listen to the clip, then search for the movie you think it’s from. If a song is in several movies, any of them counts.</p>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 9h19v6h-19zM6 9v6M11 9v6" /><path d="M2.5 9H11v6H2.5z" fill="#8fd97b" fill-opacity=".35" /></svg>
				<p>Every skip or wrong guess unlocks more of the clip, from 2 seconds up to 30.</p>
				<svg class="near" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 5.5h17v13h-17zM7 13c1.7-3 3.4-3 5-1.200s3.300 1.800 5-1.200" /></svg>
				<p>A yellow guess is close: right franchise, wrong movie. It still uses up a try.</p>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h10V10a5 5 0 0 1-10 0zM7 5.5H3.5V7A3.5 3.5 0 0 0 7 10.5M17 5.5h3.5V7a3.5 3.5 0 0 1-3.5 3.5M12 15v5M8 20.5h8" /></svg>
				<p>You get six tries. Name it in as few as you can, then share your score.</p>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 5.5h17v15h-17zM3.5 10h17M8 2.5v5M16 2.5v5" /></svg>
				<p>Missed a day? Play it any time from the archive.</p>
			</div>
			<button class="b go wide" onclick={closeModal}>Play</button>
		</Modal>
	{:else if progress.modal === 'about'}
		<Modal title="About Zimmerdle" onclose={closeModal}>
			<div class="about">
				<p>Zimmerdle is a daily movie music game. You hear a short clip of a song, and you guess which movie it’s from.</p>
				<p>It could be part of the score, the music written for the movie. Or it could be a song from the soundtrack, like an old hit that plays in a big scene.</p>
				<p>Some songs have been in more than one movie. When that happens, any of them is a right answer.</p>
				<p>There’s one new song a day, and everyone gets the same one. Every past day is in the archive.</p>
				<p>It’s inspired by Heardle, the daily song game.</p>
				<p>Your results and stats are saved in this browser. Everyone’s guesses are also counted, without names, to show how each day went.</p>
				<p class="credit dim">{@render credit()}</p>
			</div>
		</Modal>
	{/if}
</div>

<style>
	header { border-bottom: 1px solid var(--mid); }
	.inner { max-width: 700px; margin: 0 auto; padding: 10px 16px; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; }
	.inner > div { display: flex; margin-left: -12px; }
	.inner > .right { justify-content: flex-end; margin: 0 -12px 0 0; }
	h1 { font-family: Georgia, Gelasio, serif; font-size: 34px; line-height: 1.2; }
	h1 a, h1 a:hover { color: #fff; text-decoration: none; }
	a.i { border: solid transparent; border-width: 3px 0; }
	a.i[aria-current] { border-bottom-color: #4caf50; }
	.days { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-top: 20px; font-size: 15px; }
	.days a { flex: none; font-size: 17px; }
	.after { margin-top: 20px; border-top: 1px solid var(--mid); padding-top: 18px; display: flex; gap: 14px 24px; align-items: center; justify-content: space-between; }
	.after .clock { font-size: 24px; }
	footer { padding: 0 16px 20px; text-align: center; font-size: 13px; color: var(--dim); }
	.help { display: grid; grid-template-columns: 34px 1fr; gap: 20px 16px; align-items: center; }
	.help svg { width: 34px; height: 34px; fill: none; stroke: #8fd97b; stroke-width: 1.5; }
	.help .near { stroke: var(--near); }
	.wide { width: 100%; margin-top: 24px; }
	.about { display: flex; flex-direction: column; gap: 14px; }
	.credit { border-top: 1px solid var(--mid); padding-top: 14px; font-size: 15px; }
	@media (max-width: 559.98px) { h1 { font-size: 27px; } }
</style>
