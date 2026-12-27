/** The one audio element that previews finished clips, so two never play at once. */
class Player {
	el: HTMLAudioElement | undefined;
	playing = $state<number | null>(null);

	toggle(clip: { id: number; file: string }) {
		if (!this.el) return;
		if (this.playing === clip.id) { this.stop(); return; }
		this.el.src = `/clips/${clip.file}`;
		this.playing = clip.id;
		this.el.play().catch(() => { if (this.playing === clip.id) this.playing = null; });
	}
	stop() { this.el?.pause(); this.playing = null; }
}
export const player = new Player();
