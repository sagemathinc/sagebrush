// The Agents page: text typed in a file of one of the person's hosts, or of this browser, and not saved there (its host off,
// say, or the page gone before its save), kept in
// this browser until it's in the file or thrown away, so it outlives its tab and the browser. location-file.ts keeps it
// here, beside the tab's own copy (sessionStorage), and puts it back when the file is opened again, by the same rules as
// after a reload: written if the file is still the version it came from, else asked.
// - One record in localStorage for each file and page, so two tabs with the same file open never write over each other's.
// - A record is its page's while that page is open (a lock held till it closes; without locks, the time beside it); then
//   it's the next page's that opens the file.
// - At most 30 days old, 512 KiB each and 1 MiB in all (as stored, in UTF-8). One that can't be kept is said (fileUnkept),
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
// - A sign-out wipes them, and forgetting the host wipes its own (sign-out.ts); nothing is kept for a host not paired.
import { hostRecords } from "../../workspace/hostlink/hosts";
import { FILE_KEPT_PREFIX, HOSTS_FORGOTTEN, UNSAVED_PREFIX } from "../../workspace/hostlink/sign-out";
import { filesBound, filesLocked, othersSinceKept, pageSeen, type Seen } from "../../workspace/signed-in";
import type { Kept } from "./location-file";

const someId = () => Math.random().toString(36).slice(2);
/** What is this page's alone, not each script's that has a copy of this file (the Code page's is one of its own): who it is,
 *  whether it says it's open, what is being found out, which files' texts came from a host, and who was signed in here as it
 *  began (the first script's word: it is the one that asks). */
type Here = { page: string; seen: () => Seen; free: (() => void) | null; left: boolean; busy: Promise<void> | null; began: boolean; moved: Map<string, string> };
const here: Here = ((globalThis as any)[Symbol.for("sagebrush.kept-files.v1")] ??= { page: someId(), seen: pageSeen, free: null, left: false, busy: null, began: false, moved: new Map() });
const page = here.page, DAYS = 30, ONE = 512 * 1024, ALL = 1024 * 1024, MARKS = 32;
const bytes = (s: string) => new TextEncoder().encode(s).length;
/** `at`: when the text was typed; `on`, without locks: when its page was last known to be open, 0 once it's closed */
/** `from`: the host it was typed on, of a file that is in this browser now */
type Row = Kept & Whose & { at: number; on?: number; from?: string };
/** Of a text of this browser's files: the account whose they were (its hash; none: nobody's), and who had been signed in here
 *  as its page began. */
type Whose = { of?: string; seen?: Seen };
const OWN = "browser";
/** Whether file `k` is one of this browser's own, closed by a sign-out, which wiped what was kept of them: no more is. */
const shut = (k: string) => fileOf(k)[0] === OWN && !moved.has(k) && wiped && filesLocked();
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
type Left = { key: string; place: string; path: string; page: string; size: number; row: Row };
/** `k`: the file's key in the tab's storage (location-file.ts keptKey). */
const fileOf = (k: string): [string, string] => { try { return JSON.parse(k.slice(UNSAVED_PREFIX.length)); } catch { return ["", ""]; } };
const keyOf = (place: string, path: string, of = page) => FILE_KEPT_PREFIX + JSON.stringify([place, path, of]);
function rows(): Left[] {
  const l: Left[] = [];
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(FILE_KEPT_PREFIX)) try {
      const s = localStorage.getItem(key)!, row = JSON.parse(s) as Row, [place, path, page] = JSON.parse(key.slice(FILE_KEPT_PREFIX.length));
      if (typeof row.text !== "string" || !(row.at > Date.now() - DAYS * 86_400_000)) localStorage.removeItem(key);
      else l.push({ key, place, path, page, size: bytes(s), row });
    } catch { localStorage.removeItem(key); }
  } catch {}
  return l;
}

type Now = Kept | (() => Kept | null);
const waiting = new Map<string, Now>();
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
/** File `k` has nothing of that text any more that isn't in the file: what's typed from here on is this browser's own. */
export const ownNow = (k: string) => { moved.delete(k); };
/** The text of a file that was on host place `from`, carried by its view to file `k` of this browser. */
export function cameFrom(k: string, from: string) { if (ofHost(from) && !ofHost(fileOf(k)[0])) moved.set(k, from); }
const ofHost = (place: string) => place.startsWith("machine:");
/** The texts kept that may be put back now. */
const usable = () => rows().filter((r) => theirs(r.place, r.row));
let timer = 0, wiped = false; // (`wiped`: signed out since this page began)
/** The text of file `k` as it is now, kept (within half a second, or as the page goes; asked for then, if it's a function);
 *  null: in the file, or let go. */
export function keepFile(k: string, v: Now | null) {
  const [place, path] = fileOf(k);
  if (!ofHost(place) && place !== OWN && !moved.has(k)) return;
  if (v) { waiting.set(k, v); timer ||= window.setTimeout(flush, 500); return; }
  waiting.delete(k);
  try { localStorage.removeItem(keyOf(place, path)); } catch {}
  say(k, "");
}
/** Whether the text of file `k` this page has now is kept for after it: flushed first. */
export function isKept(k: string): boolean {
  flush();
  const [place, path] = fileOf(k);
  try { return !fileUnkept(k) && localStorage.getItem(keyOf(place, path)) !== null; } catch { return false; }
}
/** The text of file `k`, kept now; false: it isn't (no room, too long, or a place whose files aren't). */
export function keepNow(k: string, v: Kept): boolean {
  keepFile(k, v);
  return isKept(k);
}
/** Mark the previous draft when the new one won't fit. Replace its base with the shorter old flag
 *  so even a full store can keep the text. An earlier draft never reuses a write in flight. */
export function markEarlier(storage: Storage, key: string) {
  try {
    const row = JSON.parse(storage.getItem(key) ?? "null");
    if (typeof row?.text !== "string" || row.old) return;
    const { base, sent, ...rest } = row;
    storage.setItem(key, JSON.stringify({ ...rest, old: true }));
  } catch {}
}
/** What waits to be kept, kept now. */
export function flush() {
  clearTimeout(timer);
  timer = 0;
  for (const [k, now] of [...waiting]) {
    waiting.delete(k);
    const v = typeof now === "function" ? now() : now;
    if (!v) { keepFile(k, null); continue; }
    const [place, path] = fileOf(k), key = keyOf(place, path);
    // (forgotten, or signed out, maybe in another tab: nothing of it is written again)
    const from = ofHost(place) ? undefined : moved.get(k);
    if ((from || place !== OWN) && !hostRecords().some((r) => `machine:${r.id}` === (from ?? place))) { try { localStorage.removeItem(key); } catch {} continue; }
    // (…nor this browser's own files', signed out, which wiped what was kept of them: they're closed)
    if (shut(k)) { try { localStorage.removeItem(key); } catch {} continue; }
    const its = whose(k);
    if (!its) { say(k, "Another account was signed in here since this page was opened, so this text can't be kept if the page is closed: copy what you need."); continue; }
    hold();
    const row = { text: v.text, base: v.base, ...(v.as ? { as: v.as } : {}), ...(v.old ? { old: v.old } : {}), ...(v.place ? { place: v.place } : {}), ...(v.name ? { name: v.name } : {}), ...(from ? { from } : {}), ...its, at: Date.now() };
    const room = ALL - rows().reduce((n, r) => n + (r.key === key ? 0 : r.size), 0);
    let kept = false;
    // (no room for the write on its way beside the text: the text alone; room left for what's added to it later: `old`, `on`)
    for (const s of [...(v.sent ? [JSON.stringify({ ...row, sent: v.sent })] : []), JSON.stringify(row)]) if (!kept && bytes(s) + MARKS <= Math.min(ONE, room)) try { localStorage.setItem(key, s); kept = true; } catch {}
    // (what's kept there is an earlier text then)
    if (!kept) markEarlier(localStorage, key);
    say(k, kept ? "" : bytes(JSON.stringify(row)) + MARKS > ONE ? "This text is too long to be kept if the page is closed before it's saved." : "This browser has no room to keep this text if the page is closed before it's saved.");
  }
}
const unkept = new Map<string, string>();
/** Why the text of file `k` would be gone with this page, or "". */
export const fileUnkept = (k: string) => unkept.get(k) ?? "";
/** Told when that changes. */
export const onUnkept = new Set<() => void>();
function say(k: string, why: string) {
  if (fileUnkept(k) === why) return;
  if (why) unkept.set(k, why); else unkept.delete(k);
  for (const f of [...onUnkept]) f();
}

const LOCK = "sb-file-kept-", OPEN_MS = 180_000, locks = typeof navigator === "undefined" ? undefined : navigator.locks;
/** This page says it's open, from its first such text until it's left: one the browser keeps for the Back button would say so
 *  for as long as it's kept, and nobody could have the text. */
function hold() {
  if (here.free || here.left) return;
  const over = new Promise<void>((ok) => { here.free = ok; });
  locks?.request(LOCK + page, () => over).catch(() => {});
}
/** Which records are of pages closed since. */
async function closed(): Promise<(r: Left) => boolean> {
  let open: Set<string> | null = null;
  try { const q = await locks?.query(); if (q) open = new Set([...(q.held ?? []), ...(q.pending ?? [])].map((x) => x.name ?? "")); } catch {}
  return (r) => r.page !== page && (open ? !open.has(LOCK + r.page) : (r.row.on ?? r.row.at) < Date.now() - OPEN_MS);
}
/** Whether another page kept text of file `k`: it may be one still open. */
export const mayBeLeft = (k: string) => { const [place, path] = fileOf(k); return usable().some((r) => r.place === place && r.path === path && r.page !== page); };
/** The text a page closed since left of file `k`, for a view of this kind: this page's from here on (the newest; an older
 *  one waits for the next opening). */
export async function takeLeft(k: string, view: "text" | "notebook"): Promise<Kept | null> {
  const [place, path] = fileOf(k), its = () => usable().filter((r) => r.place === place && r.path === path && r.page !== page && (r.row.as ?? "text") === view);
  let gone = await closed();
  // (a tab that crashed or was just closed may take a moment to end)
  for (const end = Date.now() + 1500; locks && Date.now() < end && its().some((r) => !gone(r)); ) { await new Promise((ok) => setTimeout(ok, 100)); gone = await closed(); }
  const r = its().filter(gone).sort((a, b) => b.row.at - a.row.at)[0];
  return r ? take(r) : null;
}
/** Whether an earlier page of this tab left a copy of file `k`'s text in the tab, for a view that keeps none there itself… */
export const inTab = (k: string): boolean => tabCopy(k) !== null;
/** …and that text, taken from there: this page's from here on (once `settling` is over, it's the last one). */
export function takeTab(k: string): Kept | null {
  const v = tabCopy(k);
  if (v) sessionStorage.removeItem(k);
  return v && asked(v);
}
function tabCopy(k: string): (Kept & Whose) | null {
  try { const v = window.parent === window ? JSON.parse(sessionStorage.getItem(k) ?? "null") : null; return typeof v?.text === "string" && (v.as ?? "text") === "text" && theirs(fileOf(k)[0], v) ? v : null; } catch { return null; }
}
/** The newest text of file `k` that a page closed since left and a view of this kind can't show, and how to let go of it. */
export async function leftFor(k: string, view: "text" | "notebook" | null): Promise<LeftText | null> {
  const [place, path] = fileOf(k), its = () => usable().filter((r) => r.place === place && r.path === path && r.page !== page && (r.row.as ?? "text") !== view);
  let gone = await closed();
  for (const end = Date.now() + 1500; locks && Date.now() < end && its().some((r) => !gone(r)); ) { await new Promise((ok) => setTimeout(ok, 100)); gone = await closed(); }
  const r = its().filter(gone).sort((a, b) => b.row.at - a.row.at)[0];
  return r ? leftText(r) : null;
}
/** A closed page's text of the file at `path`; `there`: whether it's still kept, as it was; `drop`: let go of it, if so. */
export type LeftText = { path: string; text: string; there: () => boolean; drop: () => void };
function leftText(r: Left): LeftText {
  const there = () => rows().some((x) => x.key === r.key && x.row.text === r.row.text);
  return { path: r.path, text: r.row.text, there, drop: () => { if (there()) try { localStorage.removeItem(r.key); } catch {} } };
}
/** The texts closed pages left of the file at `path`, or of what's under that folder, once those on their way are there. */
export async function leftUnder(place: string, path: string): Promise<LeftText[]> {
  while (here.busy) await here.busy;
  const gone = await closed();
  return usable().filter((r) => r.place === place && r.page !== page && (r.path === path || r.path.startsWith(path === "/" ? "/" : path + "/")) && gone(r)).map(leftText);
}
/** The text of a file that has another kind of name now, `path`, left for whoever opens it as a closed page's is; false: it
 *  can't be (no room, too long, or a file of no host). `from`: the host it was typed on. */
export function leave(place: string, path: string, v: Kept, from?: string): boolean {
  const host = ofHost(place) ? place : from;
  if (!host || !hostRecords().some((r) => `machine:${r.id}` === host)) return false;
  const { sent: _, ...row } = v, s = JSON.stringify({ ...row, ...(ofHost(place) ? {} : { from: host }), at: Date.now(), on: 0 });
  if (bytes(s) + MARKS > Math.min(ONE, ALL - rows().reduce((n, r) => n + r.size, 0))) return false;
  try { localStorage.setItem(keyOf(place, path, someId()), s); return true; } catch { return false; }
}
function take(r: Left, place = r.place, path = r.path, of = page): Kept {
  const { on, from: was, ...row } = r.row, to = keyOf(place, path, of), from = ofHost(place) ? undefined : was ?? (ofHost(r.place) ? r.place : undefined);
  hold();
  if (from && of === page) cameFrom(UNSAVED_PREFIX + JSON.stringify([place, path]), from);
  // (without locks: open from now if it's this page's; else its page is as it was)
  const kept = { ...row, ...(from ? { from } : {}), ...(locks ? {} : { on: of === page ? Date.now() : on }) };
  // (the new one first, so there's always one. No room for both: the old one goes, and fits where it was)
  const put = () => localStorage.setItem(to, JSON.stringify(kept)), drop = () => localStorage.removeItem(r.key);
  if (to === r.key) try { put(); } catch {}
  else try { put(); drop(); } catch { try { drop(); put(); } catch { try { localStorage.setItem(r.key, JSON.stringify(r.row)); } catch {} } }
  return asked(row);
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
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(UNSAVED_PREFIX)) { const [place, path] = fileOf(k); if (path && of(place, typedOn(k))) l.push(path); } } catch {}
  return namesOf(l);
}
/** What a question before host `id` is forgotten says of its files with text kept from pages other than this, which goes
 *  with it; "": none. Each by its name, two of one name by their paths. */
export function leftSaid(id: string): string {
  const names = namesOf(rows().filter((r) => (r.place === `machine:${id}` || r.row.from === `machine:${id}`) && r.page !== page).map((r) => r.path));
  if (!names.length) return "";
  // (a tab that has one open still shows it, to copy)
  return ` What you typed in ${names.slice(0, 5).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""} isn't saved there yet: it goes too, unless a tab still has the file open.`;
}
/** One that isn't the last text typed: no version is said to be its own, so the person is asked before it's saved. */
const asked = (v: Kept): Kept => (v.old ? { ...v, base: null, sent: null } : v);
/** A file or folder was renamed or moved: the text closed pages left of what's under it goes with it, a closed page's still,
 *  so it's there for whoever opens the file, also with this page gone. One move after another, as they were made: a text may
 *  be on its way from the one before. */
export function moveLeft(from: { place: string; path: string }, to: { place: string; path: string }) {
  const under = (r: Left) => r.place === from.place && r.page !== page && (r.path === from.path || r.path.startsWith(from.path === "/" ? "/" : from.path + "/"));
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
      take(r, to.place, path, rows().some((x) => x.key === keyOf(to.place, path, r.page)) ? someId() : r.page);
    }
  }));
}
function during(p: Promise<unknown>) {
  const q: Promise<void> = Promise.allSettled([here.busy, p]).then(() => { if (here.busy === q) here.busy = null; });
  here.busy = q;
}
/** What is being found out about the texts kept: a file's view waits for it. */
export const settling = () => here.busy;
/** This tab's own copies that say another page wrote them: the page this tab showed before (loaded again), whose record is
 *  this one's now. Or one still open, for a tab opened from another, or duplicated, begins with a copy of its storage: that
 *  page's text stays that page's, and the copy goes. */
async function reclaim() {
  const mine: { k: string; was: string; text: unknown; at: number; r: Left }[] = [];
  for (const k of Object.keys(sessionStorage)) if (k.startsWith(UNSAVED_PREFIX)) try {
    const [place, path] = fileOf(k), was = sessionStorage.getItem(k)!, v = JSON.parse(was), r = rows().find((r) => r.key === keyOf(place, path, v?.page));
    // (another account's stays that closed page's, for when these are its files again)
    if (r && v.page !== page && theirs(place, r.row)) mine.push({ k, was, text: v.text, at: v.at ?? 0, r });
  } catch {}
  if (!mine.length) return;
  let gone = await closed();
  // (the page before this one may take a moment to end)
  for (let i = 0; locks && i < 20 && mine.some((x) => !gone(x.r)); i++) { await new Promise((ok) => setTimeout(ok, 100)); gone = await closed(); }
  for (const x of mine) {
    if (!gone(x.r)) { if (locks && sessionStorage.getItem(x.k) === x.was) sessionStorage.removeItem(x.k); continue; }
    const r = rows().find((r) => r.key === x.r.key);
    if (!r) continue;
    // (the tab's copy may be the older one, after a crash, or with no room for it there: it goes, and the last text stays a
    //  closed page's, which the file's view takes (takeLeft))
    if (r.row.at > x.at && r.row.text !== x.text) { if (sessionStorage.getItem(x.k) === x.was) sessionStorage.removeItem(x.k); continue; }
    const v = take(r);
    if (r.row.at > x.at) try { sessionStorage.setItem(x.k, JSON.stringify({ ...v, ...(typedOn(x.k) ? { from: typedOn(x.k) } : {}), page, at: r.row.at })); } catch {}
  }
}

if (typeof window !== "undefined") {
  rows(); // (those too old go)
  // (the tab's own copies say which host they're from, also one too long for a record)
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(UNSAVED_PREFIX)) try { const { from } = JSON.parse(sessionStorage.getItem(k)!); if (typeof from === "string") cameFrom(k, from); } catch {} } catch {}
  // (not in a frame, the LaTeX editor's beside a chat, say: the tab's copies are those of the page around it, which is open)
  if (!here.began && window.parent === window) { here.began = true; during(reclaim()); }
  window.addEventListener(HOSTS_FORGOTTEN, () => { wiped = true; });
  const open = (on: number) => { for (const r of rows()) if (r.page === page) try { localStorage.setItem(r.key, JSON.stringify({ ...r.row, on })); } catch {} };
  window.addEventListener("pagehide", () => { flush(); if (!locks) open(0); here.left = true; here.free?.(); here.free = null; });
  // (back again, as it was: its texts are its own, those nobody took meanwhile)
  window.addEventListener("pageshow", () => { here.left = false; if (rows().some((r) => r.page === page)) hold(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
  // (no locks here, as at a plain http address of one's own server: open still, by the time beside its text)
  if (!locks) window.setInterval(() => open(Date.now()), 20_000);
}
/** What the tab's own copy says of itself: which page wrote it, and when. */
export const stamp = () => ({ page, at: Date.now() });
