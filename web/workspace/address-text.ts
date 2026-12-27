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
/** What may stand between an address and the white space after it, and be no part of it. */
const CLOSERS = /^[.,;:!?'"\]})>]*$/;
/** What may follow one that is spoken of (plan.md's first line), up to the white space. */
const OF_ITS = /'s[.,;:!?)\]}]*$/;
/** Whether the quotation mark `s` begins with closes the quotation of `t`, the address before it: there's no other one
 *  before the white space, or a bracket that `t` doesn't open or a list goes on after it ('a','b'). In 'James'.md' the
 *  first one is the name's. */
function closes(s: string, t: string): boolean {
  const c = s[1] ?? "", from = "([{<"[")]}>".indexOf(c)];
  return !s.includes(s[0], 1) || (!!from && t.split(from).length <= t.split(c).length) || /^.\/>/.test(s) || /^.[)\]}]*[,;:|=+?]+[(\[{]*["'`]/.test(s);
}
/** The addresses in free text, each with where it is. An address ends at white space; a sentence's punctuation after
 *  it isn't part of it (a path with spaces is written in `backticks`, whose whole text is the address). One that goes on
 *  where it can't be read whole (browser:/a"b) is none, never the shorter one it begins with, unless it's in quotes that
 *  end there. `after`: what follows the text, up to white space, where that is drawn apart from it. `first`: only that one. */
export function findAddresses(text: string, known: (place: string) => boolean, after = "", first = false): { start: number; end: number; addr: Address }[] {
  const out: { start: number; end: number; addr: Address }[] = [];
  // (place:/abs, place:~/… under a host's home, place:~:10, sb://place, or sb://place/…, which has its apostrophes as they are)
  const re = /(?<![\w/:.@-])(?:[sS][bB]:\/\/[a-z0-9-]{2,63}(?:[\/#][^\s<>"`]*)?|[a-z0-9-]{2,63}:\/[^\s<>"'`]*|[a-z0-9-]{2,63}:~(?=$|[\s<>"'`/.,;:!?)\]])(?:\/[^\s<>"'`]*|:\d+(?:-\d+)?)?)/g;
  // (what goes on from `i` up to white space: one word may have all the addresses of a list in it)
  const all = text + after, space = /\s|$/g;
  let upTo = -1;
  const restAt = (i: number) => { if (i > upTo) { space.lastIndex = i; upTo = space.exec(all)!.index; } return all.slice(i, upTo); };
  for (let m: RegExpExecArray | null; (m = re.exec(text)); ) {
    let t = m[0], own = false;
    // (longer than an address may be)
    if (t.length > 50_000) continue;
    // (plan.md's first line: "plan.md" and an English 's)
    const its = OF_ITS.exec(t)?.index ?? -1, of = its > 0 && !restAt(m.index + t.length);
    if (of) { t = t.slice(0, its); re.lastIndex = m.index + its; }
    const open = text[m.index - 1] ?? "", close = open === "<" ? ">" : open, quoted = /["'`<]/.test(open);
    // (a link in apostrophes ends at the one that closes them; one of its own at its end can't be told from a quotation's)
    if (/^sb:/i.test(t) && t.includes("'")) {
      const marks = open === "'" ? [...t.matchAll(/'(?![\p{L}\p{N}_%])/gu)] : [], more = marks.length ? restAt(m.index + t.length) : "";
      const q = marks.find((x) => closes(t.slice(x.index) + more, t.slice(0, x.index)));
      if (q) { t = t.slice(0, q.index); own = t.endsWith("'"); re.lastIndex = m.index + t.length; }
      else if (marks.length || /'[.,;:!?'\]})]*$/.test(t)) continue;
    }
    for (;;) {
      const c = t.at(-1)!;
      // (its own apostrophe, the quotation's after it)
      if (own && c === "'") break;
      // (a ")" the path itself doesn't open is the sentence's: "(browser:/example(1).md)" is example(1).md)
      if (/[.,;:!?'"\]}>]/.test(c) || (c === ")" && t.split(")").length > t.split("(").length)) t = t.slice(0, -1);
      else break;
    }
    const end = m.index + t.length, rest = restAt(end);
    if (!CLOSERS.test(rest) && !(OF_ITS.exec(rest)?.index === 0) && !(quoted && rest[0] === close && !/^.[\p{L}\p{N}_]/u.test(rest) && (close === ">" || closes(rest, t)))) continue;
    const addr = parseKnown(t, known);
    if (addr) out.push({ start: m.index, end: m.index + t.length, addr });
    if (addr && first) break;
  }
  return out;
}
/** Where an address in a word of Markdown ends, whose *s and _s are its own (sb://browser/__init__.py); 0: there's none,
 *  or Markdown is to read it (a \ before a sign, a link). */
export function addressEnd(word: string): number {
  // (nor in a word longer than a path may be, a list of files without spaces: Markdown asks again at each sign in it)
  if (word.length > 4096 || !/:(?:\/|~)/.test(word) || /\\|\]\(/.test(word)) return 0;
  return findAddresses(word, () => true, "", true)[0]?.end ?? 0;
}
