// The page of test-agents-host-history-accounts.mjs: the TimeTravel of a host's notebooks as it is (notebook-chrome.ts, this
// browser's IndexedDB, who is signed in here, the notes of moved files), over a notebook with nothing but its cells.
import { historyOf, movedHistories, notebookChrome } from "./notebook-chrome";
import { noted } from "./moves";
import { IdbPatchStore, openHistoryDb } from "../notebook/stores.js";
import { setSignedInHere } from "../workspace/signed-in";
import { askOwner, forgetHosts, ownerNow } from "../workspace/hostlink/sign-out";
export { accountHash } from "../sync-protocol/protocol";
export { ownerNow };

const PLACE = "machine:a", LOCK = "sagebrush-workspace", FILE = { mode: "python", cells: [{ id: "file", code: "file" }] };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Doc = typeof FILE;
type Open = { chrome: ReturnType<typeof notebookChrome>; path: string; doc: Doc; shown: Doc | null; item: HTMLElement };
export const books = new Map<string, Open>();

/** A notebook of the host's opened, as its file is: always the same text, so whatever else is seen in it is a version's. */
export function open(k: string, path: string) {
  const art = document.createElement("div"), nbRoot = document.createElement("div");
  document.body.append(art);
  const b = { path, doc: FILE, shown: null } as unknown as Open;
  const comp = { mode: "python", snapshot: () => FILE, flush() {}, resize() {}, on() {}, replace() {} };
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
/** A cell of that text is typed, in place of the one typed before (`cell`: in that one, so it's a change of its text). */
export function type(k: string, text: string, cell = text) {
  const b = books.get(k)!, base = b.doc;
  b.doc = { mode: "python", cells: [...FILE.cells, { id: cell, code: text }] };
  b.chrome.record(b.doc, base);
}
/** …just as another tab has said that this notebook's history is another now, and it's being read anew. */
export async function typeAsReadAnew(k: string, text: string, name: string) {
  const other = new BroadcastChannel("sagebrush-history"), here = new BroadcastChannel("sagebrush-history");
  await new Promise<void>((done) => { here.onmessage = () => { type(k, text); done(); }; other.postMessage({ from: "another tab", id: name, clear: true }); });
  other.close(); here.close();
}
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

/** `id` signs in here (null: signs out), as the site says it. */
export async function account(id: string | null) {
  await sleep(4);
  if (id) { await setSignedInHere(id); await askOwner(async () => ({ state: "in", id })); }
  else { await setSignedInHere(null); await forgetHosts(async () => {}, async () => ({ state: "out" })); }
  await sleep(4);
  if (ownerNow() !== id) throw new Error(`${ownerNow()} is signed in, not ${id}`);
}
/** The workspace's lock is held, as by another tab that is at the files, till free(). */
let let_go: (() => void) | null = null;
export const hold = () => new Promise<void>((held) => { void navigator.locks.request(LOCK, () => new Promise<void>((r) => { let_go = r; held(); })); });
export const free = () => { let_go?.(); let_go = null; };
/** Once nothing waits for that lock, or is written, any more. */
export async function settled() {
  for (let quiet = 0; quiet < 3; ) {
    await sleep(25);
    const q = await navigator.locks.query(), busy = [...q.held!, ...q.pending!].some((l) => l.name === LOCK || l.name!.startsWith("sb-moved:"));
    quiet = busy ? 0 : quiet + 1;
  }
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
