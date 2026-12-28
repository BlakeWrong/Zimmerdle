<script lang="ts">
	import { onMount, tick } from 'svelte';
	import type { Version } from '#lib/server/songrequest.ts';
	import { player } from './player.svelte.ts';

	let { query, busy, onuse }: { /** What to search for at first. */ query: string; busy: boolean; onuse: (v: Version) => void } = $props();

	// svelte-ignore state_referenced_locally
	let text = $state(query);
	let versions = $state.raw<Version[] | null>(null);
	let searching = $state(false);
	let message = $state('');
	/** What's in the player, and whether it couldn't be played. */
	let playing = $state<{ src: string; name: string } | null>(null);
	let silent = $state(false);
	let audio = $state<HTMLAudioElement>();
	let asked = 0;

	const details = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');
	const pause = () => audio?.pause();

	onMount(search);
	$effect(() => { if (player.playing !== null) pause(); });

	async function search() {
		if (!text.trim()) return;
		const n = ++asked;
		[searching, message, versions] = [true, '', null];
		const res = await fetch(`/admin/api/wanted/fix?q=${encodeURIComponent(text)}`).catch(() => null);
		const out = await res?.json().catch(() => null);
		if (n !== asked) return;
		searching = false;
		if (res?.ok) versions = out;
		else message = out?.message ?? 'That didn’t work. Try again.';
	}
	export async function play(src: string, name: string) {
		[playing, silent] = [{ src, name }, false];
		await tick();
		audio?.play().catch(() => {});
	}
	const preview = ({ source, video_id, source_url, title, artist, duration }: Version) =>
		play(`/admin/api/wanted/preview?${new URLSearchParams({ source, video_id, source_url: source_url ?? '', title, artist, duration })}`, title);
</script>

<form onsubmit={(e) => { e.preventDefault(); void search(); }}>
	<label>Pick another version<input class="f" type="search" bind:value={text} /></label>
	<button class="b" disabled={searching || !text.trim()}>Search</button>
</form>
{#if playing}
	<div>
		<div class="small">{silent ? `There’s no preview for ${playing.name}.` : `Playing ${playing.name}`}</div>
		<audio controls bind:this={audio} src={playing.src} hidden={silent} onplay={() => { player.stop(); player.take(pause); }} onerror={() => (silent = true)}></audio>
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
			<li>
				<div class="grow"><strong>{v.title}</strong><div class="small">{details(v.artist, v.album, v.duration, v.quality, v.source)}</div></div>
				<!-- YouTube blocks playing its videos' sound anywhere else. -->
				{#if v.source === 'youtube'}<a class="b" href="https://www.youtube.com/watch?v={encodeURIComponent(v.video_id)}" target="_blank" rel="noreferrer" aria-label="Open {v.title} on YouTube" onclick={pause}>Open on YouTube</a>
				{:else}<button class="b" aria-label="Preview {v.title}" onclick={() => preview(v)}>Preview</button>{/if}
				<button class="b" aria-label="Use {v.title}" disabled={busy} onclick={() => onuse(v)}>Use this one</button>
			</li>
		{/each}
	</ul>
{/if}

<style>
	form { display: flex; flex-wrap: wrap; gap: 8px; align-items: end; }
	label, .grow { flex: 1 1 220px; min-width: 0; overflow-wrap: anywhere; }
	ul { list-style: none; margin: 0; padding: 0; max-height: 420px; overflow-y: auto; border: 1px solid var(--line); }
	li { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 10px 14px; }
	li + li { border-top: 1px solid var(--mid); }
	audio { display: block; width: 100%; margin-top: 6px; }
	audio[hidden] { display: none; }
	a.b { text-decoration: none; }
</style>
