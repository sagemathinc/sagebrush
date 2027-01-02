// The page of test-agents-host-history-accounts.mjs: the TimeTravel of a host's notebooks as it is (notebook-chrome.ts, this
// browser's IndexedDB, who is signed in here, the notes of moved files), over a notebook with nothing but its cells.
import { historiesMoved, historiesQuiet, historyLeft, historyNamed, historyOf, movedHistories, notebookChrome } from "./notebook-chrome";
import { noted } from "./moves";
import * as history from "../notebook/history.js";
import { IdbPatchStore, openBoardHistoryDb, openHistoryDb } from "../notebook/stores.js";
import { BOARD } from "../timetravel/board-form";
import { TextLog } from "../timetravel/log";
import { keeper } from "../timetravel/main";
import { textHistory, type Had, type Keeper, type TextHistory } from "../timetravel/text-history";
import { accountAsked, setSignedInHere, whoMade } from "../workspace/signed-in";
import { askOwner, forgetHosts, ownerNow } from "../workspace/hostlink/sign-out";
import { accountHash } from "../sync-protocol/protocol";
export { accountHash, ownerNow };

const PLACE = "machine:a", LOCK = "sagebrush-workspace", FILE = { mode: "python", cells: [{ id: "file", code: "file" }] };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Doc = typeof FILE;
type Open = { chrome: ReturnType<typeof notebookChrome>; path: string; doc: Doc; shown: Doc | null; reverted: Doc | null; item: HTMLElement };
export const books = new Map<string, Open>();

/** A notebook of the host's opened, as its file is: always the same text, so whatever else is seen in it is a version's. */
export function open(k: string, path: string) {
  const art = document.createElement("div"), nbRoot = document.createElement("div");
  document.body.append(art);
  const b = { path, doc: FILE, shown: null, reverted: null } as unknown as Open;
  const comp = { mode: "python", snapshot: () => FILE, flush() {}, resize() {}, on() {}, replace: (d: Doc) => { b.reverted = d; } };
  const mod = { openHistoryDb, IdbPatchStore, createNotebook: () => ({ load: (d: Doc) => { b.shown = d; }, destroy() {} }) };
  b.chrome = notebookChrome({ art, nbRoot, path, where: () => "", savedIn: "", comp: () => comp, mod: () => mod, kernel: () => null, flush: async () => {}, whole: async () => { throw new Error("no"); }, history: historyOf(PLACE, path) } as any);
  b.item = [...document.querySelectorAll<HTMLElement>('[data-nb="timetravel"]')].at(-1)!;
  art.append(b.chrome.top);
  books.set(k, b);
  b.chrome.startHistory();
}
/** open(), till its history has loaded. */
export async function opened(k: string, path: string) {
  open(k, path);
  for (let i = 0; i < 300 && /^Loading/.test(loading(k)); i++) await sleep(10);
}
/** The file is read, with a cell of that text (none: as it was opened) and the version `v`, by a page that had its version
 *  `since`; `now`: which one it is by then. (`asked`: the read was begun as that name says, reads() before.) */
const asks = new Map<string, ReturnType<Open["chrome"]["reading"]>>();
let fileIs = "";
export function asksFor(k: string, asked: string, since: string | null) { asks.set(asked, books.get(k)!.chrome.reading(since, async () => fileIs)); }
export function reads(asked: string, text: string | null, v: string, now = v) {
  fileIs = now;
  const d = text === null ? FILE : { mode: "python", cells: [...FILE.cells, { id: "c", code: text }] };
  asks.get(asked)!(() => d, JSON.stringify(d), v);
}
/** A cell of that text is typed, in place of the one typed before (`cell`: in that one, so it's a change of its text). */
export function type(k: string, text: string, cell = text) {
  const b = books.get(k)!, base = b.doc;
  b.doc = { mode: "python", cells: [...FILE.cells, { id: cell, code: text }] };
  b.chrome.record(b.doc, base);
}
/** …just as another tab has said that this notebook's history is another now, and it's being read anew (`who`: that one signs in
 *  at once, and types `more`). */
export async function typeAsReadAnew(k: string, text: string, name: string, who?: string, more = "") {
  const other = new BroadcastChannel("sagebrush-history"), here = new BroadcastChannel("sagebrush-history");
  await new Promise<void>((done) => { here.onmessage = () => { type(k, text); if (who) { localStorage.setItem("sb-hosts-owner", who); type(k, more); } done(); }; other.postMessage({ from: "another tab", id: name, clear: true }); });
  other.close(); here.close();
  if (who) await account(who);
}
/** Time goes by, and nothing else is done meanwhile. */
export function pass(ms: number) { for (const end = Date.now() + ms; Date.now() < end; ); }
export function close(k: string) { books.get(k)!.chrome.dispose(); books.delete(k); }
const info = (b: Open) => b.chrome.top.querySelector(".hnb-ttinfo")!.textContent!;
const button = (b: Open, name: string) => b.chrome.top.querySelector<HTMLButtonElement>(`.hnb-tt [aria-label="${name}"]`)!;
/** What TimeTravel shows: each version's texts, the oldest first, or what it says. */
export async function seen(k: string): Promise<string[][] | string> {
  const b = books.get(k)!;
  b.item.click();
  for (let i = 0; i < 400 && /^Loading/.test(info(b)); i++) await sleep(10);
  const l: string[][] = [];
  if (/^Version/.test(info(b))) for (;;) {
    l.unshift(b.shown!.cells.map((c) => c.code).filter((c) => c !== "file"));
    if (button(b, "Older version").disabled) break;
    button(b, "Older version").click();
  }
  const said = info(b);
  button(b, "Close TimeTravel").click();
  return l.length ? l : said;
}
const texts = (d: Doc | null) => d && d.cells.map((c) => c.code).filter((c) => c !== "file").join();
/** TimeTravel left open, and the version `i` (0: the oldest) chosen with the slider. */
export function choose(k: string, i: number) {
  const b = books.get(k)!, s = b.chrome.top.querySelector<HTMLInputElement>(".hnb-tt input[type=range]")!;
  if (b.chrome.top.querySelector<HTMLElement>(".hnb-tt")!.hidden) b.item.click();
  s.value = String(i);
  s.dispatchEvent(new Event("input"));
  return shows(k);
}
/** What it shows then: which version of how many, where the slider is, and its text. */
export const shows = (k: string) => { const b = books.get(k)!; return `${/^Version \d+ of \d+/.exec(info(b))?.[0] ?? info(b)} at ${b.chrome.top.querySelector<HTMLInputElement>(".hnb-tt input[type=range]")!.value}: ${texts(b.shown)}`; };
/** "Revert to this version": the text the notebook has then (null: it did nothing). */
export function revert(k: string) {
  const b = books.get(k)!;
  b.reverted = null;
  [...b.chrome.top.querySelectorAll<HTMLButtonElement>(".hnb-tt button")].find((x) => /^Revert/.test(x.textContent!))!.click();
  return texts(b.reverted);
}
/** What it says there of versions that are set aside, or null. */
export async function aside(k: string) {
  const b = books.get(k)!, p = [...b.chrome.top.querySelectorAll<HTMLElement>(".hnb-tt > .hnb-ttnote")].at(-1)!;
  await seen(k);
  b.item.click();
  try { return !p.hidden && /not shown/.test(p.textContent!) ? p.textContent : null; } finally { button(b, "Close TimeTravel").click(); }
}
export const loading = (k: string) => { const b = books.get(k)!; b.item.click(); const t = info(b); button(b, "Close TimeTravel").click(); return t; };
/** The same of a notebook opened for that. */
export async function look(path: string) {
  open("look", path);
  await sleep(20);
  try { return await seen("look"); } finally { close("look"); }
}
export function clear(k: string) {
  const b = books.get(k)!;
  window.confirm = () => true;
  [...b.chrome.top.querySelectorAll<HTMLButtonElement>(".hnb-tt button")].find((x) => /^Clear history/.test(x.textContent!))!.click();
}
/** The file (or folder) has another name now: the notebooks open here that are told go on as they are (page/files.ts). */
export function rename(from: string, to: string) {
  for (const b of books.values()) if (b.path === from || b.path.startsWith(from + "/")) { b.path = to + b.path.slice(from.length); b.chrome.renamed(b.path, null, historyOf(PLACE, b.path)); }
  const a = { place: PLACE, path: from }, z = { place: PLACE, path: to };
  noted(a, z, () => ({ histories: movedHistories(a, z) }));
}

// ---- a text, or a whiteboard: its history as the page keeps it (page/text-history.ts), and what is in it
const board = (path: string) => path.endsWith(".board.json"), files = new Map<string, { h: TextHistory; path: string }>();
/** Its text with `t` in it. */
const textOf = (path: string, t: string) => (board(path) ? JSON.stringify({ format: "sagebrush-board", version: 1, title: "Plan", nodes: [{ id: "a", kind: "note", text: t, x: 0, y: 0 }, { id: "b", kind: "note", text: "beside it", x: 300, y: 0 }], edges: [] }, null, 1) + "\n" : `# Notes\n\n${t}\n`);
// (the file as each account left it: what another one wrote is seen in a version, or not at all)
const left = new Map<string, string>();
/** `query`: the program's address with that (the test's server lets it wait) */
export function openText(k: string, path: string, query = "") {
  const at = `${ownerNow()} ${path}`;
  let now = left.get(at) ?? textOf(path, "as it was");
  const h = textHistory({
    module: "/agents/timetravel.js" + query, name: path, key: (whose) => historyNamed(historyOf(PLACE, path), whose), ready: () => historiesMoved(),
    text: () => now, may: () => true, revert() {}, place() {}, shown() {}, say() {}, ...(board(path) ? { board: () => ({}) as any } : {}),
  });
  h.opened(now);
  files.set(k, { path, h: Object.assign(h, { write: (t: string) => { now = textOf(path, t); h.typed(now); h.flush(); left.set(at, now); } }) });
}
export const write = (k: string, t: string) => (files.get(k)!.h as any).write(t);
/** …typed, and nothing more: it's a version half a second later. */
export const typeText = (k: string, t: string) => files.get(k)!.h.typed(textOf(files.get(k)!.path, t));
export function closeText(k: string) { const p = files.get(k)!.h.close(); historyLeft(p); files.delete(k); return p; }
/** A snapshot put under nobody's name, as a long history has them; and how many are there. */
const nobodys = async <T>(path: string, mode: IDBTransactionMode, f: (st: IDBObjectStore, nb: string) => IDBRequest<T>): Promise<T> => {
  const db = (await (board(path) ? openBoardHistoryDb() : openHistoryDb()))!, t = db.transaction("history", mode), r = f(t.objectStore("history"), `of::${historyOf(PLACE, path)}`);
  return new Promise((ok, no) => { t.oncomplete = () => { db.close(); ok(r.result); }; t.onabort = () => no(t.error); });
};
export const leaveSnapshot = (path: string) => nobodys(path, "readwrite", (st, nb) => st.put({ nb, time: 1, text: "n1" })).then(() => true);
export const snapshots = (path: string) => nobodys(path, "readonly", (st, nb) => st.count(IDBKeyRange.bound([nb, -Infinity], [nb, ""], false, true)));
/** What is in the history of whoever is in: each version's own words, the oldest first. */
export async function lookText(path: string): Promise<string[][]> {
  await historiesMoved();
  const name = await historyNamed(historyOf(PLACE, path), ownerNow()), db = (await (board(path) ? openBoardHistoryDb() : openHistoryDb()))!;
  const log = await new TextLog(history as any, new IdbPatchStore(db, name), board(path) ? BOARD : undefined).init();
  try { return log.versions().map((v) => { const t = log.textAt(v.time); return board(path) ? JSON.parse(t).nodes.map((x: { text: string }) => x.text) : [t.replace("# Notes", "").trim()]; }); } finally { await log.close(); db.close(); }
}

/** A text file open while others change it: `was` as it was opened, then each of `came` a while later; `known`: what is known of
 *  it from elsewhere (own-files.ts), made that long after it was opened, by the time its history is first read. */
export async function changedElsewhere(path: string, was: string, came: string[], known: { text: string; after: number }[] = []) {
  const at = Date.now(), who = ownerNow(), by = { author: { kind: "agent", actor: "agent:claude", label: "Claude Code", place: "this browser", person: null } as any, step: "after" as const };
  const h = textHistory({
    module: "/agents/timetravel.js", name: path, key: () => historyNamed(historyOf(PLACE, path), who), text: () => came.at(-1) ?? was, may: () => true, revert() {}, place() {}, shown() {}, say() {},
    who: () => by, had: async (after, ms) => known.map((k, i) => ({ id: i + 1, t: at + k.after, text: k.text, by: { ...by, at: at + k.after }, stays: true as const })).filter((k) => k.id > after && k.t > ms),
  });
  h.opened(was);
  for (const t of came) { await sleep(20); h.came(t); }
  await h.close();
  const db = (await openHistoryDb())!, log = await new TextLog(history as any, new IdbPatchStore(db, await historyNamed(historyOf(PLACE, path), who))).init();
  try { return log.versions().map((v) => log.textAt(v.time)); } finally { await log.close(); db.close(); }
}
/** A text the file had, told of (`came`) only once the one written over it was read too, and both were taken from what the workspace keeps. */
export async function toldLate(path: string, again: boolean) {
  const who = ownerNow(), t0 = Date.now(), its = (at: number) => ({ elsewhere: true as const, at });
  // (abc, over it abZ, over that XbZ; `again`: and abZ once more)
  const kept = [{ id: 1, t: 0, text: "abc" }], now = { t: t0, text: "abc" }, write = (text: string) => { kept.push({ id: kept.length + 1, t: Date.now(), text: now.text }); now.t = Date.now(); now.text = text; };
  const h = textHistory({
    module: "/agents/timetravel.js", name: path, key: () => historyNamed(historyOf(PLACE, path), who), text: () => now.text, may: () => true, revert() {}, place() {}, shown() {}, say() {},
    had: async (after, ms) => [...kept.filter((v) => v.id > Math.max(after, 1) && v.t >= ms).map((v) => ({ ...v, by: its(v.t) })), { ...now, by: its(now.t), stays: true as const }],
  });
  h.opened("abc"); await sleep(5); write("abZ"); await sleep(5);
  const asked = Date.now(); await sleep(5); write("XbZ"); h.stirred(); await sleep(300);
  if (again) { write("abZ"); await sleep(5); }
  h.came("XbZ", "abZ", asked); await sleep(20);
  await h.close();
  const db = (await openHistoryDb())!, log = await new TextLog(history as any, new IdbPatchStore(db, await historyNamed(historyOf(PLACE, path), who))).init();
  try { return log.versions().map((v) => log.textAt(v.time)); } finally { await log.close(); db.close(); }
}
/** A history brought under another name just as it is, as renames were before the kinds of files were told apart. */
export async function broughtUnder(from: string, to: string) {
  const db = (await openHistoryDb())!;
  try { await new IdbPatchStore(db, await historyNamed(historyOf(PLACE, from), ownerNow())).renameTo(await historyNamed(historyOf(PLACE, to), ownerNow()), "over"); } finally { db.close(); }
}
/** `id` signs in here (null: signs out), as the site says it; how often it was asked. A page that isn't sure yet, as another
 *  account's databases weren't known to be gone in time, asks again at its next use; so does this, for a while. */
export async function account(id: string | null) {
  let asked = 0;
  await sleep(4);
  if (id) { await setSignedInHere(id); while ((await askOwner(async () => ({ state: "in", id }))) === "unsure" && ++asked < 10); asked++; }
  else { await setSignedInHere(null); await forgetHosts(async () => {}, async () => ({ state: "out" })); }
  await sleep(4);
  if (ownerNow() !== id) throw new Error(`${ownerNow()} is signed in, not ${id} (asked ${asked} times)`);
  return asked;
}
/** The workspace's lock is held, as by another tab that is at the files, till free(). */
let let_go: (() => void) | null = null;
export const hold = () => new Promise<void>((held) => { void navigator.locks.request(LOCK, () => new Promise<void>((r) => { let_go = r; held(); })); });
export const free = () => { let_go?.(); let_go = null; };
/** Once no history is being opened here, and nothing waits for that lock, or is written, any more. */
export async function settled() {
  await historiesQuiet();
  for (let quiet = 0; quiet < 3; ) {
    await sleep(25);
    const q = await navigator.locks.query(), busy = [...q.held!, ...q.pending!].some((l) => l.name === LOCK || l.name!.startsWith("sb-moved:"));
    quiet = busy ? 0 : quiet + 1;
  }
}
/** `n` accounts and nobody one after the other, a minute and more each, in any order, noted as they come: what whoMade says then
 *  of each one's time. What was made with nobody in is the next one's; what isn't known any more may be nobody's (null), never
 *  another's, and the last ones' is known. */
export async function turnsNoted(n: number, seed: number) {
  const real = Date.now, wrong: string[] = [], spans: { who: string | null; at: number; only?: boolean }[] = [], hash = new Map<string | null, string>([[null, ""]]);
  const rnd = (k: number) => (seed = (seed * 48271) % 2147483647) % k;
  for (const w of "abcd") hash.set(w, await accountHash(w));
  let now = real(), who: string | null = null, unknown = 0;
  Date.now = () => now;
  try {
    for (let i = 0; i < n; i++) {
      const l = (rnd(4) ? [who === null ? "abcd"[rnd(4)] : null] : [null, ..."abcd"]).filter((w) => i === 0 || w !== who);
      who = l[rnd(l.length)] as string | null;
      const asked = accountAsked();
      const before = now;
      now += rnd(2000);
      await setSignedInHere(who, asked);
      // (a page that knew already, or still, that nobody was in)
      if (now > before + 2 && i && (!who || !spans.at(-1)!.who)) spans.push({ who: null, at: before + 1, only: true });
      spans.push({ who, at: (now += 30_000) });
      now += 30_000 + rnd(9000);
    }
    const by = whoMade();
    spans.forEach(({ who, at, only }, i) => {
      const of = who ?? spans.slice(i + 1).find((s) => s.who)?.who ?? null;
      for (const out of who ? [false] : only ? [true] : [false, true]) {
        const said = by(at, out);
        if (said === null && i < spans.length - 12) unknown++;
        else if (said !== hash.get(of)) wrong.push(`${i} of ${n}, ${who} in${out ? ", said so" : ""}: ${[...hash].find(([, h]) => h === said)?.[0] ?? said}'s, not ${of}'s`);
      }
    });
  } finally { Date.now = real; }
  return { wrong, unknown };
}
/** Every row kept, [name, time, wall, what]. */
export async function rows(): Promise<[string, string, number, string][]> {
  const db: IDBDatabase = (await openHistoryDb())!;
  try { return await new Promise((ok) => { const r = db.transaction("history").objectStore("history").getAll(); r.onsuccess = () => ok(r.result.filter((x: any) => x.env).map((x: any) => [x.nb, x.time, x.env.wall, JSON.stringify(x.env.patch).slice(0, 200)])); }); } finally { db.close(); }
}
/** What is kept, as it was before each account had its own: all under the notebook's name alone. */
export async function asBefore() {
  const db: IDBDatabase = (await openHistoryDb())!;
  try {
    await new Promise<void>((ok) => {
      const tx = db.transaction("history", "readwrite"), st = tx.objectStore("history"), r = st.getAll();
      r.onsuccess = () => { for (const x of r.result) if (x.nb.startsWith("of:")) { st.delete([x.nb, x.time]); st.put({ ...x, nb: x.nb.replace(/^of:[^:]*:/, "") }); } };
      tx.oncomplete = () => ok();
    });
  } finally { db.close(); }
}

// Two tabs of the same file, with a list of saved texts like the workspace's. A tab can miss all broadcasts, or
// get a read back after the other tab cleared. Use the real keeper and history store, including the queue on close.
let tab: Keeper, key: string, file: Had[], shown: string, openedAt: number;
export async function beginTab(name: string, versions: Had[]) {
  key = name; file = versions; shown = file.at(-1)!.text; openedAt = Date.now();
  tab = keeper({
    module: "/agents/timetravel.js", name, key: () => key, text: () => shown, may: () => true, revert() {}, place() {}, shown() {}, say() {},
    had: async (after, since) => file.filter((e) => !e.id || (e.id > after && e.t >= since)),
  }, Promise.resolve(), () => {}, () => false);
  await tab.show(true, shown, openedAt, () => true);
  await tab.show(false, null, 0, () => true);
}
export async function stepTab(way: string, versions: Had[], late?: { text: string; asked: number }) {
  file = versions;
  const now = file.at(-1)!;
  if (way === "close") return tab.close();
  if (way === "show") {
    await tab.show(true, shown, openedAt, () => true);
    return tab.show(false, null, 0, () => true);
  }
  const typed = way === "edit", text = late?.text ?? now.text, at = Date.now();
  tab.take([{ base: shown, from: 0, to: shown.length, insert: text, its: true, at, baseAt: openedAt,
    ...(!typed && { by: Promise.resolve({ elsewhere: true as const }), asked: late?.asked ?? at }) }]);
  shown = text; openedAt = at;
  await tab.show(false, null, 0, () => true);
}
export async function versionsOf(name: string, clear?: string, upTo?: number) {
  const db = (await openHistoryDb())!, log = await new TextLog(history as any, new IdbPatchStore(db, name)).init();
  try {
    if (clear !== undefined) await log.clear(clear, async () => upTo);
    return log.versions().map((v) => log.textAt(v.time));
  } finally { await log.close(); db.close(); }
}
