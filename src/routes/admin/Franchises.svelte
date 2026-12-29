<script lang="ts">
	import { tick } from 'svelte';
	import MovieSearch from '#lib/MovieSearch.svelte';
	import type { Franchise, SongFranchises } from '#lib/server/franchises.ts';
	import type { Movie } from '#lib/server/movies.ts';
	import Poster from './Poster.svelte';

	let { trackId, manual, groups, all, answers, busy, onchange, onadd }: SongFranchises & {
		trackId: number;
		/** The movies that are right for this song. */
		answers: Movie[];
		busy: boolean;
		onchange: (method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', body: Record<string, unknown>, done?: string) => Promise<{ id?: number } | null>;
		/** Makes a movie a right answer. */
		onadd: (m: Movie) => Promise<void>;
	} = $props();

	let choosing = $state(false);
	let filter = $state('');
	let editing = $state<number | null>(null);
	let deleting = $state<number | null>(null);
	let name = $state('');
	let query = $state('');
	let filterBox = $state<HTMLInputElement>();

	let found = $state.raw<{ id: number; name: string }[]>([]);
	let searching = $state(false);
	let timer: ReturnType<typeof setTimeout>;
	let latest = 0;

	const plain = (s: string) => s.toLowerCase().replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]+/gu, '');
	const taken = $derived(all.some((f) => plain(f.name) === plain(filter)));
	/** Ready-made ones, besides those already here. */
	function search() {
		clearTimeout(timer);
		const id = ++latest;
		found = [];
		searching = filter.trim().length > 1;
		if (searching) timer = setTimeout(async () => {
			const res = await fetch(`/admin/api/franchise?q=${encodeURIComponent(filter)}`).catch(() => null);
			const out = res?.ok ? await res.json().catch(() => []) : [];
			if (id === latest) [found, searching] = [out, false];
		}, 250);
	}
	async function bring(f: { id: number; name: string }) {
		if (await onchange('POST', { trackId, collection: f }, `This song now counts as ${f.name}.`)) choosing = false;
	}
	const isAnswer = (m: Movie) => answers.some((a) => a.id === m.id);
	const text = $derived(filter.trim());
	const others = $derived(all.filter((f) => !groups.some((g) => g.id === f.id) && f.name.toLowerCase().includes(text.toLowerCase())));
	const use = (ids: number[] | null, done: string) => onchange('PUT', { trackId, ids }, done);

	async function choose() {
		choosing = !choosing;
		filter = '';
		search();
		await tick();
		filterBox?.focus();
	}
	async function pick(f: { id: number; name: string }) {
		if (await use([...groups.map((g) => g.id), f.id], `This song now counts as ${f.name}.`)) choosing = false;
	}
	async function create() {
		const made = await onchange('POST', { trackId, name: text }, `${text} made. Now add its movies.`);
		if (!made?.id) return;
		choosing = false;
		edit(made.id, text);
	}
	function edit(id: number, called: string) { [editing, name, query, deleting] = [id, called, '', null]; }
	async function done(g: Franchise) {
		if (name.trim() && name.trim() !== g.name && !(await onchange('PATCH', { id: g.id, name }))) return;
		editing = null;
	}
	async function remove(g: Franchise) {
		if (deleting !== g.id) { deleting = g.id; return; }
		deleting = null;
		if (await onchange('DELETE', { id: g.id }, `${g.name} deleted.`)) editing = null;
	}
</script>

<section aria-label="Franchise">
	<div class="head">
		<div class="about">
			<h2>Franchise</h2>
			<p class="dim">{groups.length ? 'Guessing one of these movies turns yellow, for “right franchise, wrong movie.” It still uses up a try.' : 'None, so a wrong guess is just wrong. Choose or make a franchise to have its movies turn yellow, for “right franchise, wrong movie.”'}</p>
			{#if manual}<p class="small auto">You chose this by hand. <button class="n link" disabled={busy} onclick={() => { editing = null; void use(null, 'Back to automatic.'); }}>Go back to automatic</button></p>{/if}
		</div>
		<button class="b" aria-expanded={choosing} onclick={choose}>Add a franchise</button>
	</div>

	{#if choosing}
		<div class="choosing">
			<label for="franchise-name">Find a franchise, or name a new one</label>
			<div class="line">
				<input id="franchise-name" class="f" type="text" autocomplete="off" maxlength="80" placeholder="For example, Avengers" bind:this={filterBox} bind:value={filter} oninput={search} />
				<button class="b" onclick={() => (choosing = false)}>Cancel</button>
			</div>
			<div class="list">
				{#each others as f (f.id)}<button class="n row" disabled={busy} onclick={() => pick(f)}><span>{f.name}</span><span class="small">{f.movies} movie{f.movies === 1 ? '' : 's'}</span></button>{/each}
				{#each found as f (f.id)}<button class="n row" disabled={busy} onclick={() => bring(f)}><span>{f.name}</span><span class="small">Comes with its movies</span></button>{/each}
				{#if text && !taken}<button class="n row" disabled={busy || searching} onclick={create}><strong>Make “{text}”</strong><span class="small">{searching ? 'Checking for a ready-made one' : 'You pick the movies'}</span></button>{/if}
				{#if groups.some((g) => plain(g.name) === plain(filter))}<p class="small own">This song already uses it.</p>{/if}
			</div>
		</div>
	{/if}

	{#each groups as g (g.id)}
		{const open = $derived(editing === g.id)}
		<div class="group" role="group" aria-label={g.name}>
			<div class="bar">
				{#if open}<input class="f" aria-label="Franchise name" maxlength="80" bind:value={name} />
				{:else}<h3>{g.name} <span class="small">{g.movies.length} movie{g.movies.length === 1 ? '' : 's'}</span></h3>{/if}
				<div class="buttons">
					{#if open}
						{#if !g.auto}<button class={['b', { danger: deleting === g.id }]} disabled={busy} onblur={() => (deleting = null)} onclick={() => remove(g)}>{deleting === g.id ? 'Confirm' : 'Delete'}</button>{/if}
						<button class="b go" disabled={busy} onclick={() => done(g)}>Done</button>
					{:else}
						<button class="b" aria-label="Edit {g.name}" onclick={() => edit(g.id, g.name)}>Edit</button>
						<button class="b" disabled={busy} aria-label="Don’t use {g.name} for this song" onclick={() => use(groups.filter((o) => o.id !== g.id).map((o) => o.id), `${g.name} no longer counts for this song.`)}>Don’t use here</button>
					{/if}
				</div>
			</div>
			{#if open}
				{#if g.songs > 1}<p class="small pad warn">{g.songs} songs use this franchise. Changes here apply to all of them.</p>{/if}
				<div class="adding">
					<MovieSearch bind:query label="Add a movie to {g.name}" onpick={() => {}}>
						{#snippet action(m)}
							{#if g.movies.some((o) => o.id === m.id)}<span class="small">Added</span>
							{:else}<button class="b" disabled={busy} aria-label="Add {m.title}{m.year ? ` (${m.year})` : ''}" onclick={() => onchange('PATCH', { id: g.id, add: m })}>Add</button>{/if}
						{/snippet}
					</MovieSearch>
				</div>
			{/if}
			<ul>
				{#each g.movies as m (m.id)}
					<li>
						<Poster path={m.poster_path} />
						<div class="grow"><strong>{m.title}</strong><div class="small">{m.year ?? ''}</div></div>
						{#if open}<button class="b" disabled={busy} aria-label="Take {m.title} out of {g.name}" onclick={() => onchange('PATCH', { id: g.id, remove: m.id })}>Take out</button>
						{:else if isAnswer(m)}<span class="small ok">Right answer</span>
						{:else}<button class="b" disabled={busy} aria-label="Make {m.title} a right answer" onclick={() => onadd(m)}>Also right</button>{/if}
					</li>
				{:else}<li class="dim">No movies yet. {open ? 'Search for the first one above.' : 'Press Edit to add some.'}</li>{/each}
			</ul>
		</div>
	{/each}
	{#if groups.length}<p class="small">If this song is also in one of these movies, press “Also right” so guessing it wins.</p>{/if}
</section>

<style>
	section { display: flex; flex-direction: column; gap: 16px; border-top: 1px solid var(--mid); padding-top: 24px; }
	.head { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; }
	.about { flex: 1 1 320px; }
	.about p { margin-top: 4px; max-width: 640px; }
	.link { min-height: 32px; text-decoration: underline; color: #fff; }
	.choosing { max-width: 540px; }
	.line { display: flex; gap: 8px; margin-top: 4px; }
	.line .f { flex: 1; min-width: 0; }
	.list { max-height: 292px; overflow: auto; border: 1px solid var(--line); border-top: 0; }
	.list:empty { display: none; }
	.list button { width: 100%; min-height: 48px; padding: 10px 14px; display: flex; justify-content: space-between; align-items: center; gap: 12px; }
	.list button + button { border-top: 1px solid var(--mid); }
	.own { padding: 14px; }
	.group { border: 1px solid var(--line); }
	.bar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px 12px; padding: 12px 18px; }
	.bar .f { flex: 1 1 200px; }
	h3 { margin: 0; font-size: 18px; overflow-wrap: anywhere; }
	h3 span { font-weight: 400; margin-left: 6px; }
	.buttons { display: flex; flex-wrap: wrap; gap: 8px; }
	.pad { padding: 0 18px 12px; }
	.adding { max-width: 576px; padding: 0 18px 18px; }
	ul { list-style: none; margin: 0; padding: 0 18px; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 0 32px; }
	li { display: flex; gap: 12px; align-items: center; min-height: 70px; padding: 10px 0; border-top: 1px solid var(--mid); }
	.grow { flex: 1; min-width: 0; overflow-wrap: anywhere; }
</style>
