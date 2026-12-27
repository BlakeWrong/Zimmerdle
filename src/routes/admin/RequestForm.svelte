<script lang="ts">
	import { tick, untrack } from 'svelte';
	import MovieSearch from '#lib/MovieSearch.svelte';
	import type { Movie } from '#lib/server/movies.ts';
	import type { FilmSong } from '#lib/server/appearances.ts';
	import type { AlbumResult, SongResult } from '#lib/server/wanted.ts';
	import { isGeneric, namesMovie } from '#lib/titles.ts';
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
	let drops = $state.raw<FilmSong[]>([]);
	let dropState = $state<'loading' | 'done' | 'failed'>('done');
	let chosen = $state.raw<SongResult[]>([]);
	let filter = $state('');
	/** Looks beyond the album, for songs the movie uses that aren't on it. */
	let anySong = $state('');
	let searched = $state(false);
	let typing: ReturnType<typeof setTimeout>;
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
	/** Ticked songs that aren't in the list being shown, then the movie's needle drops, then the album or search. */
	/** Whether a song in the library is this one, by the name shown or the file's own. */
	const owns = (t: Track, s: { title: string; artist: string | null }) => sameSong(t, s) || sameSong(t.file, s);
	const extra = $derived(searched ? [] : drops.filter((d) => !songs.some((s) => sameSong(s, d))));
	const rows = $derived(
		[...chosen.filter((c) => !songs.includes(c) && !(extra as SongResult[]).includes(c)), ...extra, ...songs].map((song) => {
			const row = { song, drop: (extra as SongResult[]).includes(song) ? (song as FilmSong) : null, listed: songs.includes(song), note: '', owned: null as Track | null };
			const close = (t: Track) => song.duration !== null && same(t.title, song.title) && Math.abs(t.duration - song.duration) <= 4;
			let have = data.tracks.filter((t) => !t.missing && (owns(t, song) || close(t)));
			if (have.some((t) => moviesOf(t).some((m) => m.id === movie?.id))) return { ...row, note: 'In library' };
			// Another movie's "Main Title" is a different piece of music.
			if (isGeneric(song.title)) have = have.filter((t) => movie && namesMovie(`${t.title} / ${t.file.title} / ${t.album ?? ''}`, movie.title));
			// The same song from another movie: add this movie to it, and don't download it twice.
			const owned = have.find((t) => owns(t, song));
			if (owned) { const from = moviesOf(owned)[0]; return { ...row, owned, note: `In library${from ? ` from ${from.title}` : ''}` }; }
			if (have.length) return { ...row, note: 'In library' };
			return { ...row, note: data.requests.some((r) => r.movie_id === movie?.id && same(r.title, song.title)) ? 'Requested' : '' };
		})
	);
	const shown = $derived(rows.filter((r) => r.song.title.toLowerCase().includes(filter.trim().toLowerCase())));
	const free = $derived(shown.filter((r) => r.listed && !r.note).map((r) => r.song));
	const allChosen = $derived(free.length > 0 && free.every((s) => chosen.includes(s)));

	$effect(() => {
		const { text } = seed;
		untrack(() => { reset(text); void tick().then(() => search?.search()); });
	});

	function reset(text = '') {
		latest++;
		clearTimeout(typing);
		[movie, query, albums, songs, chosen, albumId, filter, message, loading, anySong, searched, drops, dropState] = [null, text, [], [], [], null, '', '', false, '', false, [], 'done'];
	}
	/** Null when it failed, or when something newer was asked for meanwhile. */
	async function get<T>(params: Record<string, string>): Promise<T[] | null> {
		const id = ++latest;
		[loading, message] = [true, ''];
		const res = await fetch(`/admin/api/albums?${new URLSearchParams(params)}`).catch(() => null);
		const out = res?.ok ? await res.json().catch(() => null) : null;
		if (id !== latest) return null;
		loading = false;
		if (!out) message = 'That search is unavailable right now. Try again in a minute.';
		return out;
	}
	async function pickMovie(m: Movie) {
		reset();
		movie = m;
		void findDrops(m);
		const found = await get<AlbumResult>({ movie: m.title });
		if (!found) return;
		albums = found;
		if (found.length) await pickAlbum(found[0].id);
		else message = 'No albums found for that movie. You can still search for a song.';
	}
	async function pickAlbum(id: number) {
		clearTimeout(typing);
		[albumId, anySong, searched] = [id, '', false];
		await list({ id: String(id) });
	}
	/** Fill the list. Songs already ticked stay ticked. */
	async function list(params: Record<string, string>) {
		[songs, filter] = [[], ''];
		const found = await get<SongResult>(params);
		if (!found) return;
		if (!found.length && params.song) message = `No songs found for “${params.song}”.`;
		const key = (s: SongResult) => s.url ?? `${s.title}|${s.artist}|${s.album}`;
		chosen = chosen.map((c) => found.find((f) => key(f) === key(c)) ?? c);
		songs = found;
	}
	/** Songs the movie uses that may not be on any of its albums. */
	async function findDrops(m: Movie) {
		dropState = 'loading';
		const res = await fetch(`/admin/api/albums?${new URLSearchParams({ uses: m.title, year: String(m.year ?? '') })}`).catch(() => null);
		const out = res?.ok ? await res.json().catch(() => null) : null;
		if (movie !== m) return;
		[drops, dropState] = out ? [out, 'done'] : [[], 'failed'];
	}
	function searchSongs(delay = 350) {
		clearTimeout(typing);
		const words = anySong.trim();
		if (words.length < 2) {
			if (!words && searched && albums.length) void pickAlbum(albumId ?? albums[0].id);
			return;
		}
		typing = setTimeout(() => { searched = true; void list({ song: words }); }, delay);
	}
	function searchInstead() { anySong = filter; searchSongs(0); }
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
			body: JSON.stringify({ movie, songs: chosen })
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
				<label>{albums.length ? 'Song not on the album?' : 'Song'}
					<input class="f" type="search" placeholder="Search for any song or artist" bind:value={anySong} oninput={() => searchSongs()} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); searchSongs(0); } }} />
				</label>
			{:else}
				<MovieSearch bind:this={search} bind:query label="Movie" onpick={pickMovie} />
			{/if}
		</div>
		{#if movie && (rows.length || loading || searched)}
			<div class="songs">
				<div class="label">{searched ? 'Songs found' : 'Songs'}</div>
				<div class="tools">
					<input class="f" type="search" placeholder="Filter songs" aria-label="Filter songs" bind:value={filter} />
					{#if !searched}<button type="button" class="b" disabled={!free.length} onclick={() => (chosen = allChosen ? chosen.filter((s) => !free.includes(s)) : [...new Set([...chosen, ...free])])}>{allChosen ? 'Clear album' : 'Select album'}</button>{/if}
				</div>
				<div class="list">
					{#each shown as { song, drop, listed, note, owned }, i (song)}
						{#if !searched && (drop || listed) && (i === 0 || !!shown[i - 1].drop !== !!drop || shown[i - 1].listed !== listed)}<div class="heading small">{drop ? 'Used in the movie' : 'On the album'}</div>{/if}
						<label class={note ? 'off' : 'row'}>
							<input type="checkbox" checked={chosen.includes(song)} disabled={!!note} onchange={(e) => (chosen = e.currentTarget.checked ? [...chosen, song] : chosen.filter((c) => c !== song))} />
							<span class="grow">{song.title}{#if drop}<span class="small from">{song.artist}</span>{:else if searched || !listed}<span class="small from">{[song.artist, song.album].filter(Boolean).join(' · ')}</span>{/if}</span>
							<span class="note">{note}</span>
							{#if owned && movie}{const m = $derived(movie)}<button type="button" class="b link" disabled={busy} onclick={() => onlink(owned.id, m, `${m.title} is now right for ${owned.title}.`)}>Add {m.title} to it</button>{/if}
							<span class="small time">{song.duration === null ? '' : clock(song.duration)}</span>
							{#if drop}<span class="small quote">“{drop.context}” <a href={drop.source} target="_blank" rel="noreferrer">Read the article</a></span>{/if}
						</label>
					{:else}
						<div class="none">
							<p class="dim">{loading ? 'Loading songs…' : filter.trim() ? `No songs ${searched ? 'here' : 'on this album'} match “${filter.trim()}”.` : searched ? 'No songs to show.' : 'This album has no songs listed.'}</p>
							{#if !loading && filter.trim()}<button type="button" class="b" onclick={searchInstead}>Search all music for it</button>{/if}
						</div>
					{/each}
				</div>
				{#if !searched && dropState === 'loading'}<p class="small checking" role="status">Looking for other songs used in the movie…</p>
				{:else if !searched && dropState === 'failed'}<p class="small checking">Other songs used in the movie couldn’t be looked up right now. <button type="button" class="n again" onclick={() => movie && findDrops(movie)}>Try again</button></p>{/if}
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
	.none { padding: 14px; display: flex; flex-direction: column; gap: 12px; align-items: flex-start; }
	.from { display: block; }
	.quote { flex-basis: 100%; padding-left: 32px; }
	.heading { padding: 8px 14px; background: #1b1b1b; border-bottom: 1px solid var(--mid); }
	.checking { margin-top: 8px; }
	.again { text-decoration: underline; }
	.list .grow { flex-basis: 150px; }
	.note { font-size: 14px; }
	.link { min-height: 36px; padding: 0 10px; font-size: 14px; white-space: normal; }
	.time { min-width: 36px; text-align: right; }
</style>
