// One document made in one browser and taken in by the others is one version, the maker's (everywhere.ts): a file open in
// several browsers is kept by each as it changes. Pure code; what a document is comes as a short text of it (sign).
import { canon } from "../board/merge";

/** A version in the list: its log (a browser's own), who it's by, and its document's sign, where that's known. */
export type Listed = { time: string; log: string; meta: unknown; sign?: string; same?: string[] };
/** How far back a copy is looked for. */
export const BACK = 50;
/** The same for the same document (whatever order its fields came in), and for no other (cyrb53). */
export function signOf(doc: unknown): string {
  const s = typeof doc === "string" ? doc : canon(doc);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${s.length.toString(36)} ${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

const elsewhere = (v: Listed) => (v.meta as { elsewhere?: unknown } | null)?.elsewhere === true;
/** The version before and after each in its own log, and whether it is a copy, or may be: what came from elsewhere, or what
 *  the file had as a browser first opened it. */
function chains(l: Listed[]) {
  const seen = new Map<string, number>(), next = new Array<number>(l.length).fill(-1), prev = new Array<number>(l.length).fill(-1);
  l.forEach((v, i) => { const p = seen.get(v.log); if (p !== undefined) { prev[i] = p; next[p] = i; } seen.set(v.log, i); });
  // (one that comes later than what it's a copy of: its browser took in a later one next)
  const late = l.map((v, i) => (elsewhere(v) || prev[i] < 0) && next[i] >= 0 && elsewhere(l[next[i]]));
  return { prev, next, late };
}
/** The versions whose signs are needed, the newest first. */
export function needed(l: Listed[]): string[] {
  const { prev, late } = chains(l), out = new Set<number>();
  for (let i = l.length - 1; i > 0; i--) {
    if (l[i - 1].log !== l[i].log) out.add(i).add(i - 1);
    if (!late[i] && !elsewhere(l[i])) continue;
    // (after others it took in, it's compared with what those were copies of)
    let from = prev[i];
    while (from >= 0 && from > i - BACK && (elsewhere(l[from]) || late[from])) from = prev[from];
    out.add(i);
    for (let k = i - 1; k > from && k >= i - BACK; k--) if (l[k].log !== l[i].log && !elsewhere(l[k])) out.add(k);
  }
  return [...out].map((i) => l[i].time);
}
/** `l`, in order, without the copies. One whose sign isn't known is shown.
 *  - Next to each other with the same document, of two browsers: the one that isn't a copy, or else the first.
 *  - A copy may come some versions after the one it's of, where that browser made none itself in between and took in a later
 *    one next. Else the file really had that document again, and it's shown. */
export function once<T extends Listed>(l: T[]): T[] {
  const { prev, next, late } = chains(l), out: { i: number; same: string[] }[] = [];
  const made = (s: string | undefined, from: number, to: number, log: string) => { if (s) for (let k = to - 1; k > from && k >= to - BACK; k--) if (l[k].log !== log && l[k].sign === s && !elsewhere(l[k])) return k; return -1; };
  l.forEach((v, i) => {
    const last = out.at(-1);
    if (v.sign && last && l[last.i].log !== v.log && l[last.i].sign === v.sign) {
      if (elsewhere(l[last.i]) && !elsewhere(v)) { last.same.push(l[last.i].time); last.i = i; } else last.same.push(v.time);
      return;
    }
    const of = late[i] ? made(v.sign, prev[i], i, v.log) : -1, at = of < 0 || made(l[next[i]].sign, of, next[i], v.log) < 0 ? undefined : out.find((x) => x.i === of);
    if (at) at.same.push(v.time); else out.push({ i, same: [] });
  });
  return out.map(({ i, same }) => (same.length ? { ...l[i], same } : l[i]));
}
