<script lang="ts">
	import { tick } from 'svelte';
	import { getProgress } from './progress.svelte.ts';

	const progress = getProgress();
	let step = $state<'' | 'asking' | 'done' | 'failed'>('');
	let keep = $state<HTMLButtonElement>();
	let start = $state<HTMLButtonElement>();

	async function ask() { step = 'asking'; await tick(); keep?.focus(); }
	async function cancel() { step = ''; await tick(); start?.focus(); }
</script>

<div class="reset" role="status">
	{#if step === 'asking'}
		<p><strong>Erase all your results?</strong> This clears your stats, your streaks and every day in the archive from this browser. It can’t be undone. Games you’ve finished still count in everyone’s results.</p>
		<div class="buttons">
			<button class="b" bind:this={keep} onclick={cancel}>Keep them</button>
			<button class="b erase" onclick={() => (step = progress.eraseAll() ? 'done' : 'failed')}>Erase everything</button>
		</div>
	{:else if step === 'done'}<p>Your results are erased. You’re starting fresh.</p>
	{:else if step === 'failed'}<p class="bad">Your browser didn’t allow that. Try again, or clear this site’s data in your browser’s settings.</p>
	{:else if progress.history.size}<button class="link" bind:this={start} onclick={ask}>Reset my stats</button>{/if}
</div>

<style>
	.reset { margin-top: 20px; }
	.reset:empty { display: none; }
	.buttons { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 14px; }
	.erase { border-color: var(--bad) !important; color: var(--bad); }
	.link { min-height: 44px; padding: 0; background: none; border: 0; color: var(--dim); font-size: 15px; text-decoration: underline; }
	.link:hover { color: #fff; }
	.bad { color: var(--bad); }
</style>
