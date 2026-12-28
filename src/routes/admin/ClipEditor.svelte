<script lang="ts">
	import { onMount, tick } from 'svelte';
	import WaveSurfer from 'wavesurfer.js';
	import RegionsPlugin, { type Region } from 'wavesurfer.js/dist/plugins/regions.esm.js';
	import MovieSearch from '#lib/MovieSearch.svelte';
	import { volume } from '#lib/volume.svelte.ts';
	import type { Movie } from '#lib/server/movies.ts';
	import { clock, weekdayDate } from './clips.ts';
	import { player } from './player.svelte.ts';
	import Poster from './Poster.svelte';

	let { track, clip, day, movie = $bindable(), others, onsaved }: {
		track: { id: number; title: string; artist: string | null; duration: number; guess: string };
		clip: { id: number; name: string; start_s: number; end_s: number; outdated: number | null; movie: Movie } | null;
		movie: Movie | null;
		/** The song's other movies. */
		others: Movie[];
		/** The day this clip is being made for, if any. */
		day: string | null;
		onsaved: (clipId: number, day: string | null) => void | Promise<void>;
	} = $props();

	const MIN = 5;
	const MAX = 30;
	let wave: HTMLDivElement;
	let search = $state<MovieSearch>();
	let wavesurfer = $state.raw<WaveSurfer>();
	let region = $state.raw<Region>();
	let previous = $state.raw<Movie | null>(null);
	// The parent re-creates this component per clip, so reading the initial value is intended.
	// svelte-ignore state_referenced_locally
	let query = $state(movie ? '' : track.guess);
	// svelte-ignore state_referenced_locally
	let name = $state(clip?.name ?? '');
	// svelte-ignore state_referenced_locally
	let title = $state(track.title);
	// svelte-ignore state_referenced_locally
	let artist = $state(track.artist ?? '');
	// svelte-ignore state_referenced_locally
	let length = $state(track.duration);
	let start = $state(0);
	let end = $state(0);
	let ready = $state(false);
	let playing = $state(false);
	/** What's playing, or was last: the clip alone, or the song. */
	let mode = $state<'clip' | 'song'>('clip');
	/** Where the song was left, so hearing the clip in between doesn't lose the place. */
	let place = $state(0);
	let saving = $state(false);
	let message = $state('');

	// Allow for rounding in the audio and in the number boxes.
	const problem = $derived.by(() => {
		const long = end - start;
		if (!ready) return '';
		if (long > MAX + 0.01) return `Clips can be ${MAX} seconds at most. Shorten this one by ${(long - MAX).toFixed(1)}.`;
		if (long < MIN - 0.01) return `Clips need to be at least ${MIN} seconds. Move the end later or the start earlier.`;
		return end > length + 0.05 ? `The song ends at ${length.toFixed(1)} seconds.` : '';
	});
	const main = $derived(others.length > 0);
	const cannotSave = $derived(!movie || !title.trim() || !ready || !!problem || saving);

	const pause = () => wavesurfer?.pause();
	$effect(() => wavesurfer?.setVolume(volume.gain));
	$effect(() => { if (player.playing !== null) wavesurfer?.pause(); });

	onMount(() => {
		const regions = RegionsPlugin.create();
		const ws = WaveSurfer.create({
			container: wave, url: `/admin/api/audio/${track.id}`, height: 170,
			waveColor: '#888', progressColor: '#fff', cursorColor: '#fff', plugins: [regions]
		});
		wavesurfer = ws;
		ws.on('ready', (seconds) => {
			length = seconds;
			// Another version of the song can be too short for the clip's times.
			const kept = clip && clip.start_s <= seconds - MIN ? clip : null;
			const from = kept?.start_s ?? loudestStart(ws.getDecodedData(), seconds);
			region = regions.addRegion({ start: from, end: Math.min(seconds, kept?.end_s ?? from + MAX), minLength: MIN, maxLength: MAX, color: 'rgba(76, 175, 80, .45)' });
			({ start, end } = region);
			ready = true;
		});
		ws.on('play', () => { playing = true; player.take(pause); });
		ws.on('pause', () => (playing = false));
		ws.on('timeupdate', (t) => { if (mode === 'song') place = t; });
		ws.on('finish', () => (place = 0));
		ws.on('interaction', jump);
		// Clicks on the block don't reach the waveform.
		regions.on('region-clicked', (_, e) => {
			const { left, width } = ws.getWrapper().getBoundingClientRect();
			const to = ((e.clientX - left) / width) * length;
			ws.setTime(to);
			jump(to);
		});
		ws.on('error', () => (message = "This file couldn't be played in the browser."));
		regions.on('region-update', (r) => ({ start, end } = r));
		regions.on('region-updated', (r) => ({ start, end } = r));
		if (query) search?.search(0);
		return () => ws.destroy();
	});

	/** Suggest the 30 seconds with the most energy, which is usually the main theme. */
	function loudestStart(audio: AudioBuffer | null, duration: number) {
		if (!audio || duration <= 30) return 0;
		const data = audio.getChannelData(0);
		const seconds = Math.floor(duration);
		const energy = Array.from({ length: seconds }, (_, s) => {
			let sum = 0;
			for (let i = s * audio.sampleRate; i < (s + 1) * audio.sampleRate; i += 50) sum += (data[i] ?? 0) ** 2;
			return sum;
		});
		let sum = energy.slice(0, 30).reduce((a, b) => a + b, 0);
		let best = sum;
		let from = 0;
		for (let s = 1; s + 30 <= seconds; s++) {
			sum += energy[s + 29] - energy[s - 1];
			if (sum > best * 1.001) [best, from] = [sum, s];
		}
		return from;
	}
	/** Typed times can pass through lengths that aren't allowed; the block follows once they are. */
	function type(which: 'start' | 'end', value: number) {
		if (!region || !Number.isFinite(value)) return;
		value = Math.max(0, Math.min(length, value));
		if (which === 'start') start = value;
		else end = value;
		if (!problem) region.setOptions({ start, end });
	}
	function playClip() {
		if (playing && mode === 'clip') { pause(); return; }
		player.stop();
		mode = 'clip';
		region?.play(true);
	}
	function playSong() {
		if (playing && mode === 'song') pause();
		else playFrom(place);
	}
	function playFrom(time: number) {
		player.stop();
		const go = () => { mode = 'song'; wavesurfer?.setTime(time); void wavesurfer?.play(); };
		if (!playing) { go(); return; }
		// The clip's stopping point is only forgotten once it has paused.
		wavesurfer?.once('pause', go);
		pause();
	}
	/** The waveform was clicked. */
	function jump(time: number) {
		place = time;
		if (playing && mode === 'clip') playFrom(time);
		else mode = 'song';
	}
	async function change() {
		[previous, movie, query] = [movie, null, ''];
		await tick();
		search?.focus();
	}
	async function save(forDay: string | null) {
		saving = true;
		message = '';
		const res = await fetch('/admin/api/clips', {
			method: 'POST', headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ trackId: track.id, clipId: clip?.id, name, title, artist, movie, start, end })
		}).catch(() => null);
		const out = await res?.json().catch(() => null);
		if (res?.ok) await onsaved(out.id, forDay);
		else message = out?.message ?? "The clip couldn't be saved.";
		saving = false;
	}
</script>

{#if clip?.outdated}<p class="warn">This clip still plays the song’s old version. The same times can land on a different part of the new one, so play it, move the block if you need to, then save.</p>{/if}
<div>
	<div class="wave" bind:this={wave}></div>
	<div class="ends small"><span>0:00</span><span>{ready ? 'Click anywhere to jump there. Drag the green block to move it, or an edge to resize it.' : message ? '' : 'Loading the song…'}</span><span>{clock(length)}</span></div>
</div>
<div>
	<div class="times">
		<button class="b" onclick={playClip} disabled={!ready || !!problem}>{playing && mode === 'clip' ? 'Pause clip' : 'Play clip'}</button>
		<button class="b" onclick={playSong} disabled={!ready}>{playing && mode === 'song' ? 'Pause song' : 'Play song'}<span class="at small">{clock(place)}</span></button>
		<label>Start (seconds)<input class="f" type="number" step="0.5" min="0" disabled={!ready} value={start.toFixed(1)} onchange={(e) => type('start', e.currentTarget.valueAsNumber)} /></label>
		<label>End (seconds)<input class="f" type="number" step="0.5" min="0" disabled={!ready} value={end.toFixed(1)} onchange={(e) => type('end', e.currentTarget.valueAsNumber)} /></label>
		{#if ready}<div class="span">{clock(start)}–{clock(end)}, {(end - start).toFixed(1)} seconds</div>{/if}
	</div>
	<p class={['rule', problem ? 'bad' : 'dim']} aria-live="polite">{problem || `Clips are ${MIN} to ${MAX} seconds.`}</p>
</div>
<div class="fields">
	<label>Clip name<input class="f" maxlength="80" placeholder="e.g. Big organ buildup" bind:value={name} /><span class="small">Only you see this.</span></label>
	<div>
		{#if movie}
			<div class="label">{main ? 'Main movie' : 'Movie'}</div>
			<div class="picked">
				<Poster path={movie.poster_path} large />
				<div class="grow"><strong>{movie.title}</strong><div class="dim">{movie.year ?? ''}</div></div>
				<button class="b" onclick={change}>Change</button>
			</div>
			{#if main}<p class="small note">Set for each clip. It leads the final screen when nobody gets it.</p>{/if}
		{:else}
			<MovieSearch bind:this={search} bind:query label="Movie" onpick={(m) => (movie = m)} />
			{#if previous}<button class="b keep" onclick={() => (movie = previous)}>Keep {previous.title}</button>{/if}
		{/if}
	</div>
</div>
<section aria-label="What players see">
	<h2>What players see when the game ends</h2>
	<div class="fields">
		<div class="names">
			<label>Song title<input class="f" maxlength="200" bind:value={title} /></label>
			<label>Artist<input class="f" maxlength="200" bind:value={artist} /></label>
			<p class={['small', { bad: !title.trim() }]}>{title.trim() ? 'Used for every clip from this song, once you save.' : 'Players need to see a song title.'}</p>
		</div>
		<div class="result">
			<Poster path={movie?.poster_path ?? null} large />
			<div class="grow">
				<strong>{movie ? `${movie.title}${movie.year ? ` (${movie.year})` : ''}` : 'Pick a movie above'}</strong>
				<p class="dim">{title.trim()}{artist.trim() ? ` by ${artist.trim()}` : ''}</p>
				{#if main}<p class="small">Also in: {others.map((m) => m.title).join(', ')}</p>{/if}
			</div>
		</div>
	</div>
</section>
{#if message}<p class="bad" role="alert">{message}</p>{/if}
<div class="save">
	{#if day}<button class="b go" disabled={cannotSave} onclick={() => save(day)}>Save and play on {weekdayDate(day)}</button>{/if}
	<button class={['b', { go: !day }]} disabled={cannotSave} onclick={() => save(null)}>{saving ? 'Saving…' : day ? 'Save without scheduling' : clip ? 'Save changes' : 'Save clip'}</button>
</div>

<style>
	.wave { min-height: 170px; }
	/* wavesurfer sets these inline */
	.wave :global(::part(region-handle)) { width: 6px !important; background: #4caf50; border: 0 !important; border-radius: 0 !important; }
	.ends { display: flex; justify-content: space-between; gap: 12px; padding-top: 6px; text-align: center; }
	.times { display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: flex-end; }
	.at { min-width: 36px; margin-left: 8px; text-align: right; font-variant-numeric: tabular-nums; }
	.times input { width: 130px; }
	.span { min-height: 44px; display: flex; align-items: center; }
	.rule { margin-top: 12px; }
	.fields { display: flex; flex-wrap: wrap; gap: 20px; align-items: flex-start; }
	.fields > * { flex: 1 1 280px; min-width: 0; }
	.label { margin-bottom: 4px; }
	.picked { display: flex; gap: 12px; align-items: center; }
	.grow { flex: 1; min-width: 0; }
	.note { margin-top: 8px; }
	.keep { margin-top: 12px; }
	h2 { margin-bottom: 14px; }
	.names { display: flex; flex-direction: column; gap: 12px; }
	.result { display: flex; gap: 16px; align-items: center; padding: 16px; border: 1px solid #444; overflow-wrap: anywhere; }
	.result strong { font-size: 20px; }
	.result p { margin-top: 6px; }
	.save { display: flex; flex-wrap: wrap; gap: 12px; }
</style>
