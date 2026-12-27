<script lang="ts">
	import '@fontsource/gelasio/latin-700.css';
	import './game.css';
	import { onMount, tick } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { countdown, FULL, getStats, hasWon, parseSave, readHistory, saveKey, shareText, STEPS, type Answer, type Guess, type Saved } from '#lib/game.ts';
	import MovieSearch from '#lib/MovieSearch.svelte';
	import type { Movie } from '#lib/server/movies.ts';
	import Modal from './Modal.svelte';
	import Player from './Player.svelte';
	import StatsPanel from './StatsPanel.svelte';

	const SEEN = 'zimmerdle:seen-help';

	let status = $state<'loading' | 'ready' | 'empty' | 'error'>('loading');
	let date = $state('');
	let clip = $state('');
	let guesses = $state<Guess[]>([]);
	let answer = $state.raw<Answer | null>(null);
	let query = $state('');
	let choice = $state.raw<Movie | null>(null);
	let sending = $state(false);
	let message = $state('');
	let player = $state<Player>();

	let modal = $state<'' | 'about' | 'stats' | 'help'>('');
	let history = $state.raw(new Map<string, Saved>());
	let copied = $state('');
	let showAll = $state(false);
	let alsoBox = $state<HTMLElement>();
	let nextAt = 0;
	let left = $state(0);

	const won = $derived(hasWon(guesses));
	const limit = $derived(answer ? FULL : STEPS[Math.min(guesses.length, STEPS.length - 1)]);
	const picked = $derived(choice && query === choice.title ? choice : null);

	const wide = new MediaQuery('min-width: 560px', true);
	/** The other movies the song is in. Known only once the game is over. */
	const others = $derived(answer?.also ?? []);
	const room = $derived(wide.current ? 3 : 4);
	const shown = $derived(others.length > room && !showAll ? others.slice(0, room - 1) : others);
	async function toggleOthers() {
		showAll = !showAll;
		await tick();
		if (showAll) alsoBox?.scrollIntoView({ block: 'start' });
	}

	// Storage can be blocked, for example in some private windows. The game still works then.
	function stored<T>(use: (s: Storage) => T): T | null {
		try { return use(localStorage); } catch { return null; }
	}
	function readSaves() { history = stored(readHistory) ?? history; }

	/** False when today's game couldn't be fetched. */
	async function load(): Promise<boolean> {
		const res = await fetch('/api/today').catch(() => null);
		const game = res?.ok ? await res.json().catch(() => null) : null;
		if (!game) return false;
		nextAt = Date.now() + game.nextIn;
		left = game.nextIn;
		if (game.date !== date || !game.clip) {
			date = game.date;
			const saved = stored((s) => parseSave(s.getItem(saveKey(date))));
			[guesses, answer] = [saved?.guesses ?? [], saved?.answer ?? null];
			[choice, query, message, copied, showAll] = [null, '', '', '', false];
		}
		clip = game.clip ?? '';
		status = clip ? 'ready' : 'empty';
		readSaves();
		return true;
	}
	onMount(() => {
		void load().then((ok) => {
			if (!ok) status = 'error';
			else if (status === 'ready' && !guesses.length && stored((s) => !s.getItem(SEEN))) modal = 'help';
		});
		let loading = false;
		const timer = setInterval(async () => {
			left = nextAt - Date.now();
			// Bring in the new song once this one is finished with. If that fails, try again in a while.
			if (loading || left > 0 || !(answer || status === 'empty')) return;
			loading = true;
			if (!(await load())) nextAt = Date.now() + 30_000;
			loading = false;
		}, 1000);
		return () => clearInterval(timer);
	});

	/** Development only: forget today's guesses and fetch today's song again. */
	async function reset() {
		player?.stop();
		stored((s) => s.removeItem(saveKey(date)));
		date = '';
		if (!(await load())) status = 'error';
	}

	async function submit(movie: Movie | null) {
		if (sending) return;
		sending = true;
		message = '';
		const res = await fetch('/api/guess', {
			method: 'POST', headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ date, movieId: movie?.id ?? null, attempt: guesses.length + 1 })
		}).catch(() => null);
		const result = res?.ok ? await res.json().catch(() => null) : null;
		sending = false;
		if (!result) { message = 'Your guess didn’t go through. Try again.'; return; }
		player?.stop();
		guesses.push({ title: movie ? `${movie.title}${movie.year ? ` (${movie.year})` : ''}` : null, correct: result.correct });
		answer = result.answer;
		[choice, query] = [null, ''];
		stored((s) => s.setItem(saveKey(date), JSON.stringify({ guesses, answer } satisfies Saved)));
		readSaves();
		if (answer) { await tick(); player?.restart(); }
	}

	function closeModal() {
		if (modal === 'help') stored((s) => s.setItem(SEEN, '1'));
		modal = '';
	}
	async function share(e: MouseEvent) {
		const button = e.currentTarget as HTMLElement;
		const text = shareText(guesses);
		const ok = await navigator.clipboard?.writeText(text).then(() => true, () => false) || copyOldWay(text, button.parentElement!);
		copied = ok ? 'Copied' : 'Couldn’t copy';
		setTimeout(() => (copied = ''), 2000);
	}
	/** The clipboard isn't available on plain http, such as a home network address. */
	function copyOldWay(text: string, near: HTMLElement) {
		const focused = document.activeElement as HTMLElement | null;
		const area = Object.assign(document.createElement('textarea'), { value: text });
		area.style.cssText = 'position: fixed; opacity: 0';
		near.append(area); // inside an open dialog, only its own contents can be selected
		area.select();
		const ok = document.execCommand('copy');
		area.remove();
		focused?.focus();
		return ok;
	}
</script>

<svelte:head>
	<title>Zimmerdle</title>
	<meta name="description" content="A daily movie music game. Hear a clip from a score or soundtrack and guess which movie it’s from." />
</svelte:head>

{#snippet credit()}Movie data and posters from <a href="https://www.themoviedb.org">TMDB</a>. This product uses the TMDB API but is not endorsed or certified by TMDB.{/snippet}
{#snippet next()}<div><div class="dim">Next song in</div><div class="clock" role="timer">{countdown(left)}</div></div>{/snippet}
{#snippet shareButton()}<button class="b go share" onclick={share}><span aria-live="polite">{copied || 'Share'}</span></button>{/snippet}

<div class="game">
	<header>
		<div class="inner">
			<div><button class="i" aria-label="About" title="About" onclick={() => (modal = 'about')}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9.5" /><path d="M12 11v6M12 7v1.8" /></svg></button></div>
			<h1>Zimmerdle</h1>
			<div class="right">
				<button class="i" aria-label="Your stats" title="Your stats" onclick={() => (modal = 'stats')}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" aria-hidden="true"><path d="M3 21h18M4.5 21v-7h4v7M10 21V4h4v17M15.5 21V10h4v11" /></svg></button>
				<button class="i" aria-label="How to play" title="How to play" onclick={() => (modal = 'help')}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9.5" /><path d="M9.2 9.5a2.8 2.8 0 1 1 4.3 2.4c-1 .6-1.5 1.1-1.5 2.1M12 16v1.8" /></svg></button>
			</div>
		</div>
	</header>

	<main class={{ live: !answer, multi: others.length }}>
		{#if status === 'loading'}<p class="dim">Loading…</p>
		{:else if status === 'empty'}<p>There’s no song for today yet. Check back soon.</p>
		{:else if status === 'error'}<p>Today’s song couldn’t be loaded. Reload to try again.</p>
		{:else}
			<ol aria-label="Your guesses">
				{#each STEPS as _, i (i)}
					{const g = $derived(guesses[i])}
					<li class={{ yes: g?.correct, no: g && !g.correct && g.title !== null, skipped: g?.title === null, now: !answer && i === guesses.length }}>
						{#if g}
							<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" role="img" aria-label={g.correct ? 'Right:' : g.title === null ? '' : 'Wrong:'} aria-hidden={g.title === null}><path d={g.correct ? 'M2.5 8.5l3.5 4L13.5 4' : g.title === null ? 'M3 3l5 5-5 5M8.5 3l5 5-5 5' : 'M3 3l10 10M13 3L3 13'} /></svg>
							<span>{g.title ?? 'Skipped'}</span>
						{/if}
					</li>
				{/each}
			</ol>

			<div class="result-area" aria-live="polite">
				{#if answer}
					<section class="result" aria-label="Result">
						{#if answer.poster_path}<img src="https://image.tmdb.org/t/p/w185{answer.poster_path}" alt="" />{:else}<span class="poster"></span>{/if}
						<div>
							<p>{!won ? 'Not this time. It was:' : guesses.length === 1 ? 'You got it on the first try!' : `You got it in ${guesses.length}!`}</p>
							<h2 class={{ long: answer.title.length > 40 }}>{answer.title}{answer.year ? ` (${answer.year})` : ''}</h2>
							<p class="dim">{answer.track}{answer.artist ? ` by ${answer.artist}` : ''}</p>
						</div>
					</section>
					{#if others.length}
						<section class="also" aria-label="Also in" bind:this={alsoBox}>
							<h3>{won ? 'Also in' : `Also in, and ${others.length > 1 ? 'any of these' : 'it'} would have counted`}</h3>
							<ul style:--columns={Math.min(others.length, wide.current ? 3 : 2)}>
								{#each shown as m, i (i)}<li>{#if m.poster_path}<img src="https://image.tmdb.org/t/p/w92{m.poster_path}" alt="" />{:else}<span class="blank"></span>{/if}<span>{m.title} {#if m.year}<span class="dim">{m.year}</span>{/if}</span></li>{/each}
								{#if others.length > room}<li><button class="b" aria-expanded={showAll} onclick={toggleOthers}>{showAll ? 'Show fewer' : `Show ${others.length - shown.length} more`}</button></li>{/if}
							</ul>
						</section>
					{/if}
				{/if}
			</div>

			<div class="player">
				<Player bind:this={player} src={clip} {limit} />
				{#if answer}<div class="after">{@render next()}<div class="buttons"><button class="b" onclick={() => (modal = 'stats')}>See stats</button>{@render shareButton()}</div></div>{/if}
			</div>

			{#if !answer}
				<form onsubmit={(e) => { e.preventDefault(); if (picked) void submit(picked); }}>
					<MovieSearch bind:query placeholder="Which movie is this from?" onpick={(m) => { choice = m; query = m.title; }} />
					<div class="row">
						<button type="button" class="b" disabled={sending} onclick={() => submit(null)}>{guesses.length < STEPS.length - 1 ? `Skip (+${STEPS[guesses.length + 1] - limit}s)` : 'Give up'}</button>
						<button class="b go" disabled={sending || !picked}>Submit</button>
					</div>
				</form>
			{/if}
			{#if message}<p role="alert" class="bad">{message}</p>{/if}
		{/if}
	</main>

	<footer>
		{#if import.meta.env.DEV && status !== 'loading'}<button class="b reset" onclick={reset} disabled={sending}>Reset today (dev only)</button>{/if}
		<p>{@render credit()}</p>
	</footer>

	{#if modal === 'stats'}
		<Modal title="Your stats" onclose={closeModal}>
			<StatsPanel stats={getStats(history, date)} today={answer ? (won ? guesses.length : 0) : null} />
			{#if answer}<div class="after">{@render next()}{@render shareButton()}</div>{/if}
		</Modal>
	{:else if modal === 'help'}
		<Modal title="How to play" onclose={closeModal}>
			<div class="help">
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l11-2v13" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="17.5" cy="16" r="2.5" /></svg>
				<p>Listen to the clip, then search for the movie you think it’s from. If a song is in several movies, any of them counts.</p>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 9h19v6h-19zM6 9v6M11 9v6" /><path d="M2.5 9H11v6H2.5z" fill="#8fd97b" fill-opacity=".35" /></svg>
				<p>Every skip or wrong guess unlocks more of the clip, from 2 seconds up to 30.</p>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h10V10a5 5 0 0 1-10 0zM7 5.5H3.5V7A3.5 3.5 0 0 0 7 10.5M17 5.5h3.5V7a3.5 3.5 0 0 1-3.5 3.5M12 15v5M8 20.5h8" /></svg>
				<p>You get six tries. Name it in as few as you can, then share your score.</p>
			</div>
			<button class="b go wide" onclick={closeModal}>Play</button>
		</Modal>
	{:else if modal === 'about'}
		<Modal title="About Zimmerdle" onclose={closeModal}>
			<div class="about">
				<p>Zimmerdle is a daily movie music game. You hear a short clip of a song, and you guess which movie it’s from.</p>
				<p>It could be part of the score, the music written for the movie. Or it could be a song from the soundtrack, like an old hit that plays in a big scene.</p>
				<p>Some songs have been in more than one movie. When that happens, any of them is a right answer.</p>
				<p>There’s one new song a day, and everyone gets the same one.</p>
				<p>It’s inspired by Heardle, the daily song game.</p>
				<p>Your stats are saved in this browser only.</p>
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
	main { flex: 1; width: 100%; max-width: 700px; margin: 0 auto; padding: 20px 16px 24px; display: flex; flex-direction: column; gap: 18px; }
	ol, ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 7px; }
	ol li { min-height: 46px; padding: 8px 14px; border: 1px solid var(--mid); display: flex; gap: 10px; align-items: center; overflow-wrap: anywhere; }
	ol li svg { flex: none; }
	li.now, li.skipped { border-color: var(--line); }
	li.skipped { color: var(--dim); }
	li.yes { border-color: #4caf50; }
	li.yes svg { color: #4caf50; }
	li.no { border-color: var(--bad); }
	li.no svg { color: var(--bad); }
	.result-area:empty, .result-area:not(:has(section)) { display: none; }
	.result { display: flex; gap: 18px; align-items: center; }
	.result img, .poster { width: 110px; height: 166px; flex: none; object-fit: cover; background: #3b3b3b; }
	.result h2 { margin: 8px 0; font-size: 24px; line-height: 1.25; overflow-wrap: anywhere; }
	.result h2.long { font-size: 21px; }
	.also { margin-top: 14px; scroll-margin-top: 16px; }
	.also h3 { font-size: 15px; color: var(--dim); font-weight: 400; }
	.also ul { margin-top: 8px; display: grid; grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); gap: 8px 14px; }
	.also li { display: flex; gap: 10px; align-items: center; min-width: 0; font-size: 15px; line-height: 1.25; overflow-wrap: anywhere; }
	.also button { width: 100%; min-height: 44px; padding: 0 10px; }
	.also img, .blank { width: 30px; height: 44px; flex: none; object-fit: cover; background: #3b3b3b; }
	.player { display: flex; flex-direction: column; gap: 18px; }
	/* With other movies to list, rows tighten up and the player and buttons stay in view. */
	.multi ol { gap: 6px; }
	.multi ol li { min-height: 38px; padding-block: 4px; }
	.multi .player { gap: 16px; margin-top: -10px; padding-top: 10px; background: var(--bg); }
	.multi .after { padding-block: 14px; }
	@media (min-height: 640px) { .multi .player { position: sticky; bottom: 0; z-index: 2; } }
	form { display: flex; flex-direction: column; gap: 16px; }
	.row { display: flex; justify-content: space-between; gap: 12px; }
	.bad { color: var(--bad); }
	.after { border-top: 1px solid var(--mid); padding-top: 18px; display: flex; flex-wrap: wrap; gap: 14px 24px; align-items: center; justify-content: space-between; }
	.after .clock { font-size: 24px; }
	:global(dialog) .after { margin-top: 24px; }
	.buttons { display: flex; gap: 10px; }
	.share { min-width: 84px; }
	footer { padding: 0 16px 20px; display: flex; flex-direction: column; gap: 16px; align-items: center; text-align: center; font-size: 13px; color: var(--dim); }
	.reset { border-style: dashed; color: var(--dim); font-size: 15px; }
	.help { display: grid; grid-template-columns: 34px 1fr; gap: 20px 16px; align-items: center; }
	.help svg { width: 34px; height: 34px; fill: none; stroke: #8fd97b; stroke-width: 1.5; }
	.wide { width: 100%; margin-top: 24px; }
	.about { display: flex; flex-direction: column; gap: 14px; }
	.credit { border-top: 1px solid var(--mid); padding-top: 14px; font-size: 15px; }
	@media (max-width: 559.98px) {
		h1 { font-size: 27px; }
		.multi .result img, .multi .poster { width: 80px; height: 120px; }
		.multi .result h2 { margin: 4px 0; font-size: 21px; }
		.result h2.long { font-size: 18px; }
		/* While guessing, keep the player and search within reach of a thumb. */
		.live .player { margin-top: auto; }
	}
</style>
