const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^the /, '');

/**
 * Everyone in a credit, in order: "A & B feat. C". The whole credit comes first, since "&" can be part of a name.
 * Files can list a dozen players in any order, so the best-known one isn't always at the front.
 */
export function artistNames(credit: string | null | undefined): string[] {
	if (!credit?.trim()) return [];
	const parts = credit.split(/\s*[;,&/]\s*|\s+(?:feat|ft|featuring)\b\.?\s*/i).map((s) => s.trim());
	return [...new Set([credit.trim(), ...parts])].filter((s) => plain(s) && plain(s) !== 'various artists');
}

/** Whether two credits share anyone. One name may be a longer form of the other: "Max Richter", "Max Richter Orchestra". */
export function shareArtist(a: string | null, b: string | null): boolean {
	const [x, y] = [artistNames(a), artistNames(b)].map((names) => names.map((n) => `${plain(n)} `));
	return x.some((m) => y.some((n) => m.startsWith(n) || n.startsWith(m)));
}
