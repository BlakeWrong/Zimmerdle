<script lang="ts">
	/** `text` is shown in place of the number. `now` picks a row out. */
	let { rows }: { rows: { label: string; n: number; text?: string; now?: boolean }[] } = $props();
	const most = $derived(Math.max(1, ...rows.map((r) => r.n)));
</script>

<div class="rows">
	{#each rows as r (r.label)}<div><span class="label">{r.label}</span><span class="track"><span class={['fill', { now: r.now }]} style:width="{(r.n / most) * 100}%">{r.text ?? r.n}</span></span></div>{/each}
</div>

<style>
	.rows { display: flex; flex-direction: column; gap: 5px; }
	.rows div { display: flex; gap: 10px; align-items: center; font-size: 15px; }
	.label { width: 52px; flex: none; color: var(--dim); }
	.track { flex: 1; }
	.fill { display: block; width: 0; min-width: fit-content; padding: 2px 8px; background: var(--mid); text-align: right; font-weight: 700; }
	.now { background: var(--good); }
</style>
