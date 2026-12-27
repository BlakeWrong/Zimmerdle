<script lang="ts">
	import type { ItemStatus, ListItem } from '#lib/server/importlist.ts';

	let { busy, onimported }: { busy: boolean; onimported: (text: string, bad: boolean) => Promise<void> } = $props();

	const PROMPT = `Research the most popular and recognizable songs from movies, including songs written for a movie, famous score pieces, and existing songs a movie made famous. Give me the top 500 as a CSV file with exactly this first line:

movie,year,song,artist

Rules:
- One song per row, most recognizable first. Year is the year the movie came out.
- Song and artist should be written as they appear on Spotify or Apple Music. For a score piece, the artist is the composer.
- If a song is well known from more than one movie, add a row for each movie, with the one it's best known for first.
- Only include songs that are actually heard in that movie. Check anything you aren't sure of, and leave it out if you can't confirm it.
- Leave out pieces with generic titles such as "Main Title" or "End Credits".
- Put quotes around anything that contains a comma. Only output the CSV.`;
	const PROBLEMS: Partial<Record<ItemStatus, string>> = { incomplete: 'Needs a movie, song and artist', 'no-movie': 'Movie not found', generic: 'Title is used by too many movies' };

	let text = $state('');
	let items = $state.raw<ListItem[] | null>(null);
	let working = $state(false);
	let message = $state('');
	let copied = $state(false);
	let promptBox = $state<HTMLTextAreaElement>();

	const of = (...s: ItemStatus[]) => (items ?? []).filter((i) => s.includes(i.status));
	const fresh = $derived(of('new'));
	const links = $derived(of('link'));
	const skipped = $derived(of('library', 'requested', 'repeat').length);
	const problems = $derived(of('incomplete', 'no-movie', 'generic'));
	/** Found, but under a different name than the list used. */
	const renamed = $derived([...fresh, ...links].filter((i) => i.match!.title.toLowerCase() !== i.movie.toLowerCase()));
	const songs = (n: number) => `${n} song${n === 1 ? '' : 's'}`;

	async function send(dry: boolean) {
		[working, message] = [true, ''];
		const res = await fetch(`/admin/api/import${dry ? '?dry=1' : ''}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) }).catch(() => null);
		const out = await res?.json().catch(() => null);
		working = false;
		if (!res?.ok) message = out?.message ?? 'The list couldn’t be checked. Try again.';
		return res?.ok ? out : null;
	}
	async function check() { items = null; const out = await send(true); if (out) items = out.items; }
	async function run() {
		const out = await send(false);
		if (!out) return;
		[text, items] = ['', null];
		const done = [out.requested && `Requested ${songs(out.requested)}.`, out.linked && `Added movies to ${songs(out.linked)} you have.`].filter(Boolean).join(' ');
		await onimported(out.started === false ? `${done} The downloads couldn’t be started.` : done, out.started === false);
	}
	async function choose(input: HTMLInputElement) {
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		text = await file.text();
		await check();
	}
	async function copy() {
		const ok = await navigator.clipboard?.writeText(PROMPT).then(() => true, () => false);
		if (!ok) { // plain http has no clipboard
			promptBox!.select();
			if (!document.execCommand('copy')) return; // still selected, to copy by hand
		}
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}
</script>

{#snippet table(list: ListItem[], last: string, cell: (i: ListItem) => string)}
	<div class="scroll list">
		<table>
			<thead><tr><th>Song</th><th>Artist</th><th>Movie in your list</th><th>{last}</th></tr></thead>
			<tbody>{#each list as i, n (n)}<tr><td>{i.title}</td><td>{i.artist}</td><td>{i.movie}{i.year ? ` (${i.year})` : ''}</td><td>{cell(i)}</td></tr>{/each}</tbody>
		</table>
	</div>
{/snippet}

<section aria-label="Import a list">
	<div>
		<h2>Import a list</h2>
		<p class="dim">Paste a list or choose a file, with one song per line. The first line should be <code>movie,year,song,artist</code>. Nothing is requested until you’ve seen what was matched.</p>
	</div>
	<details>
		<summary>Instructions to give Claude</summary>
		<textarea class="f prompt" readonly aria-label="Instructions to give Claude" bind:this={promptBox} value={PROMPT}></textarea>
		<button class="b" onclick={copy}><span aria-live="polite">{copied ? 'Copied' : 'Copy instructions'}</span></button>
	</details>
	<textarea class="f" aria-label="List of songs" placeholder={'movie,year,song,artist\nAlmost Famous,2000,Tiny Dancer,Elton John'} spellcheck="false" bind:value={text} oninput={() => (items = null)}></textarea>
	<div class="buttons">
		<button class={['b', { go: !items }]} disabled={working || !text.trim()} onclick={check}>{working && !items ? 'Checking…' : 'Check the list'}</button>
		<label class="b file">Choose a file<input type="file" accept=".csv,.tsv,.txt,.json" disabled={working} onchange={(e) => choose(e.currentTarget)} /></label>
	</div>
	{#if message}<p class="bad" role="alert">{message}</p>{/if}

	{#if items}
		<div class="result" role="status">
			<strong>{fresh.length ? `${songs(fresh.length)} to request` : 'Nothing new to request'}</strong>
			{#if links.length}<p>{songs(links.length)} you already have will get another right answer.</p>{/if}
			{#if skipped}<p class="dim">{skipped} already in your library, already requested, or listed twice.</p>{/if}
			{#if problems.length}<p class="warn">{problems.length} can’t be imported and will be left out.</p>{/if}
		</div>
		{#if problems.length}<details open><summary>Left out ({problems.length})</summary>{@render table(problems, 'Why', (i) => PROBLEMS[i.status]!)}</details>{/if}
		{#if renamed.length}<details open><summary>Matched to a different name ({renamed.length})</summary>{@render table(renamed, 'Matched to', (i) => `${i.match!.title}${i.match!.year ? ` (${i.match!.year})` : ''}`)}</details>{/if}
		{#if fresh.length}<details><summary>To request ({fresh.length})</summary>{@render table(fresh, 'Matched to', (i) => `${i.match!.title}${i.match!.year ? ` (${i.match!.year})` : ''}`)}</details>{/if}
		{#if fresh.length || links.length}<button class="b go run" disabled={working || busy} onclick={run}>{working ? 'Importing…' : fresh.length ? `Request ${songs(fresh.length)}` : `Add movies to ${songs(links.length)}`}</button>{/if}
	{/if}
</section>

<style>
	section { display: flex; flex-direction: column; gap: 16px; padding: 18px; border: 1px solid var(--line); }
	section p { max-width: 720px; }
	h2 + p { margin-top: 4px; }
	section textarea.f { height: 170px; padding: 10px 14px; font: 14px/1.5 ui-monospace, monospace; color: inherit; resize: vertical; }
	section textarea.prompt { height: 260px; margin: 10px 0; }
	summary { min-height: 32px; cursor: pointer; }
	.buttons { display: flex; flex-wrap: wrap; gap: 8px; }
	.result { display: grid; gap: 4px; }
	.list { max-height: 300px; overflow: auto; margin-top: 8px; }
	table { min-width: 640px; }
	td { padding-block: 8px; overflow-wrap: anywhere; }
	.run { align-self: flex-start; }
</style>
