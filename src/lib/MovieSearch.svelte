<script lang="ts">
	import type { Movie } from '#lib/server/movies.ts';
	let { onpick, query = $bindable(''), placeholder = 'Search for a movie', label = '' }: {
		onpick: (m: Movie) => void; query?: string; placeholder?: string;
		/** Shown above the box. Results then push the page down; without it they open upward, over the page. */
		label?: string;
	} = $props();
	let results = $state<Movie[]>([]);
	let message = $state('');
	let timer: ReturnType<typeof setTimeout>;
	let latest = 0;
	let input: HTMLInputElement;
	let box: HTMLDivElement;
	// The parent can empty the box, for example after a guess.
	const open = $derived(!!query.trim());

	export function focus() { input.focus(); }

	export function search(delay = 200) {
		clearTimeout(timer);
		const id = ++latest;
		message = '';
		if (query.trim().length < 2) { results = []; return; }
		timer = setTimeout(async () => {
			const res = await fetch(`/api/movies?q=${encodeURIComponent(query)}`).catch(() => null);
			if (id !== latest) return; // a newer search has started
			if (!res?.ok) { results = []; message = 'Movie search is unavailable right now.'; return; }
			results = await res.json();
			if (!results.length) message = `No movies match “${query.trim()}”.${label ? ' Check the spelling or try fewer words.' : ''}`;
		}, delay);
	}
	function close() { latest++; clearTimeout(timer); results = []; message = ''; }
	function pick(m: Movie, keyboard: boolean) {
		close();
		onpick(m);
		if (keyboard) input?.focus(); // after a tap this would bring the phone's keyboard back up
	}
	function clear() { close(); query = ''; input.focus(); }
	/** Up and down move through the results from the box. */
	function keys(e: KeyboardEvent) {
		if (e.key === 'Escape' && (results.length || message)) { e.preventDefault(); close(); input.focus(); }
		else if (e.key === 'Enter' && e.target === input && results.length) { e.preventDefault(); pick(results[0], true); }
		else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && results.length) {
			e.preventDefault();
			const items = [...box.querySelectorAll<HTMLButtonElement>('li button')];
			const i = items.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1);
			if (i < 0) input.focus();
			else items[Math.min(i, items.length - 1)].focus();
		}
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class={['search', { inline: label }]} bind:this={box} onkeydown={keys}>
	{#if label}<span class="label" aria-hidden="true">{label}</span>{/if}
	<input bind:this={input} type={label ? 'search' : 'text'} autocomplete="off" aria-label={label || placeholder} {placeholder} bind:value={query} oninput={() => search()} />
	{#if !label && query}<button type="button" class="clear" aria-label="Clear" onclick={clear}><svg width="14" height="14" viewBox="0 0 16 16" stroke="#fff" stroke-width="2.2" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" /></svg></button>{/if}
	{#if open && results.length}
		<ul>
			{#each results as m (m.id)}
				<li><button type="button" onclick={(e) => pick(m, e.detail === 0)}>
					{#if m.poster_path}<img src="https://image.tmdb.org/t/p/w92{m.poster_path}" alt="" />{:else}<span class="blank"></span>{/if}
					<span>{m.title} {#if m.year}<small>{m.year}</small>{/if}</span>
				</button></li>
			{/each}
		</ul>
	{/if}
	{#if open && message}<p role="status">{message}</p>{/if}
</div>

<style>
	.search { position: relative; }
	input { width: 100%; height: 46px; padding: 0 48px 0 14px; }
	ul, p { position: absolute; z-index: 5; inset-inline: 0; bottom: 45px; margin: 0; background: var(--bg); border: 1px solid var(--line); }
	ul { padding: 0; list-style: none; max-height: 292px; overflow: auto; }
	p { padding: 16px 14px; color: var(--dim); }
	li button { display: flex; align-items: center; gap: 14px; width: 100%; min-height: 64px; padding: 8px 14px; border: 0; text-align: left; background: none; }
	li button:hover, li button:focus-visible { background: #2a2a2a; }
	li button:focus-visible { outline-offset: -2px; }
	img, .blank { width: 32px; height: 47px; object-fit: cover; background: #3b3b3b; flex: none; }
	small { font-size: 15px; color: var(--dim); }
	.clear { position: absolute; right: 1px; top: 1px; width: 46px; height: 44px; padding: 0; border: 0; display: grid; place-items: center; }

	.label { display: block; margin-bottom: 4px; }
	.inline input { height: 44px; padding: 0 14px; }
	.inline ul, .inline p { position: static; margin-top: -1px; }
	.inline p { padding: 14px; }
	.inline li button { gap: 12px; padding: 10px 14px; border-bottom: 1px solid var(--mid); font-weight: 700; }
	.inline img, .inline .blank { width: 34px; height: 50px; }
	.inline small { display: block; font-size: 14px; font-weight: 400; }
</style>
