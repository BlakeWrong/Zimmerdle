<script lang="ts">
	import { onMount } from 'svelte';
	import type { DownloadState } from '#lib/server/songrequest.ts';
	import { clock } from './clips.ts';
	import VersionSearch from './VersionSearch.svelte';

	let { request, state: download, busy, onfixed, onattach }: {
		request: { id: number; title: string }; state: DownloadState | undefined; busy: boolean;
		onfixed: (text: string) => Promise<void>; onattach: (files: FileList | null) => void;
	} = $props();

	let got = $state.raw<{ id: number; title: string; artist: string | null; album: string | null; duration: number } | null>(null);
	let query = $state('');
	let loaded = $state(false);
	let working = $state(false);
	let message = $state('');
	let search = $state<VersionSearch>();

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
	});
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
			<button class="b" onclick={() => search?.play(`/admin/api/audio/${got!.id}`, got!.title)}>Play</button>
			<button class="b" disabled={working || busy} onclick={() => fix({ use: got!.id }, `${request.title} is ready to clip.`)}>Use it anyway</button>
		</div>
	{:else if loaded}<p class="dim">{failed ? 'Nothing was downloaded.' : 'The downloaded file isn’t in your library.'}</p>{/if}

	<div class="buttons">
		{#if failed}<button class="b" disabled={working || busy} onclick={() => fix({ retry: true }, `Trying ${request.title} again.`)}>Try again</button>{/if}
		<label class="b file">Attach file<input type="file" accept="audio/*,.flac,.m4a,.opus" aria-label="Attach an audio file to {request.title}" disabled={busy} onchange={(e) => onattach(e.currentTarget.files)} /></label>
	</div>

	{#if loaded}<VersionSearch bind:this={search} {query} busy={working || busy} onuse={(version) => fix({ version }, `Downloading that version of ${request.title}.`)} />{/if}
	{#if message}<p class="bad" role="alert">{message}</p>{/if}
</section>

<style>
	/* The table scrolls sideways on a phone; this stays in view. */
	section { position: sticky; left: 0; display: flex; flex-direction: column; gap: 16px; width: min(100%, calc(100vw - 48px)); padding: 16px; border: 1px solid var(--line); }
	.line { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
	.grow { flex: 1 1 220px; min-width: 0; overflow-wrap: anywhere; }
	.buttons { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
