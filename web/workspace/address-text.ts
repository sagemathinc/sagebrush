// Addresses in text (the page's, beside address.ts, which is the host's src/address.ts copied exactly): finding them in
// a message, as chips show them. Only an address whose place is known (Cloud, or a host this browser knows) is one; an
// unknown place stays plain text, never guessed.
import { CLOUD_PLACE, format, tryParse, type Address } from "./address";

export const CLOUD = CLOUD_PLACE;
/** The canonical text, without its lines (a file's own name): absolute, as the page keys its tabs (shown, a host's has
 *  ~/… under its home: format(a, home)). */
export const fileAddress = (a: Address) => format({ place: a.place, path: a.path });
/** One address (either form) whose place is known, or null. */
export function parseKnown(text: string, known: (place: string) => boolean): Address | null {
  const a = tryParse(text);
  return a && known(a.place) ? a : null;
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
      if (/[.,;:!?'"\]}>]/.test(c) || (c === ")" && !t.includes("("))) t = t.slice(0, -1);
      else break;
    }
    // (a "://" URL of another scheme is never an address)
    if (/^[a-z0-9-]+:\/\//.test(t) && !t.startsWith("sb://")) continue;
    const addr = parseKnown(t, known);
    if (addr) out.push({ start: m.index, end: m.index + t.length, addr });
  }
  return out;
}
