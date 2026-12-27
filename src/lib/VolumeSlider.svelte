<script lang="ts">
	import { onMount } from 'svelte';
	import { volume } from '#lib/volume.svelte.ts';

	// iPhones and iPads ignore volume set by a page, so the slider would do nothing there.
	let supported = $state(true);
	onMount(() => {
		volume.load();
		const probe = document.createElement('audio');
		probe.volume = 0.5;
		supported = probe.volume === 0.5;
	});
	const shown = $derived(volume.muted ? 0 : Math.round(volume.level * 100));
</script>

<div class="volume">
	<button type="button" aria-label={shown === 0 ? 'Unmute' : 'Mute'} title={shown === 0 ? 'Unmute' : 'Mute'} onclick={() => (shown === 0 ? volume.set(volume.level || 0.7) : volume.set(volume.level, true))}>
		<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
			<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
			<path d={shown === 0 ? 'M16 9.5l5 5M21 9.5l-5 5' : shown > 50 ? 'M15 9q2.5 3 0 6M18 6.5q4.5 5.5 0 11' : 'M15 9q2.5 3 0 6'} />
		</svg>
	</button>
	{#if supported}<input type="range" min="0" max="100" aria-label="Volume" value={shown} oninput={(e) => volume.set(e.currentTarget.valueAsNumber / 100)} />{/if}
</div>

<style>
	.volume { display: inline-flex; align-items: center; gap: 0.25rem; }
	button { display: grid; border: 0; padding: 0.5rem; }
	input { width: 8rem; padding: 0; border: 0; accent-color: #4caf50; cursor: pointer; }
</style>
