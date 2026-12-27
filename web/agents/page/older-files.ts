// What this browser kept before its files were listed, or while they were closed: shown here too, as the notebook page and
// the boards' page have it. Nothing is deleted, and nothing is brought in twice.
// - Notebooks, data files and boards from before there was a list of files: listed (workspace/migrate.ts), their bytes
//   moved beside the list a little at a time (workspace/migrator.ts).
// - What was typed in a page of this tab that couldn't open the files: a notebook of its own (web/page/typed-kept.ts).
// - Notebooks and boards made while the files here were closed, an account's that wasn't signed in: kept apart from that
//   account's, so they're shown only while its files are closed (madeApart), never among them.
import type { Entry, Workspace } from "../../workspace/api";
import { migrate } from "../../workspace/migrate";
import { startMigrator } from "../../workspace/migrator";
import { safeName } from "../../workspace/paths";
import { filesBound } from "../../workspace/signed-in";
import { FENCE, IdbStore, openDb } from "../../notebook/stores.js";
import { toIpynb } from "../../notebook/ipynb.js";
import { typedKept } from "../../page/typed-kept";
import { toast } from "./dom";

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
  await typedKept((doc, id) => keepTyped(w, doc, id, open), filesBound(), () => toast("What was typed in this tab while another account was signed in here isn't brought into these files. It's still kept.", 12_000));
}

/** A notebook of `doc`, typed in a page of this tab that couldn't save it: made once, by its own id. */
async function keepTyped(w: Workspace, doc: any, id: string, open: (e: Entry) => void) {
  if (!w.main || w.quarantined || w.others) throw new Error("this browser's files aren't open");
  const ref = "typed-" + id, name = `${doc.name || "Untitled"} (your changes, not saved there)`;
  const { id: _i, rev: _r, updated: _u, baseRev: _b, share_id: _s, share_attempt: _a, ...rest } = doc;
  const store = new IdbStore(w.main, ref, { ...rest, name });
  await store.load();
  // (read back: a save the storage refused isn't thrown, and what was typed stays where it is then)
  const kept: any = await store.loadRecord();
  if (!kept) throw new Error(`"${name}" couldn't be written`);
  const made = await w.locked(async () => (await w.pathOf("notebook", ref)) ? null
    : w.adopt("/", safeName(kept.name), ".ipynb", { kind: "notebook", ref, mode: typeof kept.mode === "string" ? kept.mode : "python" }));
  if (made) toast(`What you typed while your files couldn't be opened is kept as "${kept.name}".`, 12_000, { label: "Open", run: () => open(made) });
}

const APART = "sagebrush-signed-out", BOARDS = "sagebrush-signed-out-boards", MOST = 50;
type Apart = { title: string; at: number; href?: string; notebook?: any };
/** The notebooks and boards made here while the files were closed, the newest first. */
async function madeApart(): Promise<Apart[]> {
  const out: Apart[] = [];
  try {
    const l = JSON.parse(localStorage.getItem(BOARDS) ?? "[]");
    if (Array.isArray(l)) for (const b of l) if (/^[0-9a-f]{12}$/.test(b?.id) && Number.isFinite(b.at)) out.push({ title: `${String(b.title || "Untitled board").slice(0, 200)}.board.json`, at: b.at, href: "/board/?doc=local:" + b.id });
  } catch {}
  try {
    // (looked for first: a browser that has none isn't given an empty one)
    if (!(await indexedDB.databases()).some((d) => d.name === APART)) return out;
    const db: IDBDatabase = await openDb(APART);
    try {
      const all: any[] = await new Promise((ok, no) => { const r = db.transaction("notebooks", "readonly").objectStore("notebooks").getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      for (const n of all) if (n?.id !== FENCE && Array.isArray(n?.cells) && n.cells.some((c: any) => c?.code?.trim())) out.push({ title: `${String(n.name || "Untitled").slice(0, 200)}.ipynb`, at: Number(n.updated) || 0, notebook: n });
    } finally { db.close(); }
  } catch (e) { console.warn("notebooks made while signed out:", e); }
  return out.sort((a, b) => b.at - a.at).slice(0, MOST);
}
/** What was made while the files here were closed, listed at the end of `box`, if anything was: a notebook is downloaded, a
 *  board opened on its page. */
export async function listApart(box: HTMLElement) {
  const l = await madeApart();
  if (!l.length || !box.isConnected) return;
  const ul = Object.assign(document.createElement("ul"), { className: "files-apart" });
  for (const x of l) {
    const a = Object.assign(document.createElement("a"), { textContent: x.title, title: x.notebook ? `Download ${x.title}` : x.title, href: x.href ?? "#" });
    if (x.notebook) a.onclick = (e) => {
      e.preventDefault();
      const f = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([toIpynb(x.notebook)], { type: "application/x-ipynb+json" })), download: safeName(x.title) });
      document.body.append(f); f.click(); f.remove();
      setTimeout(() => URL.revokeObjectURL(f.href), 10_000);
    };
    const li = document.createElement("li");
    li.append(a);
    ul.append(li);
  }
  box.append(Object.assign(document.createElement("div"), { textContent: "Made here while signed out:" }), ul);
}
