<script lang="ts">
	import { tick, untrack } from 'svelte';
	import MovieSearch from '#lib/MovieSearch.svelte';
	import type { Movie } from '#lib/server/movies.ts';
	import type { AlbumResult, SongResult } from '#lib/server/wanted.ts';
	import { clock, sameSong } from './clips.ts';
	import Poster from './Poster.svelte';
	import type { PageData } from './$types';

	let { data, seed, busy, onadded, onlink }: {
		data: PageData;
		/** Movie search to start from. A new object starts the form over. */
		seed: { text: string };
		busy: boolean;
		onadded: (count: number, downloading: boolean | null) => void;
		onlink: (trackId: number, movie: Movie, done: string) => Promise<void>;
	} = $props();

	let search = $state<MovieSearch>();
	let query = $state('');
	let movie = $state.raw<Movie | null>(null);
	let albums = $state.raw<AlbumResult[]>([]);
	let albumId = $state<number | null>(null);
	let songs = $state.raw<SongResult[]>([]);
	let chosen = $state<number[]>([]);
	let filter = $state('');
	let loading = $state(false);
	let sending = $state(false);
	let message = $state('');
	let latest = 0;

	const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
	type Track = PageData['tracks'][number];
	/** Every movie a song in the library is known to be in, its main one first. */
	const moviesOf = (t: Track) => [
		...(t.movie ? [t.movie] : []), ...data.clips.filter((c) => c.track_id === t.id).map((c) => ({ id: c.movie_id, title: c.movie })), ...t.also
	];
	const rows = $derived(
		songs.map((song, i) => {
			const row = { song, i, note: '', owned: null as Track | null };
			const close = (t: Track) => same(t.title, song.title) && Math.abs(t.duration - song.duration) <= 4;
			const have = data.tracks.filter((t) => !t.missing && (sameSong(t, song) || close(t)));
			if (have.some((t) => moviesOf(t).some((m) => m.id === movie?.id))) return { ...row, note: 'In library' };
			// The same song from another movie: add this movie to it, and don't download it twice.
			const owned = have.find((t) => sameSong(t, song));
			if (owned) { const from = moviesOf(owned)[0]; return { ...row, owned, note: `In library${from ? ` from ${from.title}` : ''}` }; }
			if (have.length) return { ...row, note: 'In library' };
			return { ...row, note: data.requests.some((r) => r.movie_id === movie?.id && same(r.title, song.title)) ? 'Requested' : '' };
		})
	);
	const shown = $derived(rows.filter((r) => r.song.title.toLowerCase().includes(filter.trim().toLowerCase())));
	const free = $derived(shown.filter((r) => !r.note).map((r) => r.i));
	const allChosen = $derived(free.length > 0 && free.every((i) => chosen.includes(i)));

	$effect(() => {
		const { text } = seed;
		untrack(() => { reset(text); void tick().then(() => search?.search()); });
	});

	function reset(text = '') {
		latest++;
		[movie, query, albums, songs, chosen, albumId, filter, message, loading] = [null, text, [], [], [], null, '', '', false];
	}
	/** Null when it failed, or when something newer was asked for meanwhile. */
	async function get<T>(params: Record<string, string>): Promise<T[] | null> {
		const id = ++latest;
		[loading, message] = [true, ''];
		const res = await fetch(`/admin/api/albums?${new URLSearchParams(params)}`).catch(() => null);
		const out = res?.ok ? await res.json().catch(() => null) : null;
		if (id !== latest) return null;
		loading = false;
		if (!out) message = 'Album search is unavailable right now. Try again in a minute.';
		return out;
	}
	async function pickMovie(m: Movie) {
		reset();
		movie = m;
		const found = await get<AlbumResult>({ movie: m.title });
		if (!found) return;
		albums = found;
		if (found.length) await pickAlbum(found[0].id);
		else message = 'No albums found for that movie.';
	}
	async function pickAlbum(id: number) {
		[albumId, chosen, filter, songs] = [id, [], '', []];
		songs = (await get<SongResult>({ id: String(id) })) ?? [];
	}
	async function change() {
		reset();
		await tick();
		search?.focus();
	}
	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (!movie || !chosen.length || sending) return;
		[sending, message] = [true, ''];
		const res = await fetch('/admin/api/wanted', {
			method: 'POST', headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ movie, songs: chosen.map((i) => songs[i]) })
		}).catch(() => null);
		const out = res?.ok ? await res.json().catch(() => null) : null;
		sending = false;
		if (!out) { message = "Those songs couldn't be requested."; return; }
		reset();
		onadded(out.added, out.requested);
	}
</script>

<form onsubmit={submit}>
	<div class="parts">
		<div class="movie">
			{#if movie}
				<div>
					<div class="label">Movie</div>
					<div class="picked">
						<Poster path={movie.poster_path} large />
						<div class="grow"><strong>{movie.title}</strong><div class="dim">{movie.year ?? ''}</div></div>
						<button type="button" class="b" onclick={change}>Change</button>
					</div>
				</div>
				{#if albums.length}
					<label>Album
						<select class="f" value={albumId} onchange={(e) => pickAlbum(Number(e.currentTarget.value))}>
							{#each albums as a (a.id)}<option value={a.id}>{a.name} · {a.artist} · {a.tracks} song{a.tracks === 1 ? '' : 's'}</option>{/each}
						</select>
					</label>
				{/if}
			{:else}
				<MovieSearch bind:this={search} bind:query label="Movie" onpick={pickMovie} />
			{/if}
		</div>
		{#if movie && (songs.length || loading)}
			<div class="songs">
				<div class="label">Songs</div>
				<div class="tools">
					<input class="f" type="search" placeholder="Filter songs" aria-label="Filter songs" bind:value={filter} />
					<button type="button" class="b" disabled={!free.length} onclick={() => (chosen = allChosen ? chosen.filter((i) => !free.includes(i)) : [...new Set([...chosen, ...free])])}>{allChosen ? 'Clear all' : 'Select all'}</button>
				</div>
				<div class="list">
					{#each shown as { song, i, note, owned } (i)}
						<label class={note ? 'off' : 'row'}>
							<input type="checkbox" value={i} bind:group={chosen} disabled={!!note} />
							<span class="grow">{song.title}</span>
							<span class="note">{note}</span>
							{#if owned && movie}{const m = $derived(movie)}<button type="button" class="b link" disabled={busy} onclick={() => onlink(owned.id, m, `${m.title} is now right for ${owned.title}.`)}>Add {m.title} to it</button>{/if}
							<span class="small time">{clock(song.duration)}</span>
						</label>
					{:else}<p class="dim">{loading ? 'Loading songs…' : `No songs on this album match “${filter}”.`}</p>{/each}
				</div>
			</div>
		{/if}
	</div>
	{#if message}<p role="alert" class="bad">{message}</p>{/if}
	{#if movie}
		<button class="b go" disabled={!chosen.length || sending}>{sending ? 'Requesting…' : chosen.length ? `Request ${chosen.length} song${chosen.length === 1 ? '' : 's'}` : 'Request songs'}</button>
	{/if}
</form>

<style>
	form, .movie { display: flex; flex-direction: column; gap: 16px; }
	form > button { align-self: flex-start; }
	.parts { display: flex; flex-wrap: wrap; gap: 16px 28px; align-items: flex-start; }
	.movie { flex: 1 1 280px; max-width: 520px; min-width: 0; }
	.songs { flex: 2 1 280px; min-width: 0; }
	.label { margin-bottom: 4px; }
	.picked { display: flex; gap: 12px; align-items: center; }
	.grow { flex: 1; min-width: 0; overflow-wrap: anywhere; }
	.tools { display: flex; gap: 8px; }
	.tools input { flex: 1; min-width: 0; }
	.list { margin-top: 8px; max-height: 316px; overflow: auto; border: 1px solid var(--line); }
	.list label { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; min-height: 44px; padding: 8px 14px; border-bottom: 1px solid var(--mid); cursor: pointer; }
	.list .off { color: #9a9a9a; cursor: default; }
	.list input { width: 20px; height: 20px; margin: 0; flex: none; accent-color: #4caf50; }
	.list p { padding: 14px; }
	.list .grow { flex-basis: 150px; }
	.note { font-size: 14px; }
	.link { min-height: 36px; padding: 0 10px; font-size: 14px; white-space: normal; }
	.time { min-width: 36px; text-align: right; }
</style>
