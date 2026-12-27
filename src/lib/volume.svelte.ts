const KEY = 'zimmerdle:volume';

class Volume {
	/** Slider position, 0 to 1. */
	level = $state(0.7);
	muted = $state(false);
	/** What to set on an audio element. Squared, because loudness isn't heard linearly. */
	gain = $derived(this.muted ? 0 : this.level ** 2);

	load() {
		try {
			const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
			if (saved?.level >= 0 && saved.level <= 1) [this.level, this.muted] = [saved.level, !!saved.muted];
		} catch { /* storage blocked or unreadable: keep the default */ }
	}
	set(level: number, muted = false) {
		[this.level, this.muted] = [level, muted];
		try { localStorage.setItem(KEY, JSON.stringify({ level, muted })); } catch { /* not saved */ }
	}
}
export const volume = new Volume();

/** Keep an <audio> element at the shared volume: <audio {@attach followVolume}> */
export function followVolume(audio: HTMLMediaElement) {
	audio.volume = volume.gain;
	audio.muted = volume.gain === 0; // iPhones ignore volume, but not this
}
