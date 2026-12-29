<script lang="ts">
	import type { Movie } from '#lib/server/movies.ts';
	import AlsoIn from './AlsoIn.svelte';
	import ChangeVersion from './ChangeVersion.svelte';
	import ClipEditor from './ClipEditor.svelte';
	import { clock, range, usage, type AdminClip } from './clips.ts';
	import Franchises from './Franchises.svelte';
	import PlayButton from './PlayButton.svelte';
	import type { PageData } from './$types';

	let { data, track, start, day, busy, onback, onsaved, ontoggle, ondelete, onadd, onremove, onmain, onreject, onchanged, onattach, onunrequest, onfranchise }: {
		data: PageData; track: PageData['tracks'][number]; day: string | null; busy: boolean;
		/** The clip to open first. */
		start: number | null;
		onback: () => void;
		onsaved: (clipId: number, day: string | null) => Promise<void>;
		ontoggle: (c: AdminClip) => void;
		ondelete: (c: AdminClip) => Promise<void>;
		onadd: (m: Movie) => Promise<void>;
		onremove: (m: Movie) => Promise<void>;
		onmain: (m: Movie, previous: Movie | null) => Promise<boolean>;
		onreject: (m: Movie) => Promise<boolean>;
		onchanged: (text: string) => Promise<void>;
		onattach: (files: FileList | null) => void;
		/** Drops the requests that brought this song in. */
		onunrequest: (ids: number[]) => Promise<void>;
		/** Changes a franchise or the song's choice of them. The answer, or null if it failed. */
		onfranchise: (method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', body: Record<string, unknown>, done?: string) => Promise<{ id?: number } | null>;
	} = $props();

	// svelte-ignore state_referenced_locally
	let editing = $state<number | null>(data.clips.some((c) => c.id === start && c.track_id === track.id) ? start : null); // null while making a new clip
	let deleting = $state<number | null>(null);
	let removing = $state(false);
	/** Its rows in the Requests list; there are none once it has a clip. */
	const requests = $derived(data.requests.filter((r) => r.track_id === track.id));
	const clips = $derived(data.clips.filter((c) => c.track_id === track.id));
	const clip = $derived.by(() => {
		const c = clips.find((c) => c.id === editing);
		return c ? { ...c, movie: movieOf(c) } : null;
	});
	/** The movie on the clip being edited, or on the new one. */
	// svelte-ignore state_referenced_locally
	let movie = $state.raw(clip?.movie ?? usual());
	const others = $derived(track.also.filter((m) => m.id !== movie?.id));
	function movieOf(c: AdminClip): Movie { return { id: c.movie_id, title: c.movie, year: c.year, poster_path: c.poster_path }; }
	function usual() { return track.movie ?? (clips[0] ? movieOf(clips[0]) : null); }
	const upcoming = (c: AdminClip) => data.schedule.filter((s) => s.clip_id === c.id && s.date >= data.today).length;
	/** Its day is in the archive, or will be tonight. */
	const played = (c: AdminClip) => data.schedule.some((s) => s.clip_id === c.id && s.date <= data.today);
	function edit(id: number | null) {
		editing = id;
		movie = clip?.movie ?? usual();
		scrollTo({ top: 0, behavior: 'smooth' });
	}
	async function remove(c: AdminClip) {
		if (deleting !== c.id) { deleting = c.id; return; }
		deleting = null;
		await ondelete(c);
	}
</script>

<div class="page">
	<div>
		<button class="n back" onclick={onback}>Back to schedule</button>
		<div class="top">
			<h1>{track.title}</h1>
			{#if requests.length}
				<button class={['b remove', { danger: removing }]} disabled={busy} aria-label="{removing ? 'Confirm removing' : 'Remove'} {track.title}" onblur={() => (removing = false)}
					onclick={() => { if (removing) void onunrequest(requests.map((r) => r.id)); removing = !removing; }}>{removing ? 'Confirm' : 'Remove'}</button>
			{/if}
		</div>
		{#if removing}<p class="small effect" role="status">Takes it off your requests. The file stays in your library.</p>{/if}
		<p class="dim">Your file, which players never see: {[`“${track.file.title}”`, track.file.artist, track.album && `from the album “${track.album}”`, clock(track.duration)].filter(Boolean).join(', ')}</p>
		<div class="version"><ChangeVersion {track} clips={clips.length} {busy} {onchanged} {onattach} /></div>
	</div>

	{#if track.missing}
		<p class="warn">This song’s file is gone from your music folder, so its clips can’t be changed. {clips.length ? 'The ones below still play. ' : ''}Change the version to give it a new file.</p>
	{:else}
		{#key `${clip?.id} ${track.file_id}`}
			<ClipEditor {track} {clip} {day} bind:movie {others} onsaved={async (id, forDay) => { await onsaved(id, forDay); if (!forDay) editing = id; }} />
		{/key}
	{/if}

	<AlsoIn trackId={track.id} movies={others} main={movie} clips={clips.length} {busy} {onadd} {onremove} {onreject}
		onmain={async (m) => { if (await onmain(m, movie)) movie = m; }} />

	{#if data.franchises}
		<Franchises trackId={track.id} {...data.franchises} answers={[...(movie ? [movie] : []), ...others]} {busy} onchange={onfranchise} {onadd} />
	{/if}

	{#if clips.length}
		<div>
			<div class="bar"><h2>Clips from this song</h2>{#if clip}<button class="b" onclick={() => edit(null)}>New clip</button>{/if}</div>
			<div class="scroll">
				<table>
					<thead><tr><th style="width: 30%">Clip</th><th style="width: 15%">Time</th><th style="width: 20%">Played</th><th style="width: 35%"><span class="hidden">Actions</span></th></tr></thead>
					<tbody>
						{#each clips as c (c.id)}
							{const name = $derived(c.name || 'Unnamed clip')}
							{const ahead = $derived(upcoming(c))}
							<tr class={{ off: !c.enabled }}>
								<td>{name}{#if c.id === editing}<div class="small ok">Editing now</div>{/if}{#if c.outdated}<div class="small warn">Still the old version</div>{/if}</td>
								<td>{range(c)}</td>
								<td class="dim">{c.enabled ? usage(c, data.schedule, data.today) : 'Disabled'}</td>
								<td>
									<div class="actions">
										<PlayButton clip={c} {name} />
										{#if !track.missing}<button class="b" onclick={() => edit(c.id)}>Edit</button>{/if}
										<button class="b" disabled={busy} onclick={() => ontoggle(c)}>{c.enabled ? 'Disable' : 'Enable'}</button>
										{#if !played(c)}<button class="b danger" disabled={busy} aria-label="{deleting === c.id ? 'Confirm deleting' : 'Delete'} {name}" onblur={() => { if (deleting === c.id) deleting = null; }} onclick={() => remove(c)}>{deleting === c.id ? 'Confirm' : 'Delete'}</button>{/if}
									</div>
									{#if deleting === c.id && ahead}<p class="small effect" role="status">{ahead === 1 ? 'The day it’s scheduled for goes' : `The ${ahead} days it’s scheduled for go`} back to autopilot.</p>{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			{#if clips.some(played)}<p class="small note">Clips that have played can’t be deleted, because the archive uses them. Past days keep the cut and movies they had, even if you change the clip.</p>{/if}
		</div>
	{/if}
</div>

<style>
	.page { display: flex; flex-direction: column; gap: 24px; max-width: 1100px; }
	.version { margin-top: 12px; }
	.back { min-height: 44px; text-decoration: underline; }
	.top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
	.remove { min-width: 86px; }
	h1 { flex: 1; min-width: 0; overflow-wrap: anywhere; margin-top: 4px; font-size: 28px; line-height: 1.2; }
	.bar { display: flex; justify-content: space-between; align-items: center; min-height: 44px; margin: 8px 0 14px; }
	table { min-width: 760px; }
	.off { color: #9a9a9a; }
	.actions { display: flex; gap: 8px; justify-content: flex-end; }
	.effect { margin-top: 6px; text-align: right; }
	.note { margin-top: 12px; }
	.hidden { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }
</style>
