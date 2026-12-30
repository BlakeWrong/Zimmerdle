<script lang="ts">
	import './admin.css';
	import { onMount } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import VolumeSlider from '#lib/VolumeSlider.svelte';
	import { followVolume } from '#lib/volume.svelte.ts';
	import { foundBy, matches, weekdayDate, type AdminClip, type ScheduleView } from './clips.ts';
	import { player } from './player.svelte.ts';
	import type { Movie } from '#lib/server/movies.ts';
	import Requests from './Requests.svelte';
	import Results from './Results.svelte';
	import Schedule from './Schedule.svelte';
	import SongPage from './SongPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// Which screen is open lives in the address, so Back and refresh work.
	const params = $derived(page.url.searchParams);
	const songId = $derived(Number(params.get('song')) || null);
	const song = $derived(data.tracks.find((t) => t.id === songId));
	const songDay = $derived.by(() => { const day = params.get('day'); return day && /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= data.today ? day : null; });
	const screen = $derived(songId ? 'song' : params.get('view') === 'requests' ? 'requests' : params.get('view') === 'results' ? 'results' : 'schedule');
	// svelte-ignore state_referenced_locally
	let schedule = $state<ScheduleView>({ day: data.today, week: 0, table: false, query: '' });

	let find = $state('');
	let findBox: HTMLDivElement;
	const found = $derived.by(() => {
		if (!find.trim()) return [];
		const text = (t: (typeof data.tracks)[number]) => `${t.title} ${t.artist ?? ''} ${t.album ?? ''} ${t.movie?.title ?? ''}`;
		return data.tracks.filter((t) => matches(text(t), t.also, find)).slice(0, 6).map((t) => ({ t, via: foundBy(text(t), t.also, find) }));
	});
	let seed = $state.raw({ text: '' });
	const ready = $derived(data.requests.filter((r) => r.track_id !== null).length);

	let busy = $state(false);
	let toast = $state.raw({ text: '', bad: false });
	let toastTimer: ReturnType<typeof setTimeout>;
	let dragging = $state(0);

	function say(text: string, bad = false, stay = false) {
		clearTimeout(toastTimer);
		toast = { text, bad };
		if (!stay) toastTimer = setTimeout(() => (toast = { text: '', bad: false }), bad ? 10_000 : 4000);
	}
	function open(query = '') {
		player.stop();
		find = '';
		return goto(`/admin${query}`);
	}
	const openSong = (id: number, day?: string) => open(`?song=${id}${day ? `&day=${day}` : ''}`);
	const openClip = (c: AdminClip) => open(`?song=${c.track_id}&clip=${c.id}`);

	// Pick up songs the importer has added since the page was opened.
	onMount(() => {
		const timer = setInterval(() => { if (!document.hidden && !busy) void invalidateAll(); }, 15_000);
		return () => { clearInterval(timer); clearTimeout(toastTimer); player.stop(); };
	});

	/** The answer, or null after showing what went wrong. */
	async function send(method: string, url: string, body: unknown = {}) {
		busy = true;
		const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
		const out = await res?.json().catch(() => null);
		await invalidateAll();
		busy = false;
		if (res?.ok) return out;
		say(out?.message ?? 'Something went wrong. Try again.', true);
		return null;
	}
	async function pick(date: string, clipId: number | null, done: string) {
		if (await send('PUT', '/admin/api/schedule', { date, clipId })) say(done);
	}
	async function saved(clipId: number, day: string | null) {
		if (!day) { await invalidateAll(); say('Clip saved.'); return; }
		if (!(await send('PUT', '/admin/api/schedule', { date: day, clipId }))) return;
		[schedule.day, schedule.query] = [day, ''];
		await open();
		say(`Clip saved. It plays ${weekdayDate(day)}.`);
	}
	/** Makes one more movie a right answer for a song. */
	async function link(trackId: number, movie: Movie, done: string) {
		if (await send('POST', '/admin/api/also', { trackId, movie })) say(done);
	}
	async function added(count: number, downloading: boolean | null) {
		schedule.query = '';
		await invalidateAll();
		const what = `Requested ${count} song${count === 1 ? '' : 's'}`;
		if (!count) say('Those songs were already requested.');
		else if (downloading === false) say(`${what}, but the download couldn’t be started.`, true);
		else say(`${what}.${screen === 'requests' ? '' : ' Follow along in Requests.'}`);
	}
	async function scan() {
		say('Scanning…', false, true);
		const r = await send('POST', '/admin/api/scan');
		if (r) say(`Found ${r.found} songs, ${r.updated} new or changed${r.failed.length ? `, ${r.failed.length} unreadable: ${r.failed.join(', ')}` : ''}.`, r.failed.length > 0);
	}
	async function upload(list: FileList | null, { requestId, trackId }: { requestId?: number; trackId?: number } = {}) {
		const files = [...(list ?? [])]; // the input is cleared right after this
		if (!files.length || busy) return;
		busy = true;
		const failed: string[] = [];
		for (const [i, file] of files.entries()) {
			say(`Uploading ${files.length > 1 ? `${i + 1} of ${files.length}: ` : ''}${file.name}`, false, true);
			const query = new URLSearchParams({ name: file.name, ...(requestId ? { wanted: String(requestId) } : {}), ...(trackId ? { track: String(trackId) } : {}) });
			const res = await fetch(`/admin/api/upload?${query}`, { method: 'PUT', body: file, headers: { 'content-type': 'application/octet-stream' } }).catch(() => null);
			if (!res?.ok) failed.push(`${file.name} (${(await res?.json().catch(() => null))?.message ?? 'upload failed'})`);
		}
		await invalidateAll();
		busy = false;
		const ok = files.length - failed.length;
		say([ok && `Added ${ok} file${ok === 1 ? '' : 's'}.`, failed.length && `Not added: ${failed.join(', ')}`].filter(Boolean).join(' '), failed.length > 0);
	}
	const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
</script>

<svelte:head><title>Zimmerdle admin</title></svelte:head>
<svelte:window
	onpointerdown={(e) => { if (find && !findBox.contains(e.target as Node)) find = ''; }}
	ondragover={(e) => { if (hasFiles(e)) { e.preventDefault(); dragging = e.dataTransfer!.items.length || 1; } }}
	ondragleave={(e) => { if (!e.relatedTarget) dragging = 0; }}
	ondrop={(e) => { if (!hasFiles(e)) return; e.preventDefault(); dragging = 0; void upload(e.dataTransfer!.files); }} />

<div class="admin">
	<header>
		<div class="inner">
			<div class="name">Zimmerdle admin</div>
			<nav aria-label="Main">
				<a href="/admin" aria-current={screen === 'schedule' ? 'page' : undefined} onclick={() => player.stop()}>Schedule</a>
				<a href="/admin?view=requests" aria-current={screen === 'requests' ? 'page' : undefined} onclick={() => player.stop()}>Requests{#if ready}<span class="ok">{ready} ready</span>{/if}</a>
				<a href="/admin?view=results" aria-current={screen === 'results' ? 'page' : undefined} onclick={() => player.stop()}>Results</a>
			</nav>
			<div class="find" bind:this={findBox}>
				<input class="f" type="search" aria-label="Find a song and its clips" placeholder="Find a song and its clips" autocomplete="off" bind:value={find}
					onkeydown={(e) => { if (e.key === 'Escape') find = ''; else if (e.key === 'Enter' && found[0]) void openSong(found[0].t.id); }} />
				{#if find.trim()}
					<div class="results">
						{#each found as { t, via } (t.id)}
							<button class="n row" onclick={() => openSong(t.id)}><span>{t.title}<span class="small film">{t.movie?.title ?? t.album ?? 'No album'}</span>{#if via}<span class="small film ok">Matches {via}, also right</span>{/if}</span><span class="small count">{t.clips ? `${t.clips} clip${t.clips === 1 ? '' : 's'}` : 'No clips'}</span></button>
						{/each}
						<button class="n row" onclick={() => { seed = { text: find.trim() }; void open('?view=requests'); }}>Request “{find.trim()}”</button>
					</div>
				{/if}
			</div>
			<div class="end"><VolumeSlider /><a href={data.gameUrl}>Open game</a></div>
		</div>
	</header>

	<main>
		{#if screen === 'requests'}
			<Requests {data} {seed} {busy} onadded={added} onlink={link} onupload={(files, requestId) => upload(files, { requestId })} onscan={scan} onimported={async (text, bad) => { await invalidateAll(); say(text, bad); }} onclip={(id) => openSong(id)}
				onremove={async (id, title) => { if (await send('DELETE', '/admin/api/wanted', { id })) say(`Removed the request for ${title}.`); }} />
		{:else if screen === 'results'}
			{#if data.results}<Results results={data.results} today={data.today} onsong={(id) => openSong(id)} />{/if}
		{:else if song}
			{#key song.id}
				<SongPage {data} track={song} start={Number(params.get('clip')) || null} day={songDay} {busy} onback={() => open()} onsaved={saved}
					ontoggle={(c: AdminClip) => send('PATCH', `/admin/api/clips/${c.id}`, { enabled: !c.enabled })}
					ondelete={async (c: AdminClip) => { player.stop(); if (await send('DELETE', `/admin/api/clips/${c.id}`)) say('Clip deleted.'); }}
					onunrequest={async (ids) => {
						const { title } = song;
						for (const id of ids) if (!(await send('DELETE', '/admin/api/wanted', { id }))) return;
						await open('?view=requests');
						say(`Removed the request for ${title}.`);
					}}
					onfranchise={async (method, body, done) => { const out = await send(method, '/admin/api/franchise', body); if (out && done) say(done); return out; }}
					onattach={(files) => upload(files, { trackId: song.id })} onchanged={async (text) => { await invalidateAll(); say(text); }}
					onadd={(movie) => link(song.id, movie, `${movie.title} added.`)}
					onmain={async (movie, previous) => { const ok = !!(await send('PUT', '/admin/api/also', { trackId: song.id, movie, previous })); if (ok) say(`${movie.title} is now the main movie.`); return ok; }}
					onreject={async (movie) => !!(await send('PATCH', '/admin/api/also', { trackId: song.id, movieId: movie.id }))}
					onremove={async (movie) => { if (await send('DELETE', '/admin/api/also', { trackId: song.id, movieId: movie.id })) say(`${movie.title} removed. Guessing it is now wrong for this song.`); }} />
			{/key}
		{:else if screen === 'song'}
			<p>That song isn’t in your library anymore. <a href="/admin">Back to schedule</a></p>
		{:else}
			<Schedule {data} bind:view={schedule} {busy} onpick={pick} onclip={openSong} onopen={openClip} onadded={added} onlink={link} />
		{/if}
	</main>

	{#if dragging}
		<div class="drop"><div>
			<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="#8fd97b" stroke-width="1.5" aria-hidden="true"><path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M4 15v5h16v-5" /></svg>
			<strong>Drop {dragging > 1 ? `${dragging} ` : ''}audio files to upload</strong>
			<span>They go into your library, ready to clip.</span>
		</div></div>
	{/if}
	<div class="toast" role="status">{#if toast.text}<div class={{ failed: toast.bad }}>{toast.text}</div>{/if}</div>
	<audio bind:this={player.el} {@attach followVolume} onended={() => player.stop()}></audio>
</div>

<style>
	header { border-bottom: 1px solid var(--mid); }
	.inner { max-width: 1480px; margin: 0 auto; padding: 14px 24px; display: flex; flex-wrap: wrap; gap: 12px 28px; align-items: center; }
	.name { font-size: 22px; font-weight: 700; }
	nav { display: flex; gap: 4px; }
	nav a { display: flex; align-items: center; height: 44px; padding: 3px 12px 0; border-bottom: 3px solid transparent; text-decoration: none; }
	nav a[aria-current] { border-color: #4caf50; }
	nav span { margin-left: 8px; }
	.find { position: relative; flex: 1 1 260px; max-width: 460px; }
	.results { position: absolute; z-index: 5; top: 43px; inset-inline: 0; max-height: 380px; overflow: auto; background: var(--bg); border: 1px solid var(--line); }
	.results button { width: 100%; min-height: 48px; padding: 10px 14px; display: flex; justify-content: space-between; align-items: center; gap: 12px; }
	.results button + button { border-top: 1px solid var(--mid); }
	.film { display: block; }
	.count { white-space: nowrap; }
	.end { margin-left: auto; display: flex; gap: 16px; align-items: center; }
	main { max-width: 1480px; margin: 0 auto; padding: 24px; }
	.drop { position: fixed; inset: 0; z-index: 20; padding: 24px; background: rgb(18 18 18 / 0.82); pointer-events: none; }
	.drop > div { height: 100%; padding: 24px; border: 3px dashed #4caf50; background: rgb(28 42 26 / 0.9); display: flex; flex-direction: column; gap: 10px; align-items: center; justify-content: center; text-align: center; }
	.drop strong { font-size: 28px; line-height: 1.2; }
	.toast { position: fixed; inset: auto 24px 24px; z-index: 9; pointer-events: none; }
	.toast div { width: fit-content; max-width: 100%; padding: 14px 18px; background: #1c2a1a; border: 1px solid #4caf50; overflow-wrap: anywhere; }
	.toast .failed { background: #2e1717; border-color: var(--bad); }
	@media (max-width: 759.98px) { .inner { padding: 14px 16px; } main { padding: 16px; } }
</style>
