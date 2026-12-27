// What this browser kept before its files were listed, or while they were closed: shown here too, as the notebook page and
// the boards' page have it. Nothing is deleted, and nothing is brought in twice.
// - Notebooks, data files and boards from before there was a list of files: listed (workspace/migrate.ts), their bytes
//   moved beside the list a little at a time (workspace/migrator.ts).
// - What was typed in a page of this tab that couldn't open the files: a notebook of its own (web/page/typed-kept.ts). Where
//   it doesn't say that it's of the account whose the files are, it's made only if the person says so.
// - Notebooks and boards made while the files here were closed, an account's that wasn't signed in: kept apart from that
//   account's, so they're shown only while its files are closed (madeApart), never among them.
import type { Entry, Workspace } from "../../workspace/api";
import { migrate } from "../../workspace/migrate";
import { startMigrator } from "../../workspace/migrator";
import { downloadName } from "../../workspace/download-name";
import { nameOf, safeName } from "../../workspace/paths";
import { filesBound } from "../../workspace/signed-in";
import { FENCE, openDb } from "../../notebook/stores.js";
import { toIpynb } from "../../notebook/ipynb.js";
import { typedKept } from "../../page/typed-kept";
import { toast, toastKept } from "./dom";

/** `w`, just opened, given what was kept before; `open` shows one of its files. */
export async function bringOlder(w: Workspace, open: (e: Entry) => void) {
  const here = () => !w.closed && !w.others && !w.quarantined;
  if (!here()) return;
  try {
    const r = await migrate(w, localStorage, { proceed: here });
    if (r.full) toast(`Some older files of this browser aren't listed: ${r.full}. They're still kept.`, 12_000);
  } catch (e) { console.warn("older files:", e); }
  if (!here()) return;
  void startMigrator(w);
  let said = false;
  await typedKept((doc, id) => keepTyped(w, doc, id, open), filesBound(),
    () => { if (!said) toastKept("What was typed in this tab, when another account may have been signed in here, isn't brought into these files. It's still kept."); said = true; },
    (words, take) => toastKept(words, take, "Add it"));
}

/** A notebook of `doc`, typed in a page of this tab that couldn't save it: made once, by its own id. */
async function keepTyped(w: Workspace, doc: any, id: string, open: (e: Entry) => void) {
  if (!w.main || w.quarantined || w.others) throw new Error("this browser's files aren't open");
  const ident = "typed-" + id, name = safeName(`${String(doc.name || "Untitled").slice(0, 160)} (your changes, not saved there)`);
  const { id: _i, rev: _r, updated: _u, baseRev: _b, share_id: _s, share_attempt: _a, ...content } = doc;
  let made: Entry | null | undefined;
  for (let i = 1; made === undefined; i++) {
    try { made = await w.createTyped(`/${name}${i > 1 ? ` (${i})` : ""}.ipynb`, content, typeof doc.mode === "string" ? doc.mode : "python", ident); }
    catch (e) { if ((e as { code?: string }).code !== "exists" || i >= 1000) throw e; }
  }
  // (null: made before, of another tab's copy of the same kept text)
  // (the name it has: another may have been there)
  const e = made;
  if (e) toastKept(`What you typed while your files couldn't be opened is kept as "${nameOf(e.path).replace(/\.ipynb$/, "")}".`, () => open(e));
}

const APART = "sagebrush-signed-out", BOARDS = "sagebrush-signed-out-boards";
type Apart = { title: string; at: number; href?: string; notebook?: string };
/** In the notebooks kept apart, `f` in one read of them; null where there are none (none are made here by looking). */
async function apart<T>(f: (st: IDBObjectStore, done: (v: T) => void) => void): Promise<T | null> {
  if (!(await indexedDB.databases()).some((d) => d.name === APART)) return null;
  const db: IDBDatabase = await openDb(APART);
  try { return await new Promise((ok, no) => { const tx = db.transaction("notebooks", "readonly"); tx.onerror = tx.onabort = () => no(tx.error); f(tx.objectStore("notebooks"), ok); }); } finally { db.close(); }
}
/** The notebooks and boards made here while the files were closed, the newest first. */
async function madeApart(): Promise<Apart[]> {
  const out: Apart[] = [];
  try {
    const l = JSON.parse(localStorage.getItem(BOARDS) ?? "[]");
    if (Array.isArray(l)) for (const b of l) if (/^[0-9a-f]{12}$/.test(b?.id) && Number.isFinite(b.at)) out.push({ title: `${String(b.title || "Untitled board").slice(0, 200)}.board.json`, at: b.at, href: "/board/?doc=local:" + b.id });
  } catch {}
  try {
    // (one at a time: each is read whole, its results too)
    await apart<void>((st, done) => {
      const r = st.openCursor();
      r.onsuccess = () => {
        const c = r.result, n = c?.value;
        if (!c) return done();
        if (n?.id !== FENCE && Array.isArray(n?.cells) && n.cells.some((x: any) => x?.code?.trim() || x?.outputs?.length)) out.push({ title: `${String(n.name || "Untitled").slice(0, 200)}.ipynb`, at: Number(n.updated) || 0, notebook: n.id });
        c.continue();
      };
    });
  } catch (e) { console.warn("notebooks made while signed out:", e); }
  return out.sort((a, b) => b.at - a.at);
}
/** `id`, of those kept apart, downloaded. */
async function downloadApart(id: string) {
  const n: any = await apart((st, done) => { const r = st.get(id); r.onsuccess = () => done(r.result); });
  if (!n) return toast("It isn't kept in this browser any more.", 6_000);
  // (its name cut, never its extension)
  const f = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([toIpynb(n)], { type: "application/x-ipynb+json" })), download: downloadName(safeName(n.name, 1000) + ".ipynb") });
  document.body.append(f); f.click(); f.remove();
  setTimeout(() => URL.revokeObjectURL(f.href), 10_000);
}
/** What was made while the files here were closed, listed at the end of `box`, if anything was: a notebook is downloaded, a
 *  board opened on its page. */
export async function listApart(box: HTMLElement) {
  const l = await madeApart();
  if (!l.length || !box.isConnected) return;
  const ul = Object.assign(document.createElement("ul"), { className: "files-apart" });
  for (const { title, href, notebook } of l) {
    const a = Object.assign(document.createElement("a"), { textContent: title, title: notebook ? `Download ${title}` : title, href: href ?? "#" });
    if (notebook) a.onclick = (e) => { e.preventDefault(); downloadApart(notebook).catch((err) => toast(`Not downloaded: ${String(err?.message ?? err).slice(0, 200)}`, 6_000)); };
    const li = document.createElement("li");
    li.append(a);
    ul.append(li);
  }
  box.append(Object.assign(document.createElement("div"), { textContent: "Made here while signed out:" }), ul);
}
