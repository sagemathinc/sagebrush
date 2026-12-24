// The Agents page: text typed in a file of one of the person's hosts and not saved there (its host off, say), kept in
// this browser until it's in the file or thrown away, so it outlives its tab and the browser. location-file.ts keeps it
// here, beside the tab's own copy (sessionStorage), and puts it back when the file is opened again, by the same rules as
// after a reload: written if the file is still the version it came from, else asked.
// - One record in localStorage for each file and page, so two tabs with the same file open never write over each other's.
// - A record is its page's while that page is open (a lock held till it closes; without locks, the time beside it); then
//   it's the next page's that opens the file.
// - At most 30 days old, 512 KiB each and 1 MiB in all (as stored). One that can't be kept is said (fileUnkept), and none
//   is dropped for another.
// - A sign-out wipes them, and forgetting the host wipes its own (sign-out.ts); nothing is kept for a host not paired.
import { hostRecords } from "../../workspace/hostlink/hosts";
import { FILE_KEPT_PREFIX, UNSAVED_PREFIX } from "../../workspace/hostlink/sign-out";
import type { Kept } from "./location-file";

const page = Math.random().toString(36).slice(2), DAYS = 30, ONE = 512 * 1024, ALL = 1024 * 1024;
type Row = Kept & { at: number };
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
      else l.push({ key, place, path, page, size: s.length, row });
    } catch { localStorage.removeItem(key); }
  } catch {}
  return l;
}

const waiting = new Map<string, Kept>();
let timer = 0;
/** The text of file `k` as it is now, kept (within half a second, or as the page goes); null: in the file, or let go. */
export function keepFile(k: string, v: Kept | null) {
  const [place, path] = fileOf(k);
  if (!place.startsWith("machine:")) return;
  if (v) { waiting.set(k, v); timer ||= window.setTimeout(flush, 500); return; }
  waiting.delete(k);
  try { localStorage.removeItem(keyOf(place, path)); } catch {}
  say(k, "");
}
function flush() {
  clearTimeout(timer);
  timer = 0;
  for (const [k, v] of waiting) {
    waiting.delete(k);
    const [place, path] = fileOf(k), key = keyOf(place, path);
    // (forgotten, or signed out, maybe in another tab: nothing of it is written again)
    if (!hostRecords().some((r) => `machine:${r.id}` === place)) { try { localStorage.removeItem(key); } catch {} continue; }
    hold();
    const row = { text: v.text, base: v.base, ...(v.as ? { as: v.as } : {}), at: Date.now() };
    const room = ALL - rows().reduce((n, r) => n + (r.key === key ? 0 : r.size), 0);
    let kept = false;
    // (no room for the write on its way beside the text: the text alone)
    for (const s of [...(v.sent ? [JSON.stringify({ ...row, sent: v.sent })] : []), JSON.stringify(row)]) if (!kept && s.length <= Math.min(ONE, room)) try { localStorage.setItem(key, s); kept = true; } catch {}
    say(k, kept ? "" : JSON.stringify(row).length > ONE ? "This text is too long to be kept if the page is closed before it's saved." : "This browser has no room to keep this text if the page is closed before it's saved.");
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
let held = false;
/** This page says it's open, from its first such text until it's closed. */
function hold() {
  if (held) return;
  held = true;
  locks?.request(LOCK + page, () => new Promise<void>(() => {})).catch(() => {});
}
/** Which records are of pages closed since. */
async function closed(): Promise<(r: Left) => boolean> {
  let open: Set<string> | null = null;
  try { const q = await locks?.query(); if (q) open = new Set([...(q.held ?? []), ...(q.pending ?? [])].map((x) => x.name ?? "")); } catch {}
  return (r) => r.page !== page && (open ? !open.has(LOCK + r.page) : r.row.at < Date.now() - OPEN_MS);
}
/** Whether another page kept text of file `k`: it may be one still open. */
export const mayBeLeft = (k: string) => { const [place, path] = fileOf(k); return rows().some((r) => r.place === place && r.path === path && r.page !== page); };
/** The text a page closed since left of file `k`, for a view of this kind: this page's from here on (the newest; an older
 *  one waits for the next opening). */
export async function takeLeft(k: string, view: "text" | "notebook"): Promise<Kept | null> {
  const [place, path] = fileOf(k), gone = await closed();
  const r = rows().filter((r) => r.place === place && r.path === path && (r.row.as ?? "text") === view && gone(r)).sort((a, b) => b.row.at - a.row.at)[0];
  return r ? take(r) : null;
}
function take(r: Left, to = keyOf(r.place, r.path)): Kept {
  hold();
  // (the old one first: there may be no room for both. It fits where it was)
  try { localStorage.removeItem(r.key); localStorage.setItem(to, JSON.stringify(r.row)); } catch {}
  return r.row;
}
/** The names of the files on host `id` with text kept from pages other than this: a forgetting of it lets that go. */
export const leftOn = (id: string) => [...new Set(rows().filter((r) => r.place === `machine:${id}` && r.page !== page).map((r) => r.path.split("/").pop()!))];
/** A file or folder was renamed or moved: the text left of what's under it goes with it. */
export async function moveLeft(from: { place: string; path: string }, to: { place: string; path: string }) {
  const under = (r: Left) => r.place === from.place && (r.path === from.path || r.path.startsWith(from.path === "/" ? "/" : from.path + "/"));
  if (!rows().some((r) => r.page !== page && under(r))) return;
  const gone = await closed();
  for (const r of rows()) if (under(r) && gone(r)) take(r, keyOf(to.place, to.path + r.path.slice(from.path.length), r.page));
}

if (typeof window !== "undefined") {
  // (this tab loaded again: its own copy says which page wrote it, and what that page kept here is this one's now)
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(UNSAVED_PREFIX)) {
      const [place, path] = fileOf(k), was = JSON.parse(sessionStorage.getItem(k)!), r = rows().find((r) => r.key === keyOf(place, path, was?.page));
      if (!r) continue;
      take(r);
      // (after a crash the tab's copy may be the older one)
      if (r.row.at > (was.at ?? 0)) sessionStorage.setItem(k, JSON.stringify({ ...r.row, page }));
    }
  } catch {}
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
  // (no locks here, as at a plain http address of one's own server: open still, by the time beside its text)
  if (!locks) window.setInterval(() => { for (const r of rows()) if (r.page === page) try { localStorage.setItem(r.key, JSON.stringify({ ...r.row, at: Date.now() })); } catch {} }, 20_000);
}
/** What the tab's own copy says of itself: which page wrote it, and when. */
export const stamp = () => ({ page, at: Date.now() });
