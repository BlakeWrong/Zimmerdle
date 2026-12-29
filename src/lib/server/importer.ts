import { db, musicDir, tmdbKey } from './app';
import { scanLibrary } from './audio';
import { findFranchises } from './franchises';
import { downloadedFiles, type Requested } from './songrequest';
import { takeVersions } from './versions';
import { matchWanted } from './wanted';

const EVERY_MS = Number(process.env.IMPORT_EVERY_SECONDS ?? 60) * 1000;
type Result = Awaited<ReturnType<typeof scanLibrary>> & { matched: { title: string; movie: string }[] };
let running: Promise<Result> | null = null;

/** Scan the music folder and match new songs to the wanted list. Calls that overlap share one run. */
export function importMusic(settleMs = 0): Promise<Result> {
	running ??= (async () => {
		const scan = await scanLibrary(db, musicDir, settleMs);
		await takeVersions(db);
		const open = db.prepare('SELECT id, title, import_id, import_line, job_id FROM wanted WHERE track_id IS NULL AND (import_id IS NOT NULL OR job_id IS NOT NULL)').all() as Requested[];
		const matched = matchWanted(db, await downloadedFiles(open));
		if (matched.length) void notify('Songs ready to clip', matched);
		return { ...scan, matched };
	})().finally(() => (running = null));
	return running;
}

/** Like importMusic, but guaranteed to start after this call, so it sees a file just written. */
export async function importFresh(): Promise<Result> {
	await running?.catch(() => {});
	return importMusic();
}

export async function notify(title: string, songs: { title: string; movie: string; url?: string | null }[]) {
	const url = process.env.NTFY_URL;
	if (!url) return;
	const body = songs.slice(0, 20).map((s) => `${s.title} (${s.movie})${s.url ? ` ${s.url}` : ''}`).join('\n') + (songs.length > 20 ? `\nand ${songs.length - 20} more` : '');
	await fetch(url, { method: 'POST', headers: { Title: `Zimmerdle: ${title}` }, body, signal: AbortSignal.timeout(8000) })
		.catch((e) => console.error('ntfy failed:', e.message));
}

const state = globalThis as { zimmerdleImporter?: ReturnType<typeof setTimeout> };

export function startImporter() {
	clearTimeout(state.zimmerdleImporter); // a dev-server reload runs this again
	let lastError = '';
	const tick = async () => {
		try { await importMusic(15_000); lastError = ''; }
		catch (e) {
			const message = (e as Error).message;
			if (message !== lastError) console.error('music import failed:', message);
			lastError = message;
		}
		await findFranchises(db, tmdbKey).catch((e) => console.error('franchise lookup failed:', e.message)); // the rest wait for the next round
		state.zimmerdleImporter = setTimeout(tick, EVERY_MS);
		state.zimmerdleImporter.unref();
	};
	state.zimmerdleImporter = setTimeout(tick, 2000);
	state.zimmerdleImporter.unref();
}
