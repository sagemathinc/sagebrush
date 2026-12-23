// Addresses in text (the page's, beside address.ts, which is the host's src/address.ts copied exactly): finding them in
// a message, as chips show them. Only an address whose place is known (Cloud, or a host this browser knows) is one; an
// unknown place stays plain text, never guessed.
import { CLOUD_PLACE, format, tryParse, type Address } from "./address";

export const CLOUD = CLOUD_PLACE;
/** The canonical text, without its lines (a file's own name): absolute, as the page keys its tabs (shown, a host's has
 *  ~/… under its home: format(a, home)). */
export const fileAddress = (a: Address) => format({ place: a.place, path: a.path });
/** Another scheme's URL ("browser://…"): never an address. */
const URL_RE = /^(?!sb:)[a-z0-9-]+:\/\//i;
/** One address (either form) whose place is known, or null; null too where it couldn't be written out and mean the same
 *  file (sb://browser/x%3A10 is the file "x:10", which browser:/x:10 isn't), as resolve (address.ts) refuses it. */
export function parseKnown(text: string, known: (place: string) => boolean): Address | null {
  if (URL_RE.test(text.trim())) return null;
  const a = tryParse(text), back = a && tryParse(format(a));
  return a && back && known(a.place) && back.path === a.path && String(back.lines) === String(a.lines) ? a : null;
}
/** An address as it's written into a message: as it is where the text gives it back whole and Markdown leaves it alone,
 *  else (a space, a quote, __init__.py, a name ending in a dot) as inline code, whose whole text is the address. */
export function written(text: string): string {
  const [hit] = findAddresses(text, () => true);
  const plain = /^[\p{L}\p{M}\p{N}/:.,+%=()_-]+$/u.test(text) && !/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|www\./iu.test(text);
  if (plain && hit?.start === 0 && hit.end === text.length) return text;
  const ticks = "`".repeat(1 + Math.max(0, ...(text.match(/`+/g) ?? []).map((t) => t.length)));
  return ticks.length > 1 ? `${ticks} ${text} ${ticks}` : `\`${text}\``;
}
/** The addresses in free text, each with where it is. An address ends at white space; a sentence's punctuation after
 *  it isn't part of it (a path with spaces is written in `backticks`, whose whole text is the address). */
export function findAddresses(text: string, known: (place: string) => boolean): { start: number; end: number; addr: Address }[] {
  const out: { start: number; end: number; addr: Address }[] = [];
  // (place:/abs, place:~/… under a host's home, or sb://place/…)
  const re = /(?<![\w/:.@-])(?:sb:\/\/[a-z0-9-]{2,63}\/[^\s<>"'`]*|[a-z0-9-]{2,63}:\/[^\s<>"'`]*|[a-z0-9-]{2,63}:~(?=$|[\s<>"'`/.,;:!?)\]])(?:\/[^\s<>"'`]*)?)/g;
  for (let m: RegExpExecArray | null; (m = re.exec(text)); ) {
    let t = m[0];
    for (;;) {
      const c = t.at(-1)!;
      // (a ")" the path itself doesn't open is the sentence's: "(browser:/example(1).md)" is example(1).md)
      if (/[.,;:!?'"\]}>]/.test(c) || (c === ")" && t.split(")").length > t.split("(").length)) t = t.slice(0, -1);
      else break;
    }
    const addr = parseKnown(t, known);
    if (addr) out.push({ start: m.index, end: m.index + t.length, addr });
  }
  return out;
}
