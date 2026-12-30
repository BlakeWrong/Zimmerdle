<script lang="ts">
	import { onMount, tick, type Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { FULL, hasWon, STEPS, type Answer, type Guess } from '#lib/game.ts';
	import MovieSearch from '#lib/MovieSearch.svelte';
	import type { Movie } from '#lib/server/movies.ts';
	import Player from './Player.svelte';
	import Crowd from './Crowd.svelte';
	import { getProgress, playerId, stored } from './progress.svelte.ts';

	let { date, clip, top, bar, below, onfinish, onreset }: {
		/** The day being played. Make a new one of these for each day. */
		date: string;
		clip: string;
		top?: Snippet;
		/** Next to the player once the game is over. */
		bar: Snippet<[Guess[]]>;
		below?: Snippet;
		/** `late` when the day was already over. */
		onfinish?: (late: boolean) => void;
		onreset?: () => void;
	} = $props();

	const progress = getProgress();
	// svelte-ignore state_referenced_locally
	const saved = progress.history.get(date);
	let guesses = $state<Guess[]>([...(saved?.guesses ?? [])]);
	let answer = $state.raw<Answer | null>(saved?.answer ?? null);
	let query = $state('');
	let choice = $state.raw<Movie | null>(null);
	let sending = $state(false);
	let message = $state('');
	let player = $state<Player>();

	let showAll = $state(false);
	let alsoBox = $state<HTMLElement>();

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

	onMount(() => { if (!guesses.length && stored((s) => !s.getItem('zimmerdle:seen-help'))) progress.modal = 'help'; });

	async function submit(movie: Movie | null) {
		if (sending) return;
		sending = true;
		message = '';
		const res = await fetch('/api/guess', {
			method: 'POST', headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ date, movieId: movie?.id ?? null, attempt: guesses.length + 1, player: playerId() })
		}).catch(() => null);
		const result = res?.ok ? await res.json().catch(() => null) : null;
		sending = false;
		if (!result) { message = 'Your guess didn’t go through. Try again.'; return; }
		player?.stop();
		guesses.push({ title: movie ? `${movie.title}${movie.year ? ` (${movie.year})` : ''}` : null, correct: result.correct, ...(result.close ? { close: true } : {}) });
		answer = result.answer;
		[choice, query] = [null, ''];
		const late = !!answer && result.late;
		progress.save(date, { guesses: $state.snapshot(guesses), answer, ...(late ? { late } : {}) });
		if (!answer) return;
		await tick();
		player?.restart();
		onfinish?.(late);
	}

	/** Development only: forget this day's guesses. */
	function reset() {
		player?.stop();
		progress.remove(date);
		[guesses, answer, choice, query, message, showAll] = [[], null, null, '', '', false];
		onreset?.();
	}
</script>

<main class={{ live: !answer, multi: others.length, dated: top }}>
	{@render top?.()}
	<ol aria-label="Your guesses">
		{#each STEPS as _, i (i)}
			{const g = $derived(guesses[i])}
			<li class={{ yes: g?.correct, close: g?.close, no: g && !g.correct && !g.close && g.title !== null, skipped: g?.title === null, now: !answer && i === guesses.length }}>
				{#if g}
					<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" role="img" aria-label={g.correct ? 'Right:' : g.title === null ? '' : g.close ? 'Close:' : 'Wrong:'} aria-hidden={g.title === null}><path d={g.correct ? 'M2.5 8.5l3.5 4L13.5 4' : g.title === null ? 'M3 3l5 5-5 5M8.5 3l5 5-5 5' : g.close ? 'M2 9.5c2-3.5 4-3.5 6-1.5s4 2 6-1.5' : 'M3 3l10 10M13 3L3 13'} /></svg>
					<span>{g.title ?? 'Skipped'}{#if g.close}<small>Right franchise, wrong movie</small>{/if}</span>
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
		{#if answer}<div class="after">{@render bar(guesses)}</div>{/if}
	</div>

	{#if answer}<Crowd {date} now={won ? guesses.length : 0} />{/if}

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
	{#if answer}{@render below?.()}{/if}
	{#if import.meta.env.DEV}<button class="b reset" onclick={reset} disabled={sending}>Reset this day (dev only)</button>{/if}
</main>

<style>
	main { flex: 1; width: 100%; max-width: 700px; margin: 0 auto; padding: 20px 16px 24px; display: flex; flex-direction: column; gap: 18px; }
	ol, ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 7px; }
	ol li { min-height: 46px; padding: 8px 14px; border: 1px solid var(--mid); display: flex; gap: 10px; align-items: center; overflow-wrap: anywhere; }
	ol li svg { flex: none; }
	li.now, li.skipped { border-color: var(--line); }
	li.skipped { color: var(--dim); }
	li.yes { border-color: #4caf50; }
	li.yes svg { color: #4caf50; }
	li.close { border-color: var(--near); }
	li.close svg, li small { color: var(--near); }
	li small { display: block; font-size: 14px; line-height: 1.25; }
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
	.after :global(.clock) { font-size: 24px; }
	.after :global(.buttons) { display: flex; gap: 10px; }
	.reset { align-self: center; border-style: dashed; color: var(--dim); font-size: 15px; }
	@media (max-width: 559.98px) {
		.multi .result img, .multi .poster { width: 80px; height: 120px; }
		.multi .result h2 { margin: 4px 0; font-size: 21px; }
		.result h2.long { font-size: 18px; }
		/* While guessing, keep the player and search within reach of a thumb. */
		.live .player { margin-top: auto; }
	}
	.dated { padding-top: 8px; }
</style>
