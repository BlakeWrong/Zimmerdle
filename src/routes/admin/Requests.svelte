<script lang="ts">
	import { onMount } from 'svelte';
	import type { Movie } from '#lib/server/movies.ts';
	import type { Download, DownloadState } from '#lib/server/songrequest.ts';
	import { duration } from './clips.ts';
	import FixRequest from './FixRequest.svelte';
	import ImportList from './ImportList.svelte';
	import Poster from './Poster.svelte';
	import RequestForm from './RequestForm.svelte';
	import type { PageData } from './$types';

	let { data, seed, busy, onadded, onlink, onupload, onscan, onremove, onclip, onimported }: {
		data: PageData; seed: { text: string }; busy: boolean;
		onadded: (count: number, downloading: boolean | null) => void;
		onlink: (trackId: number, movie: Movie, done: string) => Promise<void>;
		onupload: (files: FileList | null, requestId?: number) => void;
		onscan: () => void;
		onremove: (id: number, title: string) => void;
		onclip: (trackId: number) => void;
		onimported: (text: string, bad: boolean) => Promise<void>;
	} = $props();

	const AUDIO = 'audio/*,.flac,.m4a,.opus';
	const LABELS: Record<DownloadState, [text: string, style: string]> = {
		searching: ['Searching', 'dim'], queued: ['Queued', 'dim'], downloading: ['Downloading', ''], downloaded: ['Downloaded, adding', ''],
		review: ['Needs your OK', 'warn'], unmatched: ['Downloaded, didn’t match', 'bad'], failed: ['Download failed', 'bad'], cancelled: ['Cancelled', 'dim']
	};
	let downloads = $state.raw<Record<number, Download>>({});
	let now = $state(Date.now());
	let importing = $state(false);
	let fixing = $state<number | null>(null);
	const FIXABLE: DownloadState[] = ['unmatched', 'failed', 'cancelled', 'review'];
	let removing = $state<number | null>(null);

	async function check() {
		now = Date.now();
		if (document.hidden || !data.requests.some((r) => r.track_id === null)) return;
		const res = await fetch('/admin/api/wanted/downloads').catch(() => null);
		if (res?.ok) downloads = await res.json().catch(() => downloads);
	}
	onMount(() => {
		void check();
		const timer = setInterval(check, 5000);
		return () => clearInterval(timer);
	});
	function status(r: PageData['requests'][number]): [text: string, style: string] {
		if (r.track_id !== null) return ['Ready to clip', 'ok'];
		const d = downloads[r.id];
		return d ? LABELS[d.state] : [`Waiting ${duration(now - Date.parse(r.requested_at))}`, 'dim'];
	}
	function when(since: string) {
		const ms = now - Date.parse(since);
		return ms < 60_000 ? 'Just now' : `${duration(ms)} ago`;
	}
</script>

<div class="page">
	<div class="head">
		<h1>Requests</h1>
		<button class="b" aria-expanded={importing} onclick={() => (importing = !importing)}>Import a list</button>
		<label class="b file">Upload files<input type="file" multiple accept={AUDIO} disabled={busy} onchange={(e) => { onupload(e.currentTarget.files); e.currentTarget.value = ''; }} /></label>
		<button class="b" disabled={busy} onclick={onscan}>Scan music folder</button>
	</div>

	{#if importing}<ImportList {busy} onimported={async (text, bad) => { importing = false; await onimported(text, bad); void check(); }} />{/if}

	<RequestForm {data} {seed} {busy} {onadded} {onlink} />

	{#if data.requests.length}
		<div class="scroll">
			<table>
				<thead><tr><th style="width: 38%">Song</th><th style="width: 16%">Requested</th><th style="width: 22%">Status</th><th style="width: 24%"><span class="hidden">Actions</span></th></tr></thead>
				<tbody>
					{#each data.requests as r (r.id)}
						{const [text, style] = $derived(status(r))}
						<tr>
							<td><div class="song"><Poster path={r.poster_path} /><div><strong>{r.title}</strong><div class="small">{r.movie}</div></div></div></td>
							<td class="dim">{when(r.requested_at)}</td>
							<td class={style} title={r.track_id === null ? downloads[r.id]?.error : null}>{text}</td>
							<td><div class="actions">
								{#if r.track_id !== null}
									<button class="b go" onclick={() => onclip(r.track_id!)}>Make the clip</button>
								{:else if FIXABLE.includes(downloads[r.id]?.state)}
									<button class="b" aria-expanded={fixing === r.id} aria-label="Fix {r.title}" onclick={() => (fixing = fixing === r.id ? null : r.id)}>{fixing === r.id ? 'Close' : 'Fix'}</button>
								{:else if downloads[r.id]?.state !== 'downloaded'}
									<label class="b file">Attach file<input type="file" accept={AUDIO} aria-label="Attach an audio file to {r.title}" disabled={busy} onchange={(e) => { onupload(e.currentTarget.files, r.id); e.currentTarget.value = ''; }} /></label>
								{/if}
								<button class={['b remove', { danger: removing === r.id }]} disabled={busy} aria-label="{removing === r.id ? 'Confirm removing' : 'Remove'} {r.title}"
									onblur={() => { if (removing === r.id) removing = null; }}
									onclick={() => { if (removing === r.id) { removing = null; onremove(r.id, r.title); } else removing = r.id; }}>{removing === r.id ? 'Confirm' : 'Remove'}</button>
							</div></td>
						</tr>
						{#if fixing === r.id && r.track_id === null}
							<tr><td colspan="4"><FixRequest request={r} state={downloads[r.id]?.state} {busy} onattach={(files) => { fixing = null; onupload(files, r.id); }}
								onfixed={async (text) => { fixing = null; await onimported(text, false); void check(); }} /></td></tr>
						{/if}
					{/each}
				</tbody>
			</table>
		</div>
	{:else}<p class="dim">No open requests. Search for a movie to request songs from it.</p>{/if}
</div>

<style>
	.page { display: flex; flex-direction: column; gap: 28px; }
	.head { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
	h1 { flex: 1 1 200px; }
	table { min-width: 760px; }
	.song { display: flex; gap: 12px; align-items: center; }
	.actions { display: flex; gap: 8px; justify-content: flex-end; }
	.remove { min-width: 86px; }
	.hidden { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }
</style>
