// The Agents page: text typed in a file of one of the person's hosts, or of this browser, and not saved there (its host off,
// say, or the page gone before its save), kept in
// this browser until it's in the file or thrown away, so it outlives its tab and the browser. location-file.ts keeps it
// here, beside the tab's own copy (sessionStorage), and puts it back when the file is opened again, by the same rules as
// after a reload: written if the file is still the version it came from, else asked.
// - What is typed in a file is a draft, with an id for as long as there is any of it, whichever page has it: one record in
//   localStorage, and the tab's own copy, which says the same id. Two tabs with the same file open have a draft each, so
//   they never write over each other's.
// - Either store may be full, so neither record ever has to be written for the other to be understood. Each says when its
//   text was typed (`at`, which only grows within a draft, and only by typing: a text put back keeps its own): the later one
//   is the draft's text, and the other goes. Whether it's the last text typed (`old`) is said of that text, in the same room
//   whatever it says.
// - Only one page ever types in a draft. What is typed on from a text another page had is a draft of its own, and the one it
//   came from is settled up to that text: what its own tab typed after it, and only that tab has, is still there for it.
// - A draft is its page's while that page is open (a lock on its id, held till the page closes; without locks, the time
//   beside it); then it's the next page's that opens the file, by taking the lock: nothing is written.
//   (One page's records had one id, all of them, before: such a draft is named by its id and file.)
// - A draft that is in its file, or thrown away, is settled: that is noted by its id, for a tab it was typed in before may
//   still have a copy (another page took it over; a tab opened again after a crash), which goes then.
// - At most 30 days old, in either store, 512 KiB each and 1 MiB in all (as stored, in UTF-8). One that can't be kept is said (fileUnkept),
//   and none is dropped for another; the text kept before it stays, marked as not the last one (`old`), so it's offered,
//   never saved by itself.
// - A closed page's text of a file that was moved to this browser stays such a record, under the file's new place, till it's
//   saved there or thrown away, whatever the file is called meanwhile. It's still text of that host's (`from`).
// - A text the file's view can't show (it was renamed to another kind of file) stays such a record, a closed page's, under
//   the file's name: offered as a download by each view of it (leftFor), and put back once it has a name whose view can
//   show it. Nothing takes it over meanwhile, so what's typed in the renamed file is apart from it.
// - One whose file is in an editor of this browser's own now becomes a copy beside the file (leftUnder), and is a record
//   till that copy is there; if it can't be made, that editor offers the download.
// - This browser's files are an account's My files, or nobody's, and so is what's typed in them (Whose): it is put back for
//   that account only. What a page can't tell whose it is (another was signed in since it opened) isn't kept, and that is said.
//   Another account's is out of sight, and stays for it.
// - A text the person is asked about is of no version (`base` null) from then on, whatever its file has: only their answer
//   writes it, also in the page after this one.
// - A sign-out by the person names them and wipes them (sign-out.ts); one nobody pressed leaves an account's own; forgetting the host wipes its own (sign-out.ts); nothing is kept for a host not paired.
import { hostRecords } from "../../workspace/hostlink/hosts";
import { DRAFT_LOCK as LOCK, DRAFT_SETTLED as SETTLED, draftTag, FILE_KEPT_PREFIX, HOSTS_FORGOTTEN, onlyInTab, typedHiddenLong, UNSAVED_PREFIX } from "../../workspace/hostlink/sign-out";
import { filesBound, filesLocked, hiddenLongOf, othersSinceKept, pageSeen, type Seen } from "../../workspace/signed-in";
import type { Kept } from "./location-file";
import { KEEP_TYPED } from "./keep-typed";

// (all of one length: one can take another's place in a full store)
const someId = () => "d-" + Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => (x % 36).toString(36)).join("");
/** A page's draft of a file: its last text, and when that was typed. `taken`: a text another page had, as it was; `from`: the
 *  drafts this one was typed on from (the last first), up to where, till that is noted. `others`:
 *  what is shown here still, back by the Back button, is in another page's hands since, or done with: not kept till it's typed on. */
/** `lone`: only the tab's own storage has it; `shared`: it was so till then. */
type Draft = Upto & { lone?: boolean; shared?: number; text?: string; taken?: boolean; from?: Upto[]; others?: boolean };
type Upto = { id: string; at: number };
/** What is this page's alone, not each script's that has a copy of this file (the Code page's is one of its own): its draft of
 *  each file (by its key in the tab's storage), the locks that say they're its own, whether it
 *  was left, what is being found out, which files' texts came from a host, who was signed in here as it began (the first
 *  script's word: it is the one that asks), whether they signed out since, and what waits to be kept, didn't fit, or can't be
 *  kept: a text one script has written in its file, another has no more to keep. */
type Here = { drafts: Map<string, Draft>; held: Set<string>; free: (() => void)[]; seen: () => Seen; left: boolean; busy: Promise<void> | null; began: boolean; moved: Map<string, string>; wiped: boolean; waiting: Map<string, { v: Now; at?: number }>; missed: Map<string, { v: Now; at?: number }>; missedInTab: Map<string, { v: Kept; at: number }>; unkept: Map<string, string>; told: Set<() => void> };
const here: Here = ((globalThis as any)[Symbol.for("sagebrush.kept-files.v1")] ??= { drafts: new Map(), held: new Set(), free: [], seen: pageSeen, left: false, busy: null, began: false, moved: new Map(), wiped: false, waiting: new Map(), missed: new Map(), missedInTab: new Map(), unkept: new Map(), told: new Set() });
// (`missed`, `missedInTab`: what didn't fit in the browser's store, and in the tab's: tried again as the page goes, there may
//  be room then)
const { drafts, held, waiting, missed, missedInTab, unkept } = here;
const NOTES = 300, DAYS = 30, ONE = 512 * 1024, ALL = 1024 * 1024, MARKS = 32;
const bytes = (s: string) => new TextEncoder().encode(s).length;
/** `at`: when the text was typed; `on`, without locks: when its page was last known to be open, SHUT once it's closed (as long
 *  a number) */
/** `from`: the host it was typed on, of a file that is in this browser now; `was`: the drafts it was typed on from, each up to
 *  where, not noted as settled yet */
type Row = Kept & Whose & { at: number; on?: number; from?: string; was?: Upto[]; only?: unknown; shared?: number };
/** Of a text of this browser's files: the account whose they were (its hash; none: nobody's), and who had been signed in here
 *  as its page began. */
type Whose = { of?: string; seen?: Seen };
const OWN = "browser", FRAME = typeof window !== "undefined" && window.parent !== window;
/** Whether file `k` is one of this browser's own, closed by a sign-out, which wiped what was kept of them: no more is. */
const shut = (k: string) => fileOf(k)[0] === OWN && !moved.has(k) && here.wiped && filesLocked();
/** Whose a text of file `k` typed on this page is; null: that can't be told, or nothing of it is kept now. */
export function whose(k: string): Whose | null {
  if (fileOf(k)[0] !== OWN) return {};
  if (shut(k)) return null;
  const of = filesBound(), seen = here.seen();
  return of === null ? { seen } : othersSinceKept(seen, of) ? null : { of, seen };
}
/** Whether a text kept of a file at `place` is of whom this browser's files are now. */
export function theirs(place: string, v: Whose): boolean {
  if (place !== OWN) return true;
  const of = filesBound();
  return of === null ? !v.of : v.of === of || (!v.of && !!v.seen && !othersSinceKept(v.seen, of));
}
const SHUT = 1e12;
type Left = { key: string; place: string; path: string; id: string; size: number; row: Row };
/** `k`: the file's key in the tab's storage (location-file.ts keptKey). */
const fileOf = (k: string): [string, string] => { try { return JSON.parse(k.slice(UNSAVED_PREFIX.length)); } catch { return ["", ""]; } };
/** Whether a text typed at `at` isn't too old to be put back. An account's (`of`), or one in a computer's file
 *  (`host`): its days count only while it's out of sight. */
const fresh = (at: unknown, of?: string, host = false) => typeof at === "number" && (of ? !hiddenLongOf(at, of) : host ? !typedHiddenLong(at) : at > Date.now() - DAYS * 86_400_000);
/** (a tab's copy that doesn't say when is a version before's) */
const tooOld = (v: { at?: unknown; of?: string; from?: string }, place = "") => v.at !== undefined && !fresh(v.at, v.of, ofHost(place) || !!v.from);
const keyOf = (place: string, path: string, id: string) => FILE_KEPT_PREFIX + JSON.stringify([place, path, id]);
/** A draft's own name, whatever its file is called meanwhile (no name of that is in it). */
const tag = draftTag;
/** The drafts settled: when, as long as a tab's copy of one could be put back, the last NOTES of them. */
const settledKey = (id: string, key: string) => SETTLED + tag(id, key);
/** Draft `id`, kept at `key`, its last text typed at `at`, is in its file, or let go: kept no more. (Its room is free by then,
 *  and the note is shorter.) */
function settle(id: string, key: string, at: number): boolean {
  try {
    if (!(JSON.parse(localStorage.getItem(key) ?? "{}").at > at)) localStorage.removeItem(key);
    if (!noted(id, key, at)) localStorage.setItem(settledKey(id, key), String(at));
    return true;
  } catch { return false; }
}
/** A text kept here of file `k`, by its draft, up to when. */
export type DraftRef = { k: string; id: string; at: number };
/** What this page keeps of file `k`'s text, kept now: its draft, and those it was typed on from. */
export function draftsOf(k: string): DraftRef[] {
  flush();
  const d = drafts.get(k);
  return d?.text === undefined || d.others ? [] : [d, ...(d.from ?? [])].map(({ id, at }) => ({ k, id, at }));
}
/** That text is somewhere else for good: kept here no more (what was typed after it is). */
export function doneWith(l: DraftRef[]) { for (const { k, id, at } of l) { const [place, path] = fileOf(k); settle(id, keyOf(place, path, id), at); } }
const noted = (id: string, key: string, at: number) => Number(localStorage.getItem(settledKey(id, key)) ?? 0) >= at;
/** (Or, where there was no room for the note, a text typed on from it says so.) */
const isSettled = (id: string, key: string, at: number) => { try { return noted(id, key, at) || rows().some((r) => r.row.was?.some((w) => w.at >= at && tag(w.id, keyOf(r.place, r.path, w.id)) === tag(id, key))); } catch { return false; } };
/** The tab's own copy of file `k`'s text, one that may be put back; an earlier text comes from no version, so it's asked about. */
export function tabText(k: string): (Kept & Whose & { at: number; page: string; was?: Draft["from"] }) | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(k) ?? "null"), [place, path] = fileOf(k);
    return typeof v?.text === "string" && !tooOld(v, place) && theirs(place, v) && !(typeof v.page === "string" && isSettled(v.page, keyOf(place, path, v.page), v.at)) ? asked(v) : null;
  } catch { return null; }
}
const draftOf = (k: string) => { let d = drafts.get(k); if (!d) drafts.set(k, (d = { id: someId(), at: 0 })); return d; };
/** When the text `v` of file `k` was typed: now, after all of its draft before, whatever the clock says; but one that is only
 *  shown again, as it was, keeps its time. */
function typedAt(k: string, v: Kept): number {
  let d = draftOf(k);
  if (d.text === v.text) return d.at;
  const at = Math.max(Date.now(), d.at + 1);
  if (d.taken) drafts.set(k, (d = { id: someId(), at, from: [{ id: d.id, at: d.at }, ...(d.from ?? [])], lone: d.lone }));
  d.text = v.text;
  d.others = false;
  return (d.at = at);
}
const isMine = (r: Left) => { const d = drafts.get(UNSAVED_PREFIX + JSON.stringify([r.place, r.path])); return !!d && (d.id === r.id || !!d.from?.some((x) => x.id === r.id)); };
function rows(): Left[] {
  const l: Left[] = [];
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(FILE_KEPT_PREFIX)) try {
      const s = localStorage.getItem(key)!, row = JSON.parse(s) as Row, [place, path, id] = JSON.parse(key.slice(FILE_KEPT_PREFIX.length));
      if (typeof row.at === "number" && !fresh(row.at, row.of, ofHost(place) || !!row.from)) localStorage.removeItem(key);
      else if (typeof row.text === "string" && typeof row.at === "number") l.push({ key, place, path, id, size: bytes(s), row });
    } catch { /* it can't be read: it stays */ }
  } catch {}
  return l;
}

type Now = Kept | (() => Kept | null);
/** the files of no host whose text this page keeps here, each with the host it's from: moved from one, with a text of a page
 *  closed since */
const moved = here.moved;
/** The host the text of file `k`, in this browser now, was typed on; undefined: none. */
export const typedOn = (k: string) => moved.get(k);
/** Signed out: every such file, each let go of by `drop`; what's typed in it from here on is this browser's own. */
export function forgetTyped(drop: (k: string) => void) {
  for (const k of [...moved.keys()]) drop(k);
  moved.clear();
}
/** What was typed in the files of these places has gone, and nothing of it is written again. */
export function typedGoneOf(at: (place: unknown) => boolean) {
  for (const m of [waiting, missed, missedInTab, drafts]) for (const k of [...m.keys()]) if (at(hostOf(k))) m.delete(k);
  for (const [k, host] of [...moved]) if (at(host)) moved.delete(k);
}
/** File `k` has nothing of that text any more that isn't in the file: what's typed from here on is this browser's own. */
export const ownNow = (k: string) => { moved.delete(k); };
/** The text of a file that was on host place `from`, carried by its view to file `k` of this browser. */
export function cameFrom(k: string, from: string) { if (ofHost(from) && !ofHost(fileOf(k)[0])) moved.set(k, from); }
const ofHost = (place: string) => place.startsWith("machine:");
/** The texts kept that may be put back now. */
const usable = () => rows().filter((r) => theirs(r.place, r.row));
/** The place of the host whose text file `k` has; undefined: none's. */
const hostOf = (k: string) => { const [place] = fileOf(k); return ofHost(place) ? place : moved.get(k); };
const paired = (place: string) => hostRecords().some((r) => `machine:${r.id}` === place);
let timer = 0;
/** Whether file `k`'s text is of a host this browser was signed out of since this page began, or of a file of its own closed by
 *  that: nothing keeps it any more. (One host forgotten: a tab that has its file open still shows the text, and keeps it for
 *  itself.) */
export const signedOutOf = (k: string) => { const host = hostOf(k); return shut(k) || (here.wiped && !!host && !paired(host)); };
/** The text of file `k` as it is now, kept (within half a second, or as the page goes; asked for then, if it's a function);
 *  null: in the file, or let go. `at`: when it was typed, where the tab's own copy says it too (keepInTab). */
export function keepFile(k: string, v: Now | null, at?: number) {
  const [place, path] = fileOf(k);
  missed.delete(k);
  if (!v) missedInTab.delete(k);
  if (!ofHost(place) && place !== OWN && !moved.has(k)) return;
  if (v) { waiting.set(k, { v, at }); timer ||= window.setTimeout(flush, 500); return; }
  waiting.delete(k);
  const d = drafts.get(k);
  if (d?.text !== undefined) {
    const all = [d, ...(d.from ?? [])];
    for (const x of all) settle(x.id, keyOf(place, path, x.id), x.at);
    // (the tab's own copy too, whatever else there is room to say)
    if (!FRAME) try { const its = JSON.parse(sessionStorage.getItem(k) ?? "null")?.page; if (all.some((x) => x.id === its)) sessionStorage.removeItem(k); } catch {}
    // (another page's: what is typed from here on isn't)
    if (d.taken) drafts.delete(k); else d.text = d.from = undefined;
  }
  say(k, "");
}
/** Whether the text of file `k` this page has now is kept for after it: flushed first. */
export function isKept(k: string): boolean {
  flush();
  const [place, path] = fileOf(k), d = drafts.get(k);
  try { return !fileUnkept(k) && !!d && localStorage.getItem(keyOf(place, path, d.id)) !== null; } catch { return false; }
}
/** The text of file `k`, kept now; false: it isn't (no room, too long, or a place whose files aren't). */
export function keepNow(k: string, v: Kept): boolean {
  keepFile(k, v);
  return isKept(k);
}
/** The same in the tab's own storage; returns when it was typed, for keepFile. */
export function keepInTab(k: string, v: Kept, at = typedAt(k, v)): number {
  const from = typedOn(k), its = whose(k), { sent, ...withoutSent } = v;
  missedInTab.delete(k);
  if (!its || signedOutOf(k)) return at; // (what was kept before that stays)
  const { id, from: was, others, lone, shared } = draftOf(k);
  if (others) return at;
  // (no room for the write on its way beside the text: the text alone)
  // (`from`: the host it was typed on, for a file in this browser now: a sign-out takes it, sign-out.ts)
  for (const x of [v, withoutSent]) try { sessionStorage.setItem(k, JSON.stringify({ ...x, old: Number(v.old ?? 0), ...(from ? { from } : {}), ...its, page: id, was, at, only: lone || fileUnkept(k) ? 1 : undefined, shared })); return at; } catch {}
  markOld(() => sessionStorage, k, v);
  missedInTab.set(k, { v, at });
  return at;
}
/** The tab's own copy of file `k` says whether it's the only one (`only`): a sign-out in another tab can't have named it then, and it
 *  stays (sign-out.ts). No room to say so there: this page knows it. */
function markOnly(k: string, only: boolean, shared?: number) {
  onlyInTab.delete(k);
  if (!FRAME) try { const v = JSON.parse(sessionStorage.getItem(k) ?? "null"); if (v && !!v.only !== only) sessionStorage.setItem(k, JSON.stringify({ ...v, only: only ? 1 : undefined, shared })); } catch { if (only) onlyInTab.add(k); }
}
/** `v` doesn't fit: what is kept at `key` is an earlier text then, said there, unless it's the very same (typed, and undone). */
function markOld(at: () => Storage, key: string, v: Kept) {
  try {
    const storage = at(); // (blocked: it throws)
    const row = JSON.parse(storage.getItem(key) ?? "null") as Row | null;
    if (typeof row?.text !== "string") return;
    const old = row.text === v.text ? Number(v.old ?? 0) : 1;
    // (one kept before there was always room for this: in the place of what isn't used of an earlier text)
    if (row.old === undefined && old) { const { base, sent, ...rest } = row; storage.setItem(key, JSON.stringify({ ...rest, old })); }
    else if (Number(row.old ?? 0) !== old) storage.setItem(key, JSON.stringify({ ...row, old }));
  } catch {}
}
/** What waits to be kept, kept now. */
export function flush() {
  clearTimeout(timer);
  timer = 0;
  for (const [k, w] of [...waiting]) {
    const now = w.v;
    waiting.delete(k);
    const v = typeof now === "function" ? now() : now;
    if (!v) { keepFile(k, null); continue; }
    const [place, path] = fileOf(k), at = w.at ?? typedAt(k, v), d = draftOf(k), { id, from: was } = d, key = keyOf(place, path, id);
    if (d.others) { say(k, ""); continue; }
    // (forgotten, or signed out, maybe in another tab: nothing of it is written again)
    const from = ofHost(place) ? undefined : moved.get(k);
    if ((from || place !== OWN) && !paired(from ?? place)) { try { localStorage.removeItem(key); } catch {} continue; }
    // (…nor this browser's own files', signed out, which wiped what was kept of them: they're closed)
    if (shut(k)) { try { localStorage.removeItem(key); } catch {} continue; }
    const its = whose(k);
    if (!its) { say(k, "Another account was signed in here since this page was opened, so this text can't be kept if the page is closed: copy what you need."); continue; }
    hold(id, key);
    // (the record of the text it was typed on from, till it has one itself)
    let before: string | undefined;
    try { before = localStorage.getItem(key) === null ? was?.map((x) => keyOf(place, path, x.id)).find((x) => localStorage.getItem(x) !== null) : undefined; } catch {} // (blocked)
    const row = { text: v.text, base: v.base, ...(v.as ? { as: v.as } : {}), old: Number(v.old ?? 0), ...(v.place ? { place: v.place } : {}), ...(v.name ? { name: v.name } : {}), ...(v.fid ? { fid: v.fid } : {}), ...(from ? { from } : {}), ...its, ...(locks ? {} : { on: Date.now() }), ...(was ? { was } : {}), ...(d.lone || fileUnkept(k) ? { shared: Date.now() } : d.shared ? { shared: d.shared } : {}), at };
    const room = ALL - rows().reduce((n, r) => n + (r.key === key || r.key === before ? 0 : r.size), 0);
    let kept = false;
    const put = (s: string) => {
      try { localStorage.setItem(key, s); } catch (e) {
        // (in the place of the text it was typed on from: written over it first, so where there is no room that one stays)
        const its = before && localStorage.getItem(before);
        if (!its) throw e;
        localStorage.setItem(before, s);
        localStorage.removeItem(before);
        try { localStorage.setItem(key, s); } catch { localStorage.setItem(before, its); throw e; }
      }
    };
    // (no room for the write on its way beside the text: the text alone)
    for (const s of [...(v.sent ? [JSON.stringify({ ...row, sent: v.sent })] : []), JSON.stringify(row)]) if (!kept && bytes(s) + MARKS <= Math.min(ONE, room)) try { put(s); kept = true; } catch {}
    if (!kept) { markOld(() => localStorage, before ?? key, v); missed.set(k, { v: now, at }); }
    else if (was) { const l = was.filter((x) => !settle(x.id, keyOf(place, path, x.id), x.at)); d.from = l.length ? l : undefined; }
    // (a notebook's, or the Code page's, which the tab's own storage hasn't: there while there is no room here)
    if (w.at === undefined && !FRAME) if (kept) { missedInTab.delete(k); try { if ([id, ...(was ?? []).map((x) => x.id)].includes(JSON.parse(sessionStorage.getItem(k) ?? "null")?.page)) sessionStorage.removeItem(k); } catch {} } else keepInTab(k, v, at);
    d.lone = !kept;
    d.shared = kept ? row.shared : undefined;
    markOnly(k, !kept, d.shared);
    say(k, kept ? "" : bytes(JSON.stringify(row)) + MARKS > ONE ? "This text is too long to be kept if the page is closed before it's saved." : "This browser has no room to keep this text if the page is closed before it's saved.");
  }
}
/** Why the text of file `k` would be gone with this page, or "". */
export const fileUnkept = (k: string) => unkept.get(k) ?? "";
/** Told when that changes. */
export const onUnkept = here.told;
function say(k: string, why: string) {
  if (fileUnkept(k) === why) return;
  if (why) unkept.set(k, why); else unkept.delete(k);
  for (const f of [...onUnkept]) f();
}

const OPEN_MS = 180_000, locks = typeof navigator === "undefined" ? undefined : navigator.locks;
const holds = (names: Set<string>, id: string, key: string) => names.has(LOCK + tag(id, key)) || names.has(LOCK + id);
// (until it's left: a page the browser keeps for the Back button would say so for as long as it's kept, and nobody could have
//  the text)
const tillLeft = () => new Promise<void>((ok) => { if (here.left) ok(); else here.free.push(ok); });
/** This page says it's open, and draft `id`, kept at `key`, its own, till it's left. */
function hold(id: string, key: string) {
  if (here.left || holds(held, id, key)) return;
  held.add(LOCK + id);
  locks?.request(LOCK + id, tillLeft).catch(() => {});
}
/** The same for a draft another page had; false: it's another's that is open. */
function claim(id: string, key: string): Promise<boolean> {
  const name = LOCK + tag(id, key);
  if (!locks) held.add(name);
  if (holds(held, id, key)) return Promise.resolve(true);
  return new Promise((ok) => void locks!.request(name, { ifAvailable: true }, (lock) => {
    if (lock) held.add(name);
    ok(!!lock);
    return lock ? tillLeft() : undefined;
  }).catch(() => ok(true)));
}
/** Without locks: this page's drafts say when it was last known to be open. */
const open = (on: number) => { for (const r of rows()) if (isMine(r) || holds(held, r.id, r.key)) try { localStorage.setItem(r.key, JSON.stringify({ ...r.row, on })); } catch {} };
/** Texts kept here that this tab has too, for something else to be made of them (page/typed-kept.ts): its page's while it's open,
 *  though it doesn't show them, so no other page puts them back meanwhile.  (One waiting for the lock counts as open: the page
 *  before this one may take a moment to end.) */
export async function holdDrafts(l: DraftRef[]) {
  await here.busy;
  if (here.left) return;
  for (const { k, id } of l) {
    const [place, path] = fileOf(k), key = keyOf(place, path, id), name = LOCK + tag(id, key);
    if (holds(held, id, key)) continue;
    if (locks) locks.request(name, () => { if (!here.left) held.add(name); return tillLeft(); }).catch(() => {});
    else { held.add(name); open(Date.now()); }
  }
}
/** Which drafts are of pages closed since (`r`: their records, if any). */
async function closed(): Promise<(r: Left) => boolean> {
  const open = await openIds();
  return (r) => !isMine(r) && (holds(held, r.id, r.key) || (open ? !holds(open, r.id, r.key) : (r.row.on ?? r.row.at) < Date.now() - OPEN_MS));
}
async function openIds(): Promise<Set<string> | null> {
  try { const q = await locks?.query(); return q ? new Set([...(q.held ?? []), ...(q.pending ?? [])].map((x) => x.name ?? "")) : null; } catch { return null; }
}
/** Which file of this browser's is at `k`, by its id, and where any file is now, by its id (null: none). */
const known = new Map<string, { fid: string; where: (fid: string) => Promise<string | null> }>();
export function fileAt(k: string, fid: string | undefined, where: (fid: string) => Promise<string | null>) { if (fid) known.set(k, { fid, where }); else known.delete(k); }
/** Whether `r`, kept under the name of `k`, is the text of another file that had that name and has another now: that one's,
 *  found when it's opened (follow). A page that kept it may have been open still as `k` was. */
async function another(k: string, r: Left): Promise<boolean> {
  const f = known.get(k);
  return !!f && r.place === OWN && !!r.row.fid && r.row.fid !== f.fid && (await f.where(r.row.fid).catch(() => "")) !== null;
}
/** Those of `l` that are (their keys). */
async function others(k: string, l: Left[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const r of l) if (await another(k, r)) out.add(r.key);
  return out;
}
/** Whether another page kept text of file `k`: it may be one still open. */
export const mayBeLeft = (k: string) => { const [place, path] = fileOf(k); return usable().some((r) => r.place === place && r.path === path && !isMine(r)); };
/** The text a page closed since left of file `k`, for a view of this kind: this page's from here on (the newest; an older
 *  one waits for the next opening). `last`: only one that is the last text typed. `of`: only among these. */
export async function takeLeft(k: string, view: "text" | "notebook", last = false, of?: (r: Kept & Whose & { at: number }) => boolean): Promise<Kept | null> {
  const [place, path] = fileOf(k), its = () => usable().filter((r) => r.place === place && r.path === path && !isMine(r) && (r.row.as ?? "text") === view && !(last && r.row.old) && (!of || of(r.row)));
  const not = await others(k, its());
  let gone = await closed();
  // (a tab that crashed or was just closed may take a moment to end)
  for (const end = Date.now() + 1500; locks && Date.now() < end && its().some((r) => !not.has(r.key) && !gone(r)); ) { await new Promise((ok) => setTimeout(ok, 100)); gone = await closed(); }
  for (const { id, key } of its().filter(gone).sort((a, b) => b.row.at - a.row.at)) if (!(await others(k, its().filter((r) => r.key === key))).size && await claim(id, key)) {
    // (as it is now: the page that had it meanwhile may have saved it)
    const r = rows().find((r) => r.key === key);
    if (!r) continue;
    const { on, from, was, ...row } = r.row;
    drafts.set(k, { id, at: row.at, text: row.text, taken: true, from: was, shared: row.shared });
    if (from) cameFrom(k, from);
    if (!locks) try { localStorage.setItem(key, JSON.stringify({ ...r.row, on: Date.now() })); } catch {}
    return asked(row);
  }
  return null;
}
/** Whether an earlier page of this tab left a copy of file `k`'s text in the tab, for a view that keeps none there itself… */
export const inTab = (k: string, view: "text" | "notebook" = "text"): boolean => tabCopy(k, view) !== null;
/** …and that text: this page's from here on (once `settling` is over, it's the last one). The copy stays till it's kept
 *  elsewhere, or done with. */
export function takeTab(k: string, view: "text" | "notebook" = "text"): Kept | null {
  const v = tabCopy(k, view);
  if (!v) return null;
  if (!drafts.has(k)) drafts.set(k, { id: v.page ?? someId(), at: v.at ?? 0, text: v.text, taken: true, from: v.was, lone: !!v.only, shared: v.shared });
  const { page, was, at, ...text } = v;
  return text;
}
const tabCopy = (k: string, view: "text" | "notebook") => { const v = FRAME ? null : tabText(k); return v && (v.as ?? "text") === view ? v : null; };
/** The tab's copy, left as a closed page's (an earlier text, offered: what is typed meanwhile is apart from it): null. Or it's
 *  too long to be one, or there is no room, so the tab's copy is still all there is: how to let go of that. */
export function leaveTab(k: string): (() => void) | null {
  const v = FRAME ? null : tabText(k), [place, path] = fileOf(k);
  if (!v) return null;
  const { page, was, sent, only, ...row } = v, its = [{ id: page, at: v.at }, ...(was ?? [])].map((x) => ({ ...x, key: keyOf(place, path, x.id) }));
  // (nothing of it is this page's own: neither what is typed next, nor what waits to be kept as that)
  drafts.delete(k);
  for (const m of [waiting, missed]) if (typeof m.get(k)?.v !== "function") m.delete(k);
  missedInTab.delete(k);
  const done = () => { for (const x of its) settle(x.id, x.key, x.at); }, mine = () => { try { return JSON.parse(sessionStorage.getItem(k) ?? "null")?.page === page; } catch { return false; } };
  const s = JSON.stringify({ ...row, ...(only ? { shared: Date.now() } : {}), on: SHUT }), room = ALL - rows().reduce((n, r) => n + (its.some((x) => x.key === r.key) ? 0 : r.size), 0);
  if (bytes(s) + MARKS <= Math.min(ONE, room)) try { localStorage.setItem(keyOf(place, path, someId()), s); sessionStorage.removeItem(k); done(); return null; } catch {}
  return () => { done(); if (mine()) sessionStorage.removeItem(k); };
}
/** `v`, put back in this browser's file `fid`: a text of another file, or that doesn't say of which, is asked about. */
export const bound = <T extends Kept>(v: T, fid: string | undefined): T => ((v.fid ?? null) === (fid ?? null) ? v : { ...v, base: null, sent: null });
/** Whether any text of this browser's files waits to be put back: a file about to be shown is known by its id first (follow). */
export function anyLeft(): boolean {
  if (usable().some((r) => r.place === OWN && !isMine(r))) return true;
  try { return !FRAME && Object.keys(sessionStorage).some((k) => k.startsWith(UNSAVED_PREFIX) && fileOf(k)[0] === OWN && tabText(k) !== null); } catch { return false; }
}
/** This browser's file `k` is the one with this id: what was typed in it under another name is found under this one, and what
 *  was typed in another file that had this name under that one's own (`where`: a file's path now, by its id; null: none). */
export async function follow(k: string, fid: string | undefined, where: (fid: string) => Promise<string | null>): Promise<void> {
  fileAt(k, fid, where);
  while (here.busy) await here.busy;
  const to = async (path: string, v: Kept) => {
    if (!v.fid || (path === fileOf(k)[1]) === (v.fid === fid)) return null;
    return v.fid === fid ? fileOf(k)[1] : where(v.fid).catch(() => null);
  };
  for (const r of usable()) if (r.place === OWN && !isMine(r)) {
    const path = await to(r.path, r.row);
    if (path && path !== r.path && (await closed())(r) && rows().some((x) => x.key === r.key)) rename(r, OWN, path, r.id);
  }
  if (FRAME) return;
  for (const was of Object.keys(sessionStorage)) if (was.startsWith(UNSAVED_PREFIX) && fileOf(was)[0] === OWN) {
    const v = tabText(was), path = v && await to(fileOf(was)[1], v), now = UNSAVED_PREFIX + JSON.stringify([OWN, path]), s = sessionStorage.getItem(was);
    if (!path || now === was || !s || sessionStorage.getItem(now) !== null) continue;
    sessionStorage.removeItem(was);
    try { sessionStorage.setItem(now, s); } catch { try { sessionStorage.setItem(was, s); } catch {} continue; }
    const d = drafts.get(was);
    if (d) {
      drafts.delete(was); drafts.set(now, d);
      // (and the one it was typed on from)
      for (const x of [d, ...(d.from ?? [])]) { const its = rows().find((r) => r.key === keyOf(OWN, fileOf(was)[1], x.id)); if (its) rename(its, OWN, path, its.id); }
    }
  }
}
/** A text as it's kept, and compared with a file's: without the byte-order mark the file has, which isn't typed. */
export const bare = (t: string) => (t.startsWith("\uFEFF") ? t.slice(1) : t);
/** File `k` has this text now, by a write made elsewhere: what a page closed since left of it, if it's that, is in the file. */
export async function inFile(k: string, text: string): Promise<void> {
  const [place, path] = fileOf(k), its = () => usable().filter((r) => r.place === place && r.path === path && !isMine(r) && bare(r.row.text) === bare(text));
  const not = await others(k, its());
  let gone = await closed();
  for (const end = Date.now() + 1500; locks && Date.now() < end && its().some((r) => !not.has(r.key) && !gone(r)); ) { await new Promise((ok) => setTimeout(ok, 100)); gone = await closed(); }
  // (each looked at once more: only those looked at are let go, and none that was another file's before)
  const l = its().filter(gone), out = await others(k, l);
  for (const r of l) if (!not.has(r.key) && !out.has(r.key)) settle(r.id, r.key, r.row.at);
}
/** The newest text of file `k` that a page closed since left and a view of this kind can't show, and how to let go of it. */
export async function leftFor(k: string, view: "text" | "notebook" | null): Promise<LeftText | null> {
  const [place, path] = fileOf(k), its = () => usable().filter((r) => r.place === place && r.path === path && !isMine(r) && (r.row.as ?? "text") !== view);
  const not = await others(k, its());
  let gone = await closed();
  for (const end = Date.now() + 1500; locks && Date.now() < end && its().some((r) => !not.has(r.key) && !gone(r)); ) { await new Promise((ok) => setTimeout(ok, 100)); gone = await closed(); }
  const l = its().filter(gone), out = await others(k, l);
  const r = l.filter((r) => !not.has(r.key) && !out.has(r.key)).sort((a, b) => b.row.at - a.row.at)[0];
  return r ? leftText(r) : null;
}
/** A closed page's text of the file at `path`; `there`: whether it's still kept, as it was; `drop`: let go of it, if so. */
export type LeftText = { path: string; text: string; /** it isn't the last text typed */ old: boolean; there: () => boolean; drop: () => void };
function leftText(r: Left): LeftText {
  const there = () => rows().some((x) => x.key === r.key && x.row.text === r.row.text);
  return { path: r.path, text: r.row.text, old: !!r.row.old, there, drop: () => { if (there()) settle(r.id, r.key, r.row.at); } };
}
/** The texts closed pages left of the file at `path`, or of what's under that folder, once those on their way are there. */
export async function leftUnder(place: string, path: string): Promise<LeftText[]> {
  while (here.busy) await here.busy;
  const gone = await closed();
  return usable().filter((r) => r.place === place && !isMine(r) && (r.path === path || r.path.startsWith(path === "/" ? "/" : path + "/")) && gone(r)).map(leftText);
}
/** The text of a file that has another kind of name now, `path`, left for whoever opens it as a closed page's is; false: it
 *  can't be (no room, too long, or a file of no host). `from`: the host it was typed on. */
export function leave(place: string, path: string, v: Kept, from?: string): boolean {
  const host = ofHost(place) ? place : from;
  if (!host || !hostRecords().some((r) => `machine:${r.id}` === host)) return false;
  const { sent: _, ...row } = v, s = JSON.stringify({ ...row, old: Number(v.old ?? 0), ...(ofHost(place) ? {} : { from: host }), at: Date.now(), on: SHUT });
  if (bytes(s) + MARKS > Math.min(ONE, ALL - rows().reduce((n, r) => n + r.size, 0))) return false;
  try { localStorage.setItem(keyOf(place, path, someId()), s); return true; } catch { return false; }
}
/** A closed page's text, under the name its file has now. */
function rename(r: Left, place: string, path: string, id: string) {
  const to = keyOf(place, path, id), from = ofHost(place) ? undefined : r.row.from ?? (ofHost(r.place) ? r.place : undefined);
  const { from: _, ...row } = r.row, kept = { ...row, ...(from ? { from } : {}) };
  if (to === r.key) return;
  // (the new one first, so there's always one. No room for both: the old one goes, and fits where it was)
  const put = () => localStorage.setItem(to, JSON.stringify(kept)), drop = () => localStorage.removeItem(r.key);
  try { put(); drop(); } catch { try { drop(); put(); } catch { try { localStorage.setItem(r.key, JSON.stringify(r.row)); } catch {} } }
}
/** The files at these paths by name, each once, two of one name by their paths. */
function namesOf(all: string[]): string[] {
  const paths = [...new Set(all)].sort(), last = (p: string) => p.split("/").pop()!;
  return paths.map((p) => (paths.some((q) => q !== p && last(q) === last(p)) ? p : last(p)));
}
/** The hosts' files, and an account's own in this browser, with text typed here and not saved there, by name: every page's that this browser keeps, and what this
 *  tab alone has (too long to be kept). */
export function filesUnsaved(): string[] {
  flush();
  const of = (place: string, from?: string) => ofHost(place) || !!from, l = rows().filter((r) => of(r.place, r.row.from ?? r.row.of)).map((r) => r.row.name ?? r.path);
  // (…a file of its own's too, of the account it's for: the one here now, or another)
  const whoseCopy = (k: string, place: string) => { const v = JSON.parse(sessionStorage.getItem(k) ?? "null"); return tabText(k)?.of ?? (theirs(place, v ?? {}) ? undefined : v?.of); };
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(UNSAVED_PREFIX)) { const [place, path] = fileOf(k); if (path && of(place, typedOn(k) ?? whoseCopy(k, place))) l.push(tabText(k)?.name ?? path); } } catch {}
  // (and what neither had room for)
  for (const [k, { v }] of missedInTab) if (hostOf(k) ?? whose(k)?.of) l.push(v.name ?? fileOf(k)[1]);
  return namesOf(l);
}
/** What a question before host `id` is forgotten says of its files with text kept from pages other than this, which goes
 *  with it; "": none. Each by its name, two of one name by their paths. */
export function leftSaid(id: string): string {
  const names = namesOf(rows().filter((r) => (r.place === `machine:${id}` || r.row.from === `machine:${id}`) && !isMine(r)).map((r) => r.path));
  if (!names.length) return "";
  // (a tab that has one open still shows it, to copy)
  return ` What you typed in ${names.slice(0, 5).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""} isn't saved there yet: it goes too, unless a tab still has the file open.`;
}
/** One that isn't the last text typed: no version is said to be its own, so the person is asked before it's saved. */
const asked = <T extends Kept>(v: T): T => (v.old ? { ...v, base: null, sent: null } : v);
/** A file or folder was renamed or moved: the text closed pages left of what's under it goes with it, a closed page's still,
 *  so it's there for whoever opens the file, also with this page gone. One move after another, as they were made: a text may
 *  be on its way from the one before. */
export function moveLeft(from: { place: string; path: string }, to: { place: string; path: string }) {
  const under = (r: Left) => r.place === from.place && !isMine(r) && (r.path === from.path || r.path.startsWith(from.path === "/" ? "/" : from.path + "/"));
  // (and what this page keeps of a file of no host is kept at its new name)
  if (!ofHost(to.place)) for (const [k, host] of [...moved]) {
    const [place, path] = fileOf(k);
    if (place === from.place && (path === from.path || path.startsWith(from.path === "/" ? "/" : from.path + "/"))) {
      cameFrom(UNSAVED_PREFIX + JSON.stringify([to.place, to.path + path.slice(from.path.length)]), host);
      // (once its view has let go of that name: a new file of it is no host's)
      setTimeout(() => moved.delete(k));
    }
  }
  if (!here.busy && !rows().some(under)) return;
  during((here.busy ?? Promise.resolve()).then(async () => {
    const gone = await closed();
    for (const r of rows()) if (under(r) && gone(r)) {
      const path = to.path + r.path.slice(from.path.length);
      // (never in the place of another text that page left)
      rename(r, to.place, path, rows().some((x) => x.key === keyOf(to.place, path, r.id)) ? someId() : r.id);
    }
  }));
}
function during(p: Promise<unknown>) {
  const q: Promise<void> = Promise.allSettled([here.busy, p]).then(() => { if (here.busy === q) here.busy = null; });
  here.busy = q;
}
/** What is being found out about the texts kept: a file's view waits for it. */
export const settling = () => here.busy;
/** This tab's own copies, of the page this tab showed before (loaded again): their drafts are this page's now, each with the
 *  later of its two texts. Or one still open has them, for a tab opened from another, or duplicated, begins with a copy of its
 *  storage: that page's text stays that page's, and the copy goes. */
async function reclaim() {
  const at = (x: { k: string; v: { page: string } }) => { const [place, path] = fileOf(x.k); return keyOf(place, path, x.v.page); };
  const mine: { k: string; was: string; v: Row & { page: string } }[] = [];
  // (typed by a page before this one, be it this tab's own: what is typed on from here is a draft of its own)
  const draft = (v: (typeof mine)[number]["v"], id = v.page): Draft => ({ id, at: v.at ?? 0, text: v.text, taken: true, ...(v.was ? { from: v.was } : {}), lone: !!v.only, shared: v.shared });
  for (const k of Object.keys(sessionStorage)) if (k.startsWith(UNSAVED_PREFIX)) try {
    const was = sessionStorage.getItem(k)!, v = JSON.parse(was), [place] = fileOf(k);
    if (typeof v?.text !== "string" || typeof v.page !== "string") continue;
    // (another account's stays that closed page's, for when these are its files again)
    if (!theirs(place, v)) continue;
    // (too old, or in its file since, or let go, by another page)
    if (tooOld(v, place) || isSettled(v.page, at({ k, v }), v.at)) { sessionStorage.removeItem(k); continue; }
    // (nothing else is kept of the others)
    if (ofHost(place) || place === OWN || moved.has(k)) mine.push({ k, was, v }); else drafts.set(k, draft(v));
  } catch {}
  if (!mine.length) return;
  // (its file may be called something else since)
  const its = (x: (typeof mine)[number]) => rows().find((r) => tag(r.id, r.key) === tag(x.v.page, at(x)));
  let open = await openIds();
  const isOpen = (x: (typeof mine)[number]) => { const r = its(x); return open ? holds(open, x.v.page, at(x)) : !!r && (r.row.on ?? r.row.at) >= Date.now() - OPEN_MS; };
  // (the page before this one may take a moment to end)
  for (let i = 0; locks && i < 20 && mine.some(isOpen); i++) { await new Promise((ok) => setTimeout(ok, 100)); open = await openIds(); }
  for (const x of mine) {
    const free = !isOpen(x) && await claim(x.v.page, at(x)), r = its(x), { v } = x;
    let { k } = x;
    if (sessionStorage.getItem(k) !== x.was) continue;
    // (settled meanwhile, by a page that was open)
    if (isSettled(v.page, at(x), v.at)) { sessionStorage.removeItem(k); continue; }
    // (the later text is in the browser's store: the file's view takes it from there (takeLeft), now or once that page is closed)
    // (the same text in both, which another page typed on from: said of the one there, which that page could reach)
    // (an earlier text before one typed on from such a one, before the last)
    const said = (x: { old?: unknown }) => [0, 2, 1][Number(x.old ?? 0)] ?? 0;
    const later = r && (r.row.at > (v.at ?? 0) || (r.row.at === v.at && said(r.row) > said(v)));
    // (…or that page has this very text; one typed after what it has is this tab's, and stays)
    if (r && (free ? later : locks && r.row.at >= (v.at ?? 0))) { sessionStorage.removeItem(k); continue; }
    if (free && r && r.key !== at(x) && r.place === fileOf(k)[0]) {
      const to = UNSAVED_PREFIX + JSON.stringify([r.place, r.path]);
      // (this tab has another text of the file under that name: this one is kept beside it, in the place of its own earlier one)
      if (r.row.at !== v.at && sessionStorage.getItem(to) !== null) {
        const { page, only, ...row } = v;
        try { localStorage.setItem(r.key, JSON.stringify({ ...r.row, ...row, ...(only ? { shared: Date.now() } : {}) })); sessionStorage.removeItem(k); } catch {}
        continue;
      }
      sessionStorage.removeItem(k);
      if (r.row.at === v.at) continue;
      try { sessionStorage.setItem(to, x.was); k = to; } catch { sessionStorage.setItem(k, x.was); }
    }
    if (free) {
      drafts.set(k, draft(v));
      if (r && r.row.at < v.at) keepFile(k, v, v.at);
      continue;
    }
    // (another's that is open, and kept nowhere else: a draft of its own from here on)
    drafts.set(k, draft(v, someId()));
    try { sessionStorage.setItem(k, JSON.stringify({ ...v, page: draftOf(k).id })); } catch {}
  }
}

if (typeof window !== "undefined") {
  rows(); // (those too old go)
  try {
    const notes = Object.keys(localStorage).filter((k) => k.startsWith(SETTLED)).map((k) => ({ k, at: Number(localStorage.getItem(k)) })).sort((a, b) => b.at - a.at);
    notes.forEach(({ k, at }, i) => { if (i >= NOTES || !(at > Date.now() - 365 * 86_400_000)) localStorage.removeItem(k); });
  } catch {}
  // (the tab's own copies say which host they're from, also one too long for a record)
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(UNSAVED_PREFIX)) try { const { from } = JSON.parse(sessionStorage.getItem(k)!); if (typeof from === "string") cameFrom(k, from); } catch {} } catch {}
  // (not in a frame, the LaTeX editor's beside a chat, say: the tab's copies are those of the page around it, which is open)
  if (!here.began && !FRAME) { here.began = true; during(reclaim()); }
  // (signed out: what waits here of the hosts' files, or of the ones closed by it, for room or for its view, was theirs who
  //  signed out. Once more a moment later, when what showed them has gone too)
  window.addEventListener(HOSTS_FORGOTTEN, (e) => {
    // (nobody pressed Sign out here: an account's own files' texts stay, also what was typed a moment ago)
    if ((e as CustomEvent).detail !== "signed out") flush();
    here.wiped = true;
    const go = () => { for (const m of [waiting, missed, missedInTab, drafts]) for (const k of [...m.keys()]) if (hostOf(k) || shut(k)) m.delete(k); };
    go(); setTimeout(go);
  });
  const last = () => {
    for (const [k, x] of [...missedInTab]) keepInTab(k, x.v, x.at);
    for (const [k, x] of missed) if (!waiting.has(k)) waiting.set(k, x);
    flush();
  };
  window.addEventListener("pagehide", () => { last(); if (!locks) open(SHUT); here.left = true; held.clear(); for (const f of here.free.splice(0)) f(); });
  // (back again, as it was: its texts are its own. Of a draft another page took meanwhile, what is shown here is one of its own)
  window.addEventListener("pageshow", () => {
    if (!here.left) return;
    here.left = false;
    if (!locks) open(Date.now());
    for (const [k, d] of [...drafts]) {
      const [place, path] = fileOf(k), key = keyOf(place, path, d.id), r = rows().find((r) => tag(r.id, r.key) === tag(d.id, key));
      const anew = () => { if (drafts.get(k) === d) drafts.set(k, { id: someId(), at: d.at, text: d.text, others: d.text !== undefined }); };
      if (isSettled(d.id, key, d.at) || (r && r.row.at > d.at)) anew(); else if (locks) void claim(d.id, key).then((ok) => { if (!ok) anew(); });
    }
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) last(); });
  window.addEventListener(KEEP_TYPED, last);
  // (no locks here, as at a plain http address of one's own server: open still, by the time beside its text)
  if (!locks) window.setInterval(() => open(Date.now()), 20_000);
}
