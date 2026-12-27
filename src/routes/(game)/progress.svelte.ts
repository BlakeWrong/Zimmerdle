import { getContext, setContext } from 'svelte';
import { readHistory, saveKey, type Saved } from '#lib/game.ts';

// Storage can be blocked, for example in some private windows. The game still works then.
export function stored<T>(use: (s: Storage) => T): T | null {
	try { return use(localStorage); } catch { return null; }
}

/** What the game's pages share: every day's result in this browser, and which pop-up is open. */
export class Progress {
	/** Set once results have been read, which only the browser can do. */
	ready = $state(false);
	history = $state.raw(new Map<string, Saved>());
	modal = $state<'' | 'about' | 'stats' | 'help'>('');
	/** Milliseconds until the next song */
	left = $state(0);
	nextAt = 0;
	/** Goes up when everything is erased, so the game on screen starts over too. */
	erased = $state(0);

	read() {
		this.history = stored(readHistory) ?? this.history;
		this.ready = true;
	}
	save(date: string, saved: Saved) {
		this.history = new Map(this.history).set(date, saved);
		if (stored((s) => { s.setItem(saveKey(date), JSON.stringify(saved)); return true; })) this.read();
	}
	remove(date: string) {
		this.history = new Map([...this.history].filter(([d]) => d !== date));
		stored((s) => s.removeItem(saveKey(date)));
	}
	/** Forgets every day. Settings such as the volume stay. False when the browser wouldn't. */
	eraseAll(): boolean {
		const ok = stored((s) => { for (const date of readHistory(s).keys()) s.removeItem(saveKey(date)); return true; });
		if (!ok && stored((s) => readHistory(s).size)) return false;
		this.history = new Map();
		this.erased++;
		return true;
	}
	countFrom(ms: number) {
		this.nextAt = Date.now() + ms;
		this.left = ms;
	}
}
const KEY = Symbol('progress');
export const setProgress = () => setContext(KEY, new Progress());
export const getProgress = () => getContext<Progress>(KEY);
