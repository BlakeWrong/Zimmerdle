<script lang="ts">
	import { onMount } from 'svelte';
	import type { Download, DownloadState } from '#lib/server/songrequest.ts';
	import { clock } from './clips.ts';
	import VersionSearch from './VersionSearch.svelte';

	let { track, clips, busy, onchanged, onattach }: {
		track: { id: number; title: string; changing: boolean }; clips: number; busy: boolean;
		onchanged: (text: string) => Promise<void>; onattach: (files: FileList | null) => void;
	} = $props();

	interface Info { query: string; earlier: { id: number; title: string; artist: string | null; album: string | null; duration: number }[]; download: Partial<Download> | null }
	const COMING: Partial<Record<DownloadState, string>> = { searching: 'Finding the new version…', queued: 'The new version is waiting to download…', downloading: 'Downloading the new version…', downloaded: 'Downloaded. Adding it to your library…' };
	const STUCK: Partial<Record<DownloadState, string>> = {
		review: 'The new version needs your OK in the downloader.', cancelled: 'The download was cancelled. Pick another version.',
		unmatched: 'The new version didn’t make it into your library. Pick another one.', failed: 'The new version couldn’t be downloaded. Pick another one.'
	};
	let open = $state(false);
	let working = $state(false);
	let message = $state('');
	let info = $state.raw<Info | null>(null);
	let search = $state<VersionSearch>();
	const now = $derived(info?.download?.state);
	const stuck = $derived(now && STUCK[now]);

	const load = async () => { info = (await call('GET', `?track=${track.id}`)) ?? info; };
	async function call(method: string, query = '', body?: object) {
		const res = await fetch(`/admin/api/version${query}`, { method, ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ trackId: track.id, ...body }) }) }).catch(() => null);
		const out = await res?.json().catch(() => null);
		if (!res?.ok && method !== 'GET') message = out?.message ?? 'That didn’t work. Try again.';
		return res?.ok ? out : null;
	}
	onMount(() => {
		const timer = setInterval(() => { if (track.changing && !document.hidden) void load(); }, 5000);
		return () => clearInterval(timer);
	});
	$effect(() => { if (track.changing) void load(); });
	async function toggle() {
		[open, message] = [!open, ''];
		if (!open) return;
		info = null;
		await load();
		if (!info) message = 'That didn’t load. Close this and try again.';
	}
	async function change(method: string, body: object, done: string) {
		[working, message] = [true, ''];
		const ok = await call(method, '', body);
		if (ok) {
			[open, info] = [false, null];
			await onchanged(done);
		}
		working = false;
	}
</script>

{#if track.changing}
	<div class="line" role="status">
		<p class={stuck ? 'warn' : ''}>{stuck ?? (now && COMING[now]) ?? 'Getting the new version…'}</p>
		<button class="b" disabled={working || busy} onclick={() => change('DELETE', {}, 'Keeping the version you have.')}>Keep the one I have</button>
	</div>
{/if}
<button class="b" aria-expanded={open} onclick={toggle}>{open ? 'Close' : 'Change version'}</button>
{#if open}
	<section aria-label="Change the version of {track.title}">
		<p class="dim">Swaps the file behind this song. Its movies and names stay the same{clips ? ', and its clips keep their current sound until you save them again' : ''}.</p>
		{#if message}<p class="bad" role="alert">{message}</p>{/if}
		{#if info}
			{#if info.earlier.length}
				<div>
					<h2>Versions you’ve had</h2>
					{#each info.earlier as t (t.id)}
						<div class="line">
							<div class="grow"><strong>{t.title}</strong><div class="small">{[t.artist, t.album, clock(t.duration)].filter(Boolean).join(' · ')}</div></div>
							<button class="b" aria-label="Play the earlier {t.title}" onclick={() => search?.play(`/admin/api/audio/${t.id}`, t.title)}>Play</button>
							<button class="b" aria-label="Go back to {t.title}" disabled={working || busy} onclick={() => change('POST', { use: t.id }, 'Switched back to that version.')}>Use this one</button>
						</div>
					{/each}
				</div>
			{/if}
			<label class="b file">Attach file<input type="file" accept="audio/*,.flac,.m4a,.opus" aria-label="Attach another version of {track.title}" disabled={busy} onchange={(e) => { onattach(e.currentTarget.files); open = false; }} /></label>
			<VersionSearch bind:this={search} query={info.query} busy={working || busy} onuse={(version) => change('POST', { version }, 'Downloading that version. It’ll switch over when it arrives.')} />
		{:else if !message}<p class="dim">Loading…</p>{/if}
	</section>
{/if}

<style>
	section { display: flex; flex-direction: column; gap: 16px; margin-top: 12px; padding: 16px; border: 1px solid var(--line); }
	.line { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin-bottom: 12px; }
	section .line { margin: 12px 0 0; }
	.grow { flex: 1 1 220px; min-width: 0; overflow-wrap: anywhere; }
	.file { align-self: flex-start; }
</style>
