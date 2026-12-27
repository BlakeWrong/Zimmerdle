<script lang="ts">
	let { path, large = false }: { path: string | null; large?: boolean } = $props();
</script>

{#if path}<img class={{ large }} src="https://image.tmdb.org/t/p/{large ? 'w154' : 'w92'}{path}" alt="" loading="lazy" />{:else}<span class={['blank', { large }]}></span>{/if}

<style>
	img, .blank { display: block; flex: none; width: 34px; height: 50px; object-fit: cover; background: #3b3b3b; }
	.large { width: 48px; height: 71px; }
</style>
