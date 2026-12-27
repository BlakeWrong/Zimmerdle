<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { addDays, type AdminClip, clipText, formatDate, foundBy, matches, monthDay, range, repeatWarning, songLabel, usage, weekdayDate, weekStart, type ScheduleView } from './clips.ts';
	import type { Movie } from '#lib/server/movies.ts';
	import PlayButton from './PlayButton.svelte';
	import Poster from './Poster.svelte';
	import RequestForm from './RequestForm.svelte';
	import type { PageData } from './$types';

	let { data, view = $bindable(), busy, onpick, onclip, onopen, onadded, onlink }: {
		data: PageData; view: ScheduleView; busy: boolean;
		onpick: (date: string, clipId: number | null, done: string) => void;
		onclip: (trackId: number, day: string) => void;
		onopen: (c: AdminClip) => void;
		onadded: (count: number, downloading: boolean | null) => void;
		onlink: (trackId: number, movie: Movie, done: string) => Promise<void>;
	} = $props();

	const wide = new MediaQuery('min-width: 760px', true);
	const today = $derived(data.today);
	const clips = $derived(new Map(data.clips.map((c) => [c.id, c])));
	const picks = $derived(new Map(data.schedule.map((s) => [s.date, s])));
	const clipOn = (date: string) => clips.get(picks.get(date)?.clip_id ?? 0);

	const first = $derived(addDays(weekStart(today), view.week * 7));
	const days = $derived(
		Array.from({ length: 35 }, (_, i) => addDays(first, i))
			// A phone lists days one under another, so start from today.
			.filter((date) => wide.current || view.week || date >= today)
			.map((date, i) => {
				const clip = clipOn(date);
				const past = date < today;
				const short = !wide.current ? weekdayDate(date) : i === 0 || date.endsWith('-01') ? monthDay(date) : String(Number(date.slice(8)));
				return { date, clip, past, now: date === today, text: date === today ? 'Today' : short, main: clip?.movie ?? (past ? 'Nothing recorded' : 'Autopilot') };
			})
	);
	const planned = $derived(Array.from({ length: 28 }, (_, i) => addDays(today, i)).filter((d) => picks.has(d)).length);

	const current = $derived(clipOn(view.day));
	let showAll = $state(false);
	const right = $derived(current?.also ?? []);
	const byAutopilot = $derived(picks.get(view.day)?.source === 'auto');
	const canEdit = $derived(view.day >= today);
	const query = $derived(view.query.trim());
	const seed = $derived({ text: query });

	const lastPlayed = $derived.by(() => {
		const last = new Map<number, string>();
		for (const s of data.schedule) if (s.date < today && s.date > (last.get(s.clip_id) ?? '')) last.set(s.clip_id, s.date);
		return last;
	});
	const upcoming = $derived(new Set(data.schedule.filter((s) => s.date >= today).map((s) => s.clip_id)));
	/** Never played first, then longest ago. Clips already coming up go last. */
	const choices = $derived(
		data.clips
			.filter((c) => c.enabled && matches(clipText(c), c.also, query))
			.sort((a, b) => Number(upcoming.has(a.id)) - Number(upcoming.has(b.id)) || (lastPlayed.get(a.id) ?? '').localeCompare(lastPlayed.get(b.id) ?? ''))
			.map((c) => ({ c, via: foundBy(clipText(c), c.also, query), repeat: repeatWarning(c, data.clips, data.schedule, view.day) }))
	);
	/** The same clips by song, in the order of each song's best choice. */
	const songs = $derived(
		[...Map.groupBy(choices, (o) => o.c.track_id)].map(([id, group]) => [id, group.toSorted((a, b) => a.c.start_s - b.c.start_s)] as const).map(([id, options]) => ({
			id, options,
			films: [...new Set(options.map((o) => o.c.movie))].join(', '),
			// Said once when it's true whichever clip is picked
			repeat: options.every((o) => o.repeat === options[0].repeat) ? options[0].repeat : ''
		}))
	);
	/** The song whose clips are showing: the day's own, until another is opened or it's closed. */
	let toggled = $state<number | null | undefined>();
	const opened = $derived(toggled === undefined ? current?.track_id : toggled);
	const usable = $derived(new Set(data.clips.filter((c) => c.enabled).map((c) => c.track_id)));
	const unclipped = $derived(
		data.tracks.flatMap((t) => {
			const text = `${t.title} ${t.artist ?? ''} ${t.album ?? ''} ${t.movie?.title ?? ''}`;
			return !t.missing && !usable.has(t.id) && matches(text, t.also, query) ? [{ t, via: foundBy(text, t.also, query) }] : [];
		})
	);

	function select(date: string) {
		view.day = date;
		showAll = false;
		toggled = undefined;
		view.query = '';
		if (!wide.current) scrollTo(0, 0);
	}
	function nextOpen() {
		let date = view.day < today ? today : addDays(view.day, 1);
		while (picks.has(date)) date = addDays(date, 1);
		const week = Math.round((Date.parse(weekStart(date)) - Date.parse(weekStart(today))) / 604_800_000);
		if (week < view.week || week >= view.week + 5) view.week = week;
		select(date);
	}
	const plus = (c: { also: Movie[] }) => `${c.also.length} other right answer${c.also.length === 1 ? '' : 's'}`;
	const choose = (c: AdminClip) => { toggled = c.track_id; onpick(view.day, c.id, `${c.movie} plays ${weekdayDate(view.day)}.`); };
	const details = (c: AdminClip) => `${c.name ? `${c.name}, ` : ''}${range(c)}, ${lower(usage(c, data.schedule, today))}`;
	const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
</script>

{#snippet warning(text: string)}<span class="same warn"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 1.5L15.5 14.5H.5zM8 6v4M8 11.5V13" /></svg>{text}</span>{/snippet}

<div class="page">
	<section aria-label="Schedule">
		<div class="head">
			<div class="title"><h1>{monthDay(first)} to {monthDay(addDays(first, 34))}</h1><p class="dim">{planned} of the next 28 days {planned === 1 ? 'is' : 'are'} planned. The rest are on autopilot.</p></div>
			<div class="group">
				<button class="b" onclick={() => (view.week -= 4)}>Earlier</button>
				<button class="b" onclick={() => { view.week = 0; select(today); }}>Today</button>
				<button class="b" onclick={() => (view.week += 4)}>Later</button>
			</div>
			{#if wide.current}
				<div class="toggle" role="group" aria-label="View">
					<button class="b" aria-pressed={!view.table} onclick={() => (view.table = false)}>Calendar</button>
					<button class="b" aria-pressed={view.table} onclick={() => (view.table = true)}>Table</button>
				</div>
			{/if}
		</div>

		{#if view.table && wide.current}
			<table>
				<thead><tr><th style="width: 17%">Date</th><th style="width: 30%">Movie</th><th style="width: 33%">Song</th><th style="width: 20%">Clip</th></tr></thead>
				<tbody>
					{#each days as d (d.date)}
						<tr class={{ selected: d.date === view.day, past: d.past, now: d.now, set: d.clip }}>
							<td><button class="n date" aria-pressed={d.date === view.day} onclick={() => select(d.date)}>{weekdayDate(d.date)}</button></td>
							<td class="main">{d.main}{#if d.clip?.also.length}<span class="small plus" title={plus(d.clip)}>+{d.clip.also.length}</span>{/if}</td><td>{d.clip ? songLabel(d.clip) : ''}</td><td class="dim">{d.clip ? range(d.clip) : ''}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else}
			{#if wide.current}<div class="week small" aria-hidden="true">{#each ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as name}<span>{name}</span>{/each}</div>{/if}
			<div class="grid">
				{#each days as d (d.date)}
					<button class={['n row day', { selected: d.date === view.day, past: d.past, now: d.now, set: d.clip }]} aria-pressed={d.date === view.day}
						aria-label="{weekdayDate(d.date)}, {d.main}{d.clip ? `, ${songLabel(d.clip)}` : ''}{d.clip?.also.length ? `, ${plus(d.clip)}` : ''}" onclick={() => select(d.date)}>
						<span class="top"><span class="date">{d.text}</span>{#if d.clip}<span class="poster">{#if d.clip.also.length}<span class="small" title={plus(d.clip)}>+{d.clip.also.length}</span>{/if}<Poster path={d.clip.poster_path} /></span>{/if}</span>
						<span class="what"><span class="main">{d.main}</span>{#if d.clip}<span class="sub small">{songLabel(d.clip)}</span>{/if}</span>
					</button>
				{/each}
			</div>
		{/if}
	</section>

	<aside aria-label="Selected day">
		<div class="chosen">
			<div class="bar"><h2>{formatDate(view.day, { weekday: wide.current ? 'long' : 'short', month: 'short', day: 'numeric' })}</h2><button class="b" onclick={nextOpen}>Next open day</button></div>
			{#if current}
				<div class="current">
					<button class="n row open" aria-label="Open {current.movie}, {songLabel(current)}" onclick={() => onopen(current)}>
						<Poster path={current.poster_path} large />
						<span class="text"><strong>{current.movie}</strong><span class="link">{songLabel(current)}</span><span class="small">{range(current)}{byAutopilot ? ', picked by autopilot' : ''}</span></span>
					</button>
					<PlayButton clip={current} name="{current.movie}, {songLabel(current)}" />
				</div>
				{#if right.length}
					<div class="right">
						<h3 class="small">Also right</h3>
						<ul>{#each showAll || right.length <= 3 ? right : right.slice(0, 2) as m (m.id)}<li><Poster path={m.poster_path} small /><span>{m.title} <span class="dim">{m.year ?? ''}</span></span></li>{/each}</ul>
						{#if right.length > 3}<button class="n more" aria-expanded={showAll} onclick={() => (showAll = !showAll)}>{showAll ? 'Show fewer' : `Show ${right.length - 2} more`}</button>{/if}
					</div>
				{/if}
				{#if canEdit && !byAutopilot}<button class="b auto" disabled={busy} onclick={() => onpick(view.day, null, `${weekdayDate(view.day)} is on autopilot.`)}>Use autopilot instead</button>{/if}
			{:else}<p class="dim">{canEdit ? 'On autopilot. A clip gets picked on the day unless you choose one.' : 'Nothing was recorded for this day.'}</p>{/if}
		</div>

		{#if canEdit}
			<div class="search"><label>Choose what plays<input class="f" type="search" placeholder="Search movie, song or clip name" bind:value={view.query} /></label></div>
			{#if choices.length || unclipped.length}
				<div class="list">
					{#each songs as { id, options, films, repeat } (id)}
						{const c = $derived(options[0].c)}
						{const many = $derived(options.length > 1)}
						{const open = $derived(many && opened === id)}
						{const has = $derived(options.some((o) => o.c.id === current?.id))}
						<div class={['item', { on: has && !open }]}>
							<button class="n row choice" aria-pressed={many ? undefined : has} aria-expanded={many ? open : undefined} disabled={busy && !many} onclick={() => (many ? (toggled = open ? null : id) : choose(c))}>
								<Poster path={c.poster_path} />
								<span class="text"><strong>{c.track}</strong><span>{films}</span><span class="small">{many ? `${options.length} clips${has ? ', one is picked' : ''}` : details(c)}</span>
									{#if options[0].via}<span class="small ok">Matches {options[0].via}, also right</span>
									{:else if c.also.length}<span class="small">Also right: {c.also[0].title}{c.also.length > 1 ? ` and ${c.also.length - 1} more` : ''}</span>{/if}
									{#if repeat}{@render warning(repeat)}{/if}
								</span>
								{#if many}<svg class={['chevron', { open }]} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 5.5l5 5 5-5" /></svg>{/if}
							</button>
							{#if !many}<PlayButton class="n row" clip={c} name="{c.movie}, {songLabel(c)}" />{/if}
						</div>
						{#if open}
							{#each options as { c, repeat: own } (c.id)}
								{const on = $derived(c.id === current?.id)}
								<div class={['item clip', { on }]}>
									<button class="n row choice" aria-pressed={on} disabled={busy} onclick={() => choose(c)}>
										<span class="text"><span>{c.name || 'Unnamed clip'}</span><span class="small">{range(c)}, {lower(usage(c, data.schedule, today))}</span>{#if own && !repeat}{@render warning(own)}{/if}</span>
									</button>
									<PlayButton class="n row" clip={c} name="{c.movie}, {songLabel(c)}" />
								</div>
							{/each}
						{/if}
					{/each}
					{#each unclipped as { t, via } (t.id)}
						<div class="item song">
							<div class="grow"><strong>{t.title}</strong><div class="small">{t.movie?.title ?? t.album ?? 'No album'}</div>{#if via}<div class="small ok">Matches {via}, also right</div>{/if}<div class="small ok">{t.clips ? 'Its clips are disabled' : 'No clip yet'}</div></div>
							<button class="b" onclick={() => onclip(t.id, view.day)}>Make a clip</button>
						</div>
					{/each}
				</div>
			{:else if query}
				<div class="missing">
					<div><strong>“{query}” isn’t in your library</strong><p class="dim">Find the movie to request songs from it.</p></div>
					<RequestForm {data} {seed} {busy} {onadded} {onlink} />
				</div>
			{:else}<p class="missing dim">No songs yet. Request some, or upload files from the Requests tab.</p>{/if}
		{/if}
	</aside>
</div>

<style>
	.page { display: flex; flex-wrap: wrap; gap: 28px; align-items: flex-start; }
	section { flex: 999 1 640px; min-width: 0; }
	.head { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 18px; }
	.title { flex: 1 1 280px; }
	.group { display: flex; gap: 8px; }
	.toggle { display: flex; }
	.toggle button + button { margin-left: -1px; }
	.toggle [aria-pressed='true'] { background: var(--mid); }

	.week, .grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
	.week { padding-bottom: 6px; }
	.grid { border: solid var(--mid); border-width: 1px 0 0 1px; }
	.day { display: flex; flex-direction: column; justify-content: space-between; gap: 6px; min-width: 0; min-height: 146px; padding: 10px; border: solid var(--mid); border-width: 0 1px 1px 0; }
	.day.selected { background: #1c2a1a; box-shadow: inset 0 0 0 2px #4caf50; }
	.top { display: flex; justify-content: space-between; gap: 6px; align-items: flex-start; min-height: 24px; width: 100%; }
	.day .date { font-size: 15px; }
	.poster { display: flex; gap: 6px; align-items: flex-start; }
	.plus { margin-left: 8px; font-weight: 400; }
	.what { width: 100%; min-width: 0; }
	.day .main { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 15px; line-height: 1.25; }
	.sub { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.main { color: #9a9a9a; }
	.set .main { color: #fff; font-weight: 700; }
	.past .main { color: var(--dim); font-weight: 400; }
	.past .date { color: #9a9a9a; }
	.past .poster { opacity: 0.45; }
	.now .date { color: #8fd97b; font-weight: 700; }
	tr.selected td { background: #1c2a1a; }
	td .date { min-height: 32px; padding-left: 8px; text-decoration: underline; }

	aside { flex: 1 1 380px; min-width: 0; border: 1px solid var(--line); }
	.chosen { padding: 18px 18px 16px; }
	.chosen p { margin-top: 8px; }
	.bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
	.current { display: flex; gap: 12px; align-items: center; margin-top: 16px; }
	.current :global(.b) { width: 44px; padding: 0; }
	.open { flex: 1; min-width: 0; display: flex; gap: 12px; align-items: center; }
	.link { text-decoration: underline; }
	.right { margin-top: 14px; }
	.right h3 { margin: 0 0 6px; font-weight: 400; }
	.right ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
	.right li { display: flex; gap: 10px; align-items: center; font-size: 15px; line-height: 1.25; overflow-wrap: anywhere; }
	.more { min-height: 44px; font-size: 15px; text-decoration: underline; }
	.auto { margin-top: 14px; }
	.grow { flex: 1; min-width: 0; overflow-wrap: anywhere; }
	.search { padding: 16px 18px; border-top: 1px solid var(--mid); }
	.search input { margin-top: 6px; }
	.list { max-height: 500px; overflow: auto; border-top: 1px solid var(--mid); }
	.item { display: flex; border-bottom: 1px solid var(--mid); }
	.item.on { background: #1c2a1a; box-shadow: inset 4px 0 #4caf50; }
	.choice { flex: 1; min-width: 0; display: flex; gap: 12px; align-items: center; padding: 10px 8px 10px 18px; }
	.text { display: grid; min-width: 0; overflow-wrap: anywhere; }
	.same { display: flex; gap: 6px; align-items: center; font-size: 14px; }
	.same svg { flex: none; }
	.choice .text { flex: 1; }
	.clip .choice { padding-left: 64px; min-height: 56px; }
	.chevron { flex: none; margin-right: 10px; }
	.chevron.open { transform: rotate(180deg); }
	.song { align-items: center; gap: 12px; padding: 12px 18px; }
	.missing { display: flex; flex-direction: column; gap: 14px; padding: 16px 18px 18px; border-top: 1px solid var(--mid); }

	@media (max-width: 759.98px) {
		aside { order: -1; }
		.grid { grid-template-columns: minmax(0, 1fr); }
		.day { min-height: 84px; }
		.list { max-height: 300px; }
	}
</style>
