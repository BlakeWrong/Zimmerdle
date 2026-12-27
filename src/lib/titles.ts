/** Lowercase, and drop accents and punctuation. */
const plain = (s: string) =>
	s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const unbracketed = (s: string) => s.replace(/\s*[([][^)\]]*[)\]]/g, ' ').trim();

/** Like plain, and drop bracketed extras like "(From ...)". */
export const normalize = (s: string) => plain(unbracketed(s)) || plain(s);

const GENERIC = /^(the )?(main (title|titles|theme|title theme)|(end|closing|opening) (title|titles|credits|theme)|theme|love theme|opening|overture|prologue|epilogue|finale|the end|suite|intro|introduction|title)( (suite|theme|song))?$/;
/** "Main Title from Jaws" and "Main Title (Theme from Jaws)" are both a "main title". */
export const baseTitle = (title: string) => normalize(title).replace(/(?<=.) (theme )?from .+$/, '');
/** Many movies have a piece by this name, so the title and artist can't tell which movie's it is. */
export const isGeneric = (title: string) => GENERIC.test(baseTitle(title));

/** A generic title with its movie, to search by. No brackets: downloaders ignore those when looking for copies. */
export function withMovie(title: string, movie: string): string {
	const base = unbracketed(title) || title;
	return namesMovie(base, movie) ? base : `${base} from ${movie}`;
}

/** Whether some text has a movie's name in it, or the part after its colon. */
export function namesMovie(text: string, movie: string): boolean {
	const subtitle = plain(movie.split(/:\s/).slice(1).join(' '));
	const names = [plain(movie).replace(/^the /, ''), ...(subtitle.includes(' ') ? [subtitle] : [])].filter(Boolean);
	return names.some((n) => ` ${plain(text)} `.includes(` ${n} `));
}
/** Whether a file says it's from some movie: 'Main Title (From "Jaws")', or an album called "Jaws (Soundtrack)". */
export const claimsMovie = (title: string, album: string | null) =>
	/\bfrom\s+\S/i.test(title) || /soundtrack|motion picture|\bscore\b/i.test(album ?? '');

const OTHER_VERSION = /\b(karaoke|covers?|cover version|tribute|remix(es)?|made famous|in the style of|originally performed|theremin|lullaby|8 bit|music box|live)\b/;
/** Whether the file downloaded for a song looks like that song: a longer or shorter form of its title, and not a cover or remix. */
export function looksLike(file: { title: string; album: string | null; duration: number | null }, title: string): boolean {
	const [a, b] = [file.title, title].map((t) => ` ${plain(t).replace(/^the /, '')} `);
	const version = `${plain(file.title)} / ${plain(file.album ?? '')}`.match(OTHER_VERSION);
	return (a.includes(b) || b.includes(a)) && !(version && !b.includes(` ${version[0]} `)) && (file.duration ?? 0) < 15 * 60;
}
