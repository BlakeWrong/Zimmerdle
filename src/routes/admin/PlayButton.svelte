<script lang="ts">
	import { player } from './player.svelte.ts';
	let { clip, name, class: style = 'b' }: { clip: { id: number; file: string }; name: string; class?: string } = $props();
	const on = $derived(player.playing === clip.id);
</script>

<button type="button" class={style} aria-label="{on ? 'Stop' : 'Play'} {name}" onclick={() => player.toggle(clip)}>
	<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d={on ? 'M4 3h3v10H4zM9 3h3v10H9z' : 'M4 2.5v11l9-5.5z'} fill="#fff" /></svg>
</button>

<style>
	button { display: grid; place-items: center; flex: none; }
	button:global(.row) { width: 52px; }
</style>
