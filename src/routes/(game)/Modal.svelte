<script lang="ts">
	import type { Snippet } from 'svelte';
	let { title, onclose, children }: { title: string; onclose: () => void; children: Snippet } = $props();
</script>

<!-- Closes with Escape, the X, or a click outside -->
<dialog aria-label={title} {@attach (d) => d.showModal()} {onclose} onclick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
	<div class="box">
		<div class="top">
			<h2>{title}</h2>
			<button class="i" aria-label="Close" onclick={onclose}><svg width="18" height="18" viewBox="0 0 16 16" stroke="#fff" stroke-width="2" aria-hidden="true"><path d="M2.5 2.5l11 11M13.5 2.5l-11 11" /></svg></button>
		</div>
		{@render children()}
	</div>
</dialog>

<style>
	dialog { width: min(460px, calc(100vw - 32px)); max-width: none; max-height: calc(100dvh - 32px); overflow: auto; padding: 0; margin: auto; background: var(--bg); color: var(--fg); border: 1px solid var(--line); }
	dialog::backdrop { background: rgb(0 0 0 / 0.75); }
	.box { padding: 12px 24px 26px; }
	.top { display: flex; justify-content: space-between; align-items: center; margin: 0 -14px 12px 0; }
	h2 { font-size: 21px; }
</style>
