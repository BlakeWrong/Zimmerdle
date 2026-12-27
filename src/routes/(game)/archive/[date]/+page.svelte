<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { daysBetween, formatDate } from '#lib/dates.ts';
	import { nextUnplayed } from '#lib/game.ts';
	import Game from '../../Game.svelte';
	import { getProgress } from '../../progress.svelte.ts';
	import ShareButton from '../../ShareButton.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const progress = getProgress();
	const wide = new MediaQuery('min-width: 560px', true);
	const days = $derived(daysBetween(data.first, data.today).filter((d) => !data.missing.includes(d)));
	const at = $derived(days.indexOf(data.date));
	const next = $derived(nextUnplayed(days.slice(0, -1), data.today, progress.history, data.date));
	const link = (day: string) => (day === data.today ? '/' : `/archive/${day}`);
	const name = $derived(formatDate(data.date, wide.current ? { weekday: 'long', month: 'long', day: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' }));
</script>

<svelte:head>
	<title>{formatDate(data.date, { month: 'long', day: 'numeric', year: 'numeric' })} | Zimmerdle</title>
	<meta name="description" content="Play the Zimmerdle from {formatDate(data.date, { month: 'long', day: 'numeric', year: 'numeric' })}. Hear a clip from a score or soundtrack and guess which movie it’s from." />
</svelte:head>

{#snippet arrow(day: string | undefined, label: string, path: string)}
	{#snippet icon()}<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" aria-hidden="true"><path d={path} /></svg>{/snippet}
	{#if day}<a class="i" href={link(day)} aria-label={label} title={label}>{@render icon()}</a>{:else}<button class="i" disabled aria-label={label}>{@render icon()}</button>{/if}
{/snippet}

{#if progress.ready}
	{#key `${data.date} ${progress.erased}`}
		<Game date={data.date} clip={data.clip}>
			{#snippet top()}
				<nav aria-label="Day">
					<div><a class="back" href="/archive?month={data.date.slice(0, 7)}">Archive</a></div>
					<h2>{name}</h2>
					<div class="arrows">{@render arrow(days[at - 1], 'Day before', 'M15 4l-8 8 8 8')}{@render arrow(days[at + 1], 'Day after', 'M9 4l8 8-8 8')}</div>
				</nav>
			{/snippet}
			{#snippet bar(guesses)}
				<div><div class="dim">{!next ? 'All caught up' : next === data.today ? 'Still to play' : 'Next unplayed'}</div>
					<div class="next">{!next ? 'Every day played' : next === data.today ? 'Today’s song' : formatDate(next, { weekday: 'short', month: 'short', day: 'numeric' })}</div></div>
				<div class="buttons"><ShareButton date={data.date} {guesses} /><a class="b go" href={next ? link(next) : '/archive'}>{next ? 'Play it' : 'Archive'}</a></div>
			{/snippet}
		</Game>
	{/key}
{:else}<main></main>{/if}

<style>
	main { flex: 1; }
	nav { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; margin: 0 -12px -10px; }
	h2 { font-size: 18px; line-height: 1.25; text-align: center; }
	.back, .back:hover { display: inline-flex; align-items: center; min-height: 48px; padding: 0 12px; color: #fff; text-decoration: underline; }
	.back:hover { background: #2a2a2a; }
	.arrows { display: flex; justify-content: flex-end; }
	.next { font-size: 19px; font-weight: 700; line-height: 1.2; }
</style>
