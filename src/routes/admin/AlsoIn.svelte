<script lang="ts">
	import { tick } from 'svelte';
	import MovieSearch from '#lib/MovieSearch.svelte';
	import type { Suggestion } from '#lib/server/appearances.ts';
	import type { Movie } from '#lib/server/movies.ts';
	import Poster from './Poster.svelte';

	let { trackId, movies, main, clips, busy, onadd, onremove, onmain, onreject }: {
		trackId: number; movies: Movie[]; main: Movie | null;
		/** How many clips the song has. */
		clips: number;
		busy: boolean;
		onadd: (m: Movie) => Promise<void>;
		onremove: (m: Movie) => Promise<void>;
		onmain: (m: Movie) => Promise<void>;
		/** False when it couldn't be saved. */
		onreject: (m: Movie) => Promise<boolean>;
	} = $props();

	let search = $state<MovieSearch>();
	let adding = $state(false);
	let query = $state('');
	let suggestions = $state<'' | 'loading' | 'done' | 'failed'>('');
	let found = $state.raw<Suggestion[]>([]);
	let partial = $state(false);
	let removing = $state<number | null>(null);
	let promoting = $state.raw<Movie | null>(null);
	let latest = 0;

	const fresh = $derived(found.filter((m) => m.id !== main?.id && !movies.some((o) => o.id === m.id)));

	async function suggest() {
		const id = ++latest;
		[suggestions, adding, found] = ['loading', false, []];
		const res = await fetch(`/admin/api/also?track=${trackId}`).catch(() => null);
		const out = res?.ok ? await res.json().catch(() => null) : null;
		if (id !== latest) return; // closed, or asked again
		if (out) ({ movies: found, partial } = out);
		suggestions = out ? 'done' : 'failed';
	}
	function close() { latest++; suggestions = ''; }
	async function add() {
		adding = !adding;
		query = '';
		await tick();
		search?.focus();
	}
	async function reject(m: Movie) {
		if (await onreject(m)) found = found.filter((f) => f.id !== m.id);
	}
	async function remove(m: Movie) {
		if (removing !== m.id) { removing = m.id; return; }
		removing = null;
		await onremove(m);
	}
	async function promote(m: Movie) {
		await onmain(m);
		promoting = null;
	}
</script>

<section aria-label="Other movies">
	<div class="head">
		<div class="about">
			<h2>Other movies{movies.length ? ` (${movies.length})` : ''}</h2>
			<p class="dim">{movies.length ? 'Guessing any of these is also right, for every clip from this song.' : 'None yet. If this song is in more than one movie, add the others here. Guessing any of them will be right, for every clip from this song.'}</p>
		</div>
		<div class="buttons">
			<button class="b" aria-expanded={adding} onclick={add}>Add a movie</button>
			<button class="b" disabled={suggestions === 'loading'} onclick={suggest}>Suggest movies</button>
		</div>
	</div>

	{#if adding}
		<div class="adding">
			<MovieSearch bind:this={search} bind:query label="Add a movie this song is in" onpick={() => {}}>
				{#snippet beside()}<button class="b" onclick={() => (adding = false)}>Done</button>{/snippet}
				{#snippet action(m)}
					{#if m.id === main?.id}<span class="small">Main movie</span>
					{:else if movies.some((o) => o.id === m.id)}<span class="small">Added</span>
					{:else}<button class="b" disabled={busy} aria-label="Add {m.title}{m.year ? ` (${m.year})` : ''}" onclick={() => onadd(m)}>Add</button>{/if}
				{/snippet}
			</MovieSearch>
		</div>
	{/if}

	{#if suggestions}
		<div class="suggestions" role="status">
			<div class="bar"><h3>Suggestions</h3><button class="n close" onclick={close}>Close</button></div>
			{#if suggestions === 'loading'}
				<div class="loading"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke-width="3" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="#444" /><path d="M12 3a9 9 0 0 1 9 9" stroke="#8fd97b" /></svg><span>Looking for movies with this song</span></div>
			{:else if suggestions === 'failed'}
				<div class="text"><strong class="bad">Suggestions aren’t available right now</strong><p class="dim">The lookup didn’t answer. You can still add movies yourself.</p><button class="b again" onclick={suggest}>Try again</button></div>
			{:else if fresh.length}
				<p class="text dim">Check these before you add them. No list has every movie, so add any others you know of.{partial ? ' Part of the lookup didn’t answer, so trying again later may find more.' : ''}</p>
				{#each fresh as m (m.id)}
					<div class="row-item">
						<Poster path={m.poster_path} />
						<div class="grow"><strong>{m.title}</strong> <span class="dim">{m.year ?? ''}</span>{#each m.why as why (why.text)}<div class="small">{#if why.url}<a href={why.url} target="_blank" rel="noreferrer">{why.text}</a>{:else}{why.text}{/if}{#if why.quote}<div>“{why.quote}”</div>{/if}</div>{/each}</div>
						<div class="buttons">
							<button class="b" disabled={busy} aria-label="{m.title} isn’t right" onclick={() => reject(m)}>Not this one</button>
							<button class="b go" disabled={busy} aria-label="Add {m.title}" onclick={() => onadd(m)}>Add</button>
						</div>
					</div>
				{/each}
			{:else}
				<div class="text"><strong>{found.length ? 'No more suggestions' : 'No new movies found'}</strong><p class="dim">{partial ? 'Part of the lookup didn’t answer, so trying again later may find more. ' : ''}If you know another movie with this song, add it yourself.</p></div>
			{/if}
		</div>
	{/if}

	{#if promoting}
		{const m = $derived(promoting)}
		<div class="confirm" role="group" aria-label="Make {m.title} the main movie">
			<strong>Make {m.title} the main movie?</strong>
			<p>It will lead the final screen when nobody gets it{clips > 1 ? `, for all ${clips} clips from this song` : ''}.{main ? ` ${main.title} stays a right answer.` : ''}</p>
			<div class="buttons"><button class="b go" disabled={busy} onclick={() => promote(m)}>Make main</button><button class="b" onclick={() => (promoting = null)}>Cancel</button></div>
		</div>
	{/if}

	{#if movies.length}
		<ul>
			{#each movies as m (m.id)}
				<li>
					<Poster path={m.poster_path} />
					<div class="grow"><strong>{m.title}</strong><div class="small">{m.year ?? ''}</div></div>
					<div class="buttons">
						<button class="b" disabled={busy} aria-label="Make {m.title} the main movie" onclick={() => { promoting = m; removing = null; }}>Make main</button>
						<button class={['b remove', { danger: removing === m.id }]} disabled={busy} aria-label="{removing === m.id ? 'Confirm removing' : 'Remove'} {m.title}" onblur={() => { if (removing === m.id) removing = null; }} onclick={() => remove(m)}>{removing === m.id ? 'Confirm' : 'Remove'}</button>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	section { display: flex; flex-direction: column; gap: 16px; border-top: 1px solid var(--mid); padding-top: 24px; }
	.head { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; }
	.about { flex: 1 1 320px; }
	.about p { margin-top: 4px; max-width: 640px; }
	.buttons { display: flex; flex-wrap: wrap; gap: 8px; }
	.adding { max-width: 540px; }
	h3 { margin: 0; font-size: 16px; }
	.suggestions { border: 1px solid var(--line); }
	.bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 10px 10px 18px; }
	.close { min-height: 44px; padding: 0 8px; text-decoration: underline; }
	.text { padding: 0 18px 18px; }
	p.text { padding-bottom: 12px; }
	.again { margin-top: 12px; }
	.loading { display: flex; gap: 12px; align-items: center; padding: 6px 18px 22px; }
	.loading svg { flex: none; animation: spin 1s linear infinite; }
	@keyframes spin { to { transform: rotate(1turn); } }
	@media (prefers-reduced-motion: reduce) { .loading svg { animation: none; } }
	.row-item, li { display: flex; flex-wrap: wrap; gap: 10px 12px; align-items: center; }
	.row-item { padding: 10px 18px; border-top: 1px solid var(--mid); }
	.row-item .grow { flex-basis: 200px; }
	.confirm { padding: 16px 18px; border: 1px solid #4caf50; background: #1c2a1a; }
	.confirm p { margin: 4px 0 14px; max-width: 640px; }
	ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 440px), 1fr)); gap: 0 32px; border-top: 1px solid var(--mid); }
	li { padding: 10px 0; border-bottom: 1px solid var(--mid); }
	.grow { flex: 1 1 150px; min-width: 0; overflow-wrap: anywhere; }
	.remove { min-width: 86px; }
</style>
