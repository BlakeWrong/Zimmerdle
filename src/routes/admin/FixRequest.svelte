<script lang="ts">
	import { onMount, tick } from 'svelte';
	import type { DownloadState, Version } from '#lib/server/songrequest.ts';
	import { clock } from './clips.ts';

	let { request, state: download, busy, onfixed, onattach }: {
		request: { id: number; title: string }; state: DownloadState | undefined; busy: boolean;
		onfixed: (text: string) => Promise<void>; onattach: (files: FileList | null) => void;
	} = $props();

	let got = $state.raw<{ id: number; title: string; artist: string | null; album: string | null; duration: number } | null>(null);
	let query = $state('');
	let versions = $state.raw<Version[] | null>(null);
	let loaded = $state(false);
	let searching = $state(false);
	let working = $state(false);
	let message = $state('');
	/** What's in the player, and whether it couldn't be played. */
	let playing = $state<{ src: string; name: string } | null>(null);
	let silent = $state(false);
	let audio = $state<HTMLAudioElement>();
	let asked = 0;

	const failed = $derived(download === 'failed' || download === 'cancelled');
	const details = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');

	async function api(path: string, init?: RequestInit) {
		const res = await fetch(`/admin/api/wanted/fix${path}`, init).catch(() => null);
		const out = await res?.json().catch(() => null);
		if (!res?.ok) message = out?.message ?? 'That didn’t work. Try again.';
		return res?.ok ? out : null;
	}
	onMount(async () => {
		const out = await api(`?id=${request.id}`);
		if (!out) return;
		({ got, query } = out);
		loaded = true;
		await search();
	});
	async function search() {
		if (!query.trim()) return;
		const n = ++asked;
		[searching, message, versions] = [true, '', null];
		const found = await api(`?q=${encodeURIComponent(query)}`);
		if (n !== asked) return;
		[searching, versions] = [false, found];
	}
	async function play(src: string, name: string) {
		[playing, silent] = [{ src, name }, false];
		await tick();
		audio?.play().catch(() => {});
	}
	const preview = ({ source, video_id, source_url, title, artist, duration }: Version) =>
		play(`/admin/api/wanted/preview?${new URLSearchParams({ source, video_id, source_url: source_url ?? '', title, artist, duration })}`, title);
	async function fix(body: object, done: string) {
		[working, message] = [true, ''];
		const ok = await api('', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: request.id, ...body }) });
		working = false;
		if (ok) await onfixed(done);
	}
</script>

<section aria-label="Fix {request.title}">
	{#if got}
		<div class="line">
			<div class="grow">
				<div class="small">What downloaded</div>
				<strong>{got.title}</strong>
				<div class="small">{details(got.artist, got.album, clock(got.duration))}</div>
			</div>
			<button class="b" onclick={() => play(`/admin/api/audio/${got!.id}`, got!.title)}>Play</button>
			<button class="b" disabled={working || busy} onclick={() => fix({ use: got!.id }, `${request.title} is ready to clip.`)}>Use it anyway</button>
		</div>
	{:else if loaded}<p class="dim">{failed ? 'Nothing was downloaded.' : 'The downloaded file isn’t in your library.'}</p>{/if}

	<div class="buttons">
		{#if failed}<button class="b" disabled={working || busy} onclick={() => fix({ retry: true }, `Trying ${request.title} again.`)}>Try again</button>{/if}
		<label class="b file">Attach file<input type="file" accept="audio/*,.flac,.m4a,.opus" aria-label="Attach an audio file to {request.title}" disabled={busy} onchange={(e) => onattach(e.currentTarget.files)} /></label>
	</div>

	<form onsubmit={(e) => { e.preventDefault(); void search(); }}>
		<label class="grow">Pick another version<input class="f" type="search" bind:value={query} /></label>
		<button class="b" disabled={searching || !query.trim()}>Search</button>
	</form>
	{#if playing}
		<div class="player">
			<div class="small">{silent ? `There’s no preview for ${playing.name}.` : `Playing ${playing.name}`}</div>
			<audio controls bind:this={audio} src={playing.src} hidden={silent} onerror={() => (silent = true)}></audio>
		</div>
	{/if}
	{#if message}<p class="bad" role="alert">{message}</p>{/if}
	<div role="status">
		{#if searching}<p class="dim">Searching. This can take about 20 seconds.</p>
		{:else if versions && !versions.length}<p class="dim">No versions found. Try different words.</p>{/if}
	</div>
	{#if versions?.length}
		<ul>
			{#each versions as v, n (n)}
				<li class="line">
					<div class="grow"><strong>{v.title}</strong><div class="small">{details(v.artist, v.album, v.duration, v.quality, v.source)}</div></div>
					<!-- YouTube blocks playing its videos' sound anywhere else. -->
					{#if v.source === 'youtube'}<a class="b" href="https://www.youtube.com/watch?v={encodeURIComponent(v.video_id)}" target="_blank" rel="noreferrer" aria-label="Open {v.title} on YouTube" onclick={() => audio?.pause()}>Open on YouTube</a>
					{:else}<button class="b" aria-label="Preview {v.title}" onclick={() => preview(v)}>Preview</button>{/if}
					<button class="b" aria-label="Use {v.title}" disabled={working || busy} onclick={() => fix({ version: v }, `Downloading that version of ${request.title}.`)}>Use this one</button>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	/* The table scrolls sideways on a phone; this stays in view. */
	section { position: sticky; left: 0; display: flex; flex-direction: column; gap: 16px; width: min(100%, calc(100vw - 48px)); padding: 16px; border: 1px solid var(--line); }
	.line { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
	.grow { flex: 1 1 220px; min-width: 0; overflow-wrap: anywhere; }
	.buttons { display: flex; flex-wrap: wrap; gap: 8px; }
	form { display: flex; flex-wrap: wrap; gap: 8px; align-items: end; }
	ul { list-style: none; margin: 0; padding: 0; max-height: 420px; overflow-y: auto; border: 1px solid var(--line); }
	li { padding: 10px 14px; }
	li + li { border-top: 1px solid var(--mid); }
	audio { display: block; width: 100%; margin-top: 6px; }
	a.b { text-decoration: none; }
	audio[hidden] { display: none; }
</style>
