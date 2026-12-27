<script lang="ts">
	import ClipEditor from './ClipEditor.svelte';
	import { range, usage, type AdminClip } from './clips.ts';
	import PlayButton from './PlayButton.svelte';
	import type { PageData } from './$types';

	let { data, track, day, busy, onback, onsaved, ontoggle, ondelete }: {
		data: PageData; track: PageData['tracks'][number]; day: string | null; busy: boolean;
		onback: () => void;
		onsaved: (clipId: number, day: string | null) => Promise<void>;
		ontoggle: (c: AdminClip) => void;
		ondelete: (c: AdminClip) => Promise<void>;
	} = $props();

	let editing = $state<number | null>(null); // null while making a new clip
	let deleting = $state<number | null>(null);
	const clips = $derived(data.clips.filter((c) => c.track_id === track.id));
	const clip = $derived.by(() => {
		const c = clips.find((c) => c.id === editing);
		return c ? { ...c, movie: { id: c.movie_id, title: c.movie, year: c.year, poster_path: c.poster_path } } : null;
	});
	const upcoming = (c: AdminClip) => data.schedule.filter((s) => s.clip_id === c.id && s.date >= data.today).length;
	function edit(id: number | null) {
		editing = id;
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
		<h1>{track.title}</h1>
		<p class="dim">{track.album ?? 'No album'}</p>
	</div>

	{#if track.missing}
		<p class="warn">This song’s file is gone from your music folder, so its clips can’t be changed. The ones below still play.</p>
	{:else}
		{#key clip?.id}
			<ClipEditor {track} {clip} {day} onsaved={async (id, forDay) => { await onsaved(id, forDay); if (!forDay) editing = id; }} />
		{/key}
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
								<td>{name}{#if c.id === editing}<div class="small ok">Editing now</div>{/if}</td>
								<td>{range(c)}</td>
								<td class="dim">{c.enabled ? usage(c, data.schedule, data.today) : 'Disabled'}</td>
								<td>
									<div class="actions">
										<PlayButton clip={c} {name} />
										{#if !track.missing}<button class="b" onclick={() => edit(c.id)}>Edit</button>{/if}
										<button class="b" disabled={busy} onclick={() => ontoggle(c)}>{c.enabled ? 'Disable' : 'Enable'}</button>
										<button class="b danger" disabled={busy} aria-label="{deleting === c.id ? 'Confirm deleting' : 'Delete'} {name}" onblur={() => { if (deleting === c.id) deleting = null; }} onclick={() => remove(c)}>{deleting === c.id ? 'Confirm' : 'Delete'}</button>
									</div>
									{#if deleting === c.id && ahead}<p class="small effect" role="status">{ahead === 1 ? 'The day it’s scheduled for goes' : `The ${ahead} days it’s scheduled for go`} back to autopilot.</p>{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</div>
	{/if}
</div>

<style>
	.page { display: flex; flex-direction: column; gap: 24px; max-width: 1100px; }
	.back { min-height: 44px; text-decoration: underline; }
	h1 { margin-top: 4px; font-size: 28px; line-height: 1.2; }
	.bar { display: flex; justify-content: space-between; align-items: center; min-height: 44px; margin: 8px 0 14px; }
	table { min-width: 760px; }
	.off { color: #9a9a9a; }
	.actions { display: flex; gap: 8px; justify-content: flex-end; }
	.effect { margin-top: 6px; text-align: right; }
	.hidden { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }
</style>
