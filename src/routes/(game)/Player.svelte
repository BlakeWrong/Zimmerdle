<script lang="ts">
	import { FULL, STEPS } from '#lib/game.ts';
	import VolumeSlider from '#lib/VolumeSlider.svelte';
	import { followVolume } from '#lib/volume.svelte.ts';

	let { src, limit }: { src: string; /** Seconds unlocked so far. */ limit: number } = $props();

	let audio: HTMLAudioElement;
	let playing = $state(false);
	let loop = $state(false);
	let time = $state(0);
	let duration = $state(FULL);
	let failed = $state(false);
	/** Clips can be shorter than the full 30 seconds. */
	const end = $derived(Math.min(limit, duration));

	/** Play from the start, if the browser allows it without a tap. */
	export function restart() { seek(0); audio.play().catch(() => {}); }
	export function stop() { audio.pause(); seek(0); }

	// timeupdate only fires about 4 times a second, too coarse for a 2 second limit.
	$effect(() => {
		if (!playing) return;
		let frame = requestAnimationFrame(function tick() { check(); frame = requestAnimationFrame(tick); });
		return () => cancelAnimationFrame(frame);
	});
	function check() {
		if (audio.paused) return;
		time = audio.currentTime;
		if (time >= end) finish();
	}
	function finish() {
		seek(0);
		if (loop) audio.play().catch(() => {});
		else audio.pause();
	}
	function seek(to: number) {
		time = Math.max(0, Math.min(end - 0.05, to));
		audio.currentTime = time;
	}
	function toggle() {
		failed = false;
		if (playing) audio.pause();
		else audio.play().catch((e) => { if (e.name !== 'AbortError') failed = true; });
	}
	const clock = (s: number) => `0:${String(Math.floor(s + 0.001)).padStart(2, '0')}`;
</script>

<section aria-label="Player">
	<!-- timeupdate still fires in a background tab, where animation frames stop -->
	<audio bind:this={audio} {@attach followVolume} {src} preload="auto" onplay={() => (playing = true)} onpause={() => (playing = false)}
		ontimeupdate={check} onended={finish} ondurationchange={() => { if (Number.isFinite(audio.duration)) duration = audio.duration; }}></audio>

	<div class="bar">
		<div class="steps" aria-hidden="true">{#each STEPS as step, i (step)}<span class={{ open: step <= limit }} style:flex-grow={step - (STEPS[i - 1] ?? 0)}></span>{/each}</div>
		<div class="done" aria-hidden="true" style:width="{(time / FULL) * 100}%"></div>
		<!-- Over the green, so the sections stay visible; dark there because gray would blend in -->
		{#each STEPS.slice(0, -1) as step (step)}<div class={['divider', { passed: time >= step }]} aria-hidden="true" style:left="{(step / FULL) * 100}%"></div>{/each}
		<div class="head" aria-hidden="true" style:left="{(time / FULL) * 100}%"></div>
		<input type="range" min="0" max={FULL} step="0.1" value={time} aria-label="Position in the clip" aria-valuetext="{clock(time)} of {clock(Math.round(end))}"
			oninput={(e) => { seek(e.currentTarget.valueAsNumber); e.currentTarget.value = String(time); }} />
	</div>
	<div class="times"><span>{clock(time)}</span><span>{clock(Math.round(end))}</span></div>

	<div class="controls">
		<div class="volume"><VolumeSlider /></div>
		<div class="middle">
			<button class="i" disabled={time <= 0} aria-label="Back 5 seconds" title="Back 5 seconds" onclick={() => seek(time - 5)}>
				<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.5" aria-hidden="true"><path d="M12 4.5a8.2 8.2 0 1 1-7.9 6M12.6 1.5L9.3 4.5l3.3 3" /><text x="12" y="16">5</text></svg>
			</button>
			<button class="play" aria-label={playing ? 'Pause' : 'Play'} onclick={toggle}>
				<svg width="30" height="30" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d={playing ? 'M6 4h4.5v16H6zM13.5 4H18v16h-4.5z' : 'M7 3.5v17L20.5 12z'} /></svg>
			</button>
			<button class="i" disabled={time + 5 >= end} aria-label="Forward 5 seconds" title="Forward 5 seconds" onclick={() => seek(time + 5)}>
				<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.5" aria-hidden="true"><path d="M12 4.5a8.2 8.2 0 1 0 7.9 6M11.4 1.5l3.3 3-3.3 3" /><text x="12" y="16">5</text></svg>
			</button>
		</div>
		<div class="repeat">
			<button class={['i', { on: loop }]} aria-pressed={loop} aria-label="Repeat" title="Repeat is {loop ? 'on' : 'off'}" onclick={() => (loop = !loop)}>
				<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 11V9a3 3 0 0 1 3-3h12M16 2.5L19.5 6 16 9.5M20 13v2a3 3 0 0 1-3 3H5M8 14.5L4.5 18 8 21.5" /></svg>
				<span>Repeat {loop ? 'on' : 'off'}</span>
			</button>
		</div>
	</div>
	{#if failed}<p role="alert">The clip couldn’t be played. Reload and try again.</p>{/if}
</section>

<style>
	section { display: flex; flex-direction: column; gap: 6px; }
	.bar { position: relative; height: 16px; }
	.bar:focus-within:has(:focus-visible) { outline: 2px solid #fff; outline-offset: 3px; }
	.bar > div { position: absolute; }
	.steps { inset: 0; display: flex; border: 1px solid var(--line); }
	.steps span { flex: 1 0 0; }
	.steps .open { background: var(--mid); }
	.done { inset: 1px auto 1px 1px; background: #4caf50; }
	.divider { inset-block: 1px; width: 1px; background: var(--line); }
	.divider.passed { width: 2px; background: var(--bg); }
	.head { top: -4px; bottom: -4px; width: 4px; background: #fff; }
	.bar input { position: absolute; left: 0; top: -14px; width: 100%; height: 44px; padding: 0; margin: 0; opacity: 0; cursor: pointer; }
	.times { display: flex; justify-content: space-between; font-size: 15px; font-variant-numeric: tabular-nums; color: var(--dim); }
	.controls { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; }
	.middle { display: flex; align-items: center; gap: 12px; }
	.play { width: 68px; height: 68px; padding: 0; display: grid; place-items: center; border-radius: 50%; border: 2px solid #fff; }
	.play:hover { background: #2a2a2a; }
	text { font-size: 8.5px; font-weight: 700; text-anchor: middle; fill: #fff; stroke: none; }
	.volume { margin-left: -12px; }
	.volume :global(button) { width: 48px; height: 48px; padding: 0; place-items: center; }
	.volume :global(button:hover) { background: #2a2a2a; }
	.volume :global(svg) { width: 26px; height: 26px; }
	.volume :global(input) { width: 120px; }
	.repeat { display: flex; justify-content: flex-end; margin-right: -12px; }
	.repeat button { display: flex; align-items: center; justify-content: center; gap: 8px; width: auto; min-width: 48px; padding: 0 12px; color: var(--dim); }
	.repeat .on { color: #8fd97b; }
	.repeat span { font-size: 15px; white-space: nowrap; }
	@media (max-width: 559.98px) { .repeat span, .volume :global(input) { display: none; } }
</style>
