<script lang="ts">
	import { shareText, type Guess } from '#lib/game.ts';

	let { date, guesses, main = false }: { date: string; guesses: Guess[]; /** The main button where it's shown. */ main?: boolean } = $props();
	let copied = $state('');

	async function share(e: MouseEvent) {
		const button = e.currentTarget as HTMLElement;
		const text = shareText(guesses, date);
		const ok = await navigator.clipboard?.writeText(text).then(() => true, () => false) || copyOldWay(text, button.parentElement!);
		copied = ok ? 'Copied' : 'Couldn’t copy';
		setTimeout(() => (copied = ''), 2000);
	}
	/** The clipboard isn't available on plain http, such as a home network address. */
	function copyOldWay(text: string, near: HTMLElement) {
		const focused = document.activeElement as HTMLElement | null;
		const area = Object.assign(document.createElement('textarea'), { value: text });
		area.style.cssText = 'position: fixed; opacity: 0';
		near.append(area); // inside an open dialog, only its own contents can be selected
		area.select();
		const ok = document.execCommand('copy');
		area.remove();
		focused?.focus();
		return ok;
	}
</script>

<button class={['b share', { go: main }]} onclick={share}><span aria-live="polite">{copied || 'Share'}</span></button>

<style>
	.share { min-width: 84px; }
</style>
