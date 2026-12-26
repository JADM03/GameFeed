/**
 * Hate speech and abuse only, in Spanish and English: ordinary swearing stays. Whole words, so «computadora» is fine.
 * Words with a harmless meaning («retrasado», «zorra») are left out or only count inside a phrase.
 */
const WORDS = new Set((
  'maricon maricones bollera bolleras travelo travelos sudaca sudacas negrata negratas subnormal subnormales mongolo mongolos '
  + 'mongolito hijoputa hijoputas hijodeputa joputa hdp matate suicidate violarte violarla '
  + 'nigger niggers nigga niggas faggot faggots fag fags tranny trannies retard retards retarded kike kikes spic spics gook gooks '
  + 'cunt cunts whore whores slut sluts kys'
).split(' '));

const PHRASES = [
  'hijo de puta', 'hija de puta', 'hijos de puta', 'hijas de puta', 'tu puta madre', 'eres una puta', 'eres una zorra',
  'retrasado mental', 'retrasada mental', 'negro de mierda', 'negra de mierda', 'moro de mierda', 'mora de mierda',
  'gitano de mierda', 'gitana de mierda', 'ojala te mueras', 'kill yourself', 'kill urself',
].map((p) => p.split(' '));

/** Only refused in a name, where there is no sentence to tell how they are meant. */
const NAME_WORDS = new Set(['puta', 'putas', 'puto', 'putos', 'zorra', 'rape', 'rapist', 'violador']);
/** Long enough not to be part of an ordinary word. */
const INSIDE_MIN = 6;

const MASK = '••••';
/** Runs of anything but spaces and punctuation («@» and «$» stand for letters). */
const TOKEN = /[^\s.,;:()"'«»“”‘’¡!¿?\-/\\*_[\]{}<>|~…]+/g;
const LOOKALIKES: Record<string, string> = { '4': 'a', '@': 'a', '3': 'e', '1': 'i', '0': 'o', '5': 's', $: 's', '7': 't' };

/** Lowercase, without accents, with the digits used as letters turned back and without the signs around it. */
function plain(token: string): string {
  const s = token.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^[^a-z]+$/, '');
  return s.replace(/^\d+|\d+$/g, '').replace(/[431057@$]/g, (c) => LOOKALIKES[c]).replace(/[^a-z]/g, '');
}

/** The word as written, and with its stretched letters («maricoooon») cut to one and to two. */
function has(words: Set<string>, word: string): boolean {
  return words.has(word) || words.has(word.replace(/(.)\1{2,}/g, '$1')) || words.has(word.replace(/(.)\1{2,}/g, '$1$1'));
}

/** The text with each of those words covered; everything else stays as it was. */
export function maskText(text: string): string {
  const words = (text.match(TOKEN) ?? []).map(plain);
  const covered = words.map((w) => has(WORDS, w));
  for (const phrase of PHRASES) {
    for (let i = 0; i + phrase.length <= words.length; i += 1) {
      if (phrase.every((p, k) => words[i + k] === p)) phrase.forEach((_, k) => { covered[i + k] = true; });
    }
  }
  if (!covered.includes(true)) return text;
  let i = -1;
  return text.replace(TOKEN, (token) => { i += 1; return covered[i] ? MASK : token; });
}

/** For new usernames (a-z, 0-9 and _). */
export function isOffensiveName(name: string): boolean {
  const parts = name.split('_').map(plain);
  if (parts.some((p) => has(WORDS, p) || has(NAME_WORDS, p))) return true;
  const whole = parts.join('');
  return [...WORDS].some((w) => w.length >= INSIDE_MIN && whole.includes(w));
}
