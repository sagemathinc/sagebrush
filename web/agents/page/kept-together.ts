// What several tabs keep in one record of the storage they share (the unsent texts, page/drafts.ts). Each writes the whole
// record. Where one writes before it has seen what another has just written, that other's change is gone from it, with no
// word: a moment's matter, but a long one with a long text on a slow computer.
//
// So each text written ends in marks (spaces, tabs and line ends, nothing to JSON): its own, then those of the versions it
// was made from. A tab remembers for some seconds what it and the others changed (what it wrote last itself, until it has
// seen what they wrote since); a write whose mark isn't among the stored text's was lost, whatever has been written since,
// and its changes are made again there, those that nobody has changed otherwise meanwhile. That is written with their
// marks, so no tab does it twice, nor after such a text was sent.
// A record without marks (another part of the page's, a sign-out's) stands as it is: nothing from before it is put back.
import { over } from "./left";
import { HOSTS_FORGOTTEN } from "../../workspace/hostlink/sign-out";

type Item = unknown;
interface Write { mark: string; from: string[]; changes: [key: string, was: Item, is: Item][]; at: number; /** this tab's, and what the others wrote since isn't looked at yet: not forgotten before it is, however late (a computer that slept) */ mine?: boolean }
interface Kept { writes: Write[]; texts: Map<string, string | null>; own?: string | null; heard?: string | null; /** the marks of an empty list, which this tab took out */ gone?: string[]; wrote: number; soon: number }
const RACE_MS = 6000, MARK = 12, MARKS = 48, KINDS = " \t\n\r";
const kept = new Map<string, Kept>();
const of = (key: string): Kept => { let k = kept.get(key); if (!k) kept.set(key, (k = { writes: [], texts: new Map(), wrote: 0, soon: 0 })); return k; };
/** (the first letter says whether it only puts lost changes back.) Never one of `not`, those the record has or
 *  had: a write with such a mark, lost to another tab's, would look as if it were stored, and its words be gone with no
 *  word; or what was sent would be put back. */
function newMark(again: boolean, not: string[]): string {
  const taken = new Set(not.map((m) => m.slice(1)));
  for (;;) {
    const mark = Array.from(crypto.getRandomValues(new Uint8Array(MARK - 1)), (n) => KINDS[n & 3]).join("");
    if (!taken.has(mark)) return (again ? "\r" : " ") + mark;
  }
}
/** The last marks this tab wrote or was told of, also of a record since taken out. */
let seen: string[] = [];
const saw = (l: string[]) => { seen = [...new Set([...l, ...seen])].slice(0, 4 * MARKS); };
/** What a record without marks is known by: two tabs that start from the same one know it. */
function markOf(text: string | null): string {
  let a = 0x811c9dc5, b = 0x9e3779b9, out = "\n";
  for (let i = 0; i < (text?.length ?? 0); i++) { const c = text!.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 13); }
  for (let i = 0; i < MARK - 1; i++) out += KINDS[((i & 1 ? a : b) >>> (i & ~1)) & 3];
  return out;
}
function marks(text: string | null): string[] {
  const end = /[ \t\n\r]*$/.exec(text?.slice(-MARK * MARKS) ?? "")![0], l: string[] = [];
  for (let i = end.length % MARK; i < end.length; i += MARK) l.push(end.slice(i, i + MARK));
  return l;
}
const itemsOf = (s: string | null): Map<string, Item> => { try { const v = JSON.parse(s ?? "null"); return new Map(Array.isArray(v) ? v.map((x) => [JSON.stringify(x), x]) : v && typeof v === "object" ? Object.entries(v) : []); } catch { return new Map(); } };
const alike = (a: Item, b: Item) => a === b || (!!a && !!b && typeof a === "object" && typeof b === "object");
function changes(a: string | null, b: string | null): Write["changes"] {
  const was = itemsOf(a), is = itemsOf(b);
  return [...new Set([...was.keys(), ...is.keys()])].filter((k) => !alike(was.get(k), is.get(k))).map((k) => [k, was.get(k), is.get(k)]);
}
const recent = (k: Kept) => { k.writes = k.writes.filter((w) => (w.mine ? k.wrote : Date.now()) - w.at < RACE_MS); while (k.texts.size > 6) k.texts.delete(k.texts.keys().next().value!); };
/** (a change is made after those it was made from, in whichever order they're heard of) */
const note = (k: Kept, w: Write) => { const i = k.writes.findIndex((x) => x.from.includes(w.mark)); k.writes.splice(i < 0 ? k.writes.length : i, 0, w); };

/** The marks of what is stored: of nothing, those of the empty list this tab took out, if it was the last. */
const marksNow = (k: Kept, text: string | null) => (text === null && k.own === null && k.gone ? k.gone : marks(text));
/** Every read of such a record: its marks are noted (saw). None where the storage can't be read. */
export function readKept(key: string): string | null { try { const text = localStorage.getItem(key); saw(marks(text)); return text; } catch { return null; } }
/** Writes a record, made from `base`: the very text (readKept) its words were taken from, for the marks written with them
 *  say which writes they have in them. An empty list (`[]`) is taken out. */
export function writeKept(key: string, json: string, base: string | null, lost?: string[]) {
  const k = of(key), had = marksNow(k, base), from = [...(lost ?? []), ...(had.length ? had : [markOf(base)])].slice(0, MARKS - 1);
  if (!had.length && (k.own !== undefined || k.heard !== undefined)) k.writes = [];
  const mark = newMark(!!lost, [...from, ...had, ...seen, ...k.writes.map((w) => w.mark)]), text = json + mark + from.join("");
  saw([mark, ...from, ...had]);
  k.wrote = Date.now();
  k.gone = undefined;
  try {
    if (json === "[]") { localStorage.removeItem(key); k.own = null; k.gone = [mark, ...from]; }
    else { localStorage.setItem(key, text); k.own = text; }
  }
  // (the storage nearly full: without the marks)
  catch { localStorage.setItem(key, json); k.own = json; k.writes = []; return; }
  k.texts.set(mark, text);
  if (!lost) note(k, { mark, from, changes: changes(base, json), at: Date.now(), mine: true });
  recent(k);
}
/** Makes again what a write that hadn't seen it took out. Before a change of a record too: what is sent is then in it; and before a text is shown. */
export function mend(key: string) {
  const k = kept.get(key);
  if (!k || over || !k.writes.length) return;
  recent(k);
  try {
    const text = readKept(key), has = marksNow(k, text);
    if (!has.length) { k.writes = []; return; }
    // (more was written than this tab was told of yet: only what it wrote itself, the others' once it is)
    const told = text === k.own || text === k.heard;
    if (told && text !== k.own) for (const w of k.writes) w.mine = false;
    const lost = k.writes.filter((w) => (told || w.mine) && !has.includes(w.mark) && w.from.some((m) => has.includes(m)));
    if (!lost.length) return;
    const now = itemsOf(text);
    let n = 0;
    for (const w of lost) for (const [id, was, is] of w.changes) if (!alike(now.get(id), is) && alike(now.get(id), was)) { n++; if (is === undefined) now.delete(id); else now.set(id, is); }
    if (n) writeKept(key, JSON.stringify(text === null || /^\s*\[/.test(text) ? [...now.values()] : Object.fromEntries(now)), text, lost.map((w) => w.mark));
  } catch {}
}
/** Follows what other tabs write of these records; `after`: then, and once what was lost is back. */
export function follow(keys: string[], after: () => void) {
  if (typeof window === "undefined") return;
  // (what a sign-out takes out here comes with no storage event, and an empty list it takes out looks like this tab's own)
  window.addEventListener(HOSTS_FORGOTTEN, () => kept.clear());
  window.addEventListener("storage", (e) => {
    if (!e.key || !keys.includes(e.key) || over) return;
    const k = of(e.key), key = e.key, m = marks(e.newValue);
    k.heard = e.newValue;
    k.soon ||= window.setTimeout(() => { k.soon = 0; mend(key); after(); }, 60);
    if (!m.length) { k.writes = []; k.gone = undefined; return; }
    saw(m);
    k.texts.set(m[0], e.newValue);
    if (Date.now() - k.wrote > RACE_MS) return k.texts.clear();
    // (what it changed, by the version it was made from: the one it replaced may be another)
    const o = e.oldValue, was = k.texts.has(m[1]) ? k.texts.get(m[1])! : (marks(o)[0] ?? markOf(o)) === m[1] ? o : undefined;
    if (m[0][0] !== "\r" && was !== undefined && !k.writes.some((w) => w.mark === m[0])) note(k, { mark: m[0], from: m.slice(1), changes: changes(was, e.newValue), at: Date.now() });
    recent(k);
  });
  for (const k of keys) readKept(k);
}
