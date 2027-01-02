// What this browser kept before its files were listed, or while they were closed: shown here too, as the notebook page and
// the boards' page have it. Nothing is deleted, and nothing is brought in twice.
// - Notebooks, data files and boards from before there was a list of files: listed (workspace/migrate.ts), their bytes
//   moved beside the list a little at a time (workspace/migrator.ts).
// - What was typed in a page of this tab that couldn't open the files: a notebook of its own (web/page/typed-kept.ts). Typed
//   while they were closed, it's made only if the person says so.
// - What was typed in a notebook and not saved before it was moved away or deleted elsewhere: a notebook of its own beside where
//   it was (web/page/cells-kept.ts). One that's still here has it put back as it's opened.
// - What was typed in an open note of a whiteboard and is kept apart from it: in the whiteboard (notes-left.ts).
// - Notebooks and boards made while the files here were closed, an account's that wasn't signed in: kept apart from that
//   account's, so they're listed only while its files are closed (listApart), never among them. With the account in, a line
//   says where they are (apartLine).
// A file of its own (/agents/older-files.js, web/build.ts), fetched once the page is idle, or when its Files say that they're
// closed: loadOlder.
// The site's count of active users is in it too, as this is read once in every visit when the page is idle, and the count is
// for the notebook page and this one together: one note, so a browser that opens both is counted once.
import "../../active";
import type { Entry, Workspace } from "../../workspace/api";
import { migrate } from "../../workspace/migrate";
import { startMigrator } from "../../workspace/migrator";
import { nameOf, parentOf, safeName, TRASH } from "../../workspace/paths";
import { filesBound, signedInHere } from "../../workspace/signed-in";
import { FENCE, openDb } from "../../notebook/stores.js";
import { toIpynb } from "../../notebook/ipynb.js";
import { keptApart, keptNotebooks } from "../../page/cells-kept";
import { typedKept } from "../../page/typed-kept";
import type { toast, toastKept } from "./dom";
import { notesLeft } from "./notes-left";

/** What is the page's own: `open` shows one of the files */
type Bring = { open: (e: Entry) => void; toast: typeof toast; toastKept: typeof toastKept };
/** `w`, just opened, given what was kept before. */
export async function bringOlder(w: Workspace, page: Bring) {
  const { toast, toastKept } = page;
  const here = () => !w.closed && !w.others && !w.quarantined;
  if (!here()) return;
  try {
    const r = await migrate(w, localStorage, { proceed: here });
    if (r.full) toast(`Some older files of this browser aren't listed: ${r.full}. They're still kept.`, 12_000);
  } catch (e) { console.warn("older files:", e); }
  if (!here()) return;
  void startMigrator(w);
  await notesLeft(w, page).catch((e) => console.warn("typed in a note:", e));
  let said = false;
  await typedKept((doc, id) => keepTyped(w, doc, id, page), filesBound(),
    () => { if (!said) toastKept("What was typed in this tab while another account was signed in here isn't brought into these files. It's still kept."); said = true; },
    (doc, take) => toastKept(`"${String(doc.name || "Untitled").slice(0, 200)}" was changed in this tab while you were signed out. It isn't in your files.`, take, "Add it"));
  await typedElsewhere(w, page);
}

/** What was typed in notebooks that aren't here any more, and not saved in them: a notebook each, with the rest as it was last
 *  stored, if the Trash has it. */
async function typedElsewhere(w: Workspace, page: Bring) {
  const kept = keptNotebooks();
  if (!kept.length) return;
  const here = await w.list("/", { recursive: true }), refs = new Set(here.map((e) => e.ref)), paths = new Set(here.map((e) => e.path)), trash = await w.list(TRASH, { recursive: true });
  // (each by itself: one that can't be made stays kept, and keeps no other)
  for (const ref of kept) if (!refs.has(ref)) try {
    const old = trash.find((e) => e.kind === "notebook" && e.ref === ref), was = old && await w.contents(old);
    await keptApart(ref, (was?.cells ?? []) as { id: string; code: string }[], (cells, path, id) => keepTyped(w, { ...was, name: nameOf(path).replace(/\.ipynb$/i, ""), cells }, id, page, paths.has(parentOf(path)) ? parentOf(path) : "/", (name) => `What you typed in ${nameOf(path)} wasn't saved before it was moved or deleted. It's kept as "${name}".`).catch((e) => {
      page.toastKept(`What you typed in ${nameOf(path)} isn't in your files yet: ${String(e?.message ?? e).slice(0, 200)}. This browser still keeps it.`);
      throw e;
    }));
  } catch (e) { console.warn("typed text:", e); }
}

/** A notebook of `doc`, typed in a page of this tab that couldn't save it: made once, by its own id. */
async function keepTyped(w: Workspace, doc: any, id: string, { open, toastKept }: Bring, folder = "/", says = (name: string) => `What you typed while your files couldn't be opened is kept as "${name}".`) {
  if (!w.main || w.quarantined || w.others) throw new Error("this browser's files aren't open");
  const ident = "typed-" + id, name = safeName(`${String(doc.name || "Untitled").slice(0, 160)} (your changes, not saved there)`);
  const { id: _i, rev: _r, updated: _u, baseRev: _b, share_id: _s, share_attempt: _a, share_kind: _k, share_attempt_kind: _ak, share_before: _sb, ...content } = doc;
  let made: Entry | null | undefined;
  for (let i = 1; made === undefined; i++) {
    try { made = await w.createTyped(`${folder === "/" ? "" : folder}/${name}${i > 1 ? ` (${i})` : ""}.ipynb`, content, typeof doc.mode === "string" ? doc.mode : "python", ident); }
    catch (e) { if ((e as { code?: string }).code !== "exists" || i >= 1000) throw e; }
  }
  // (null: made before, of another tab's copy of the same kept text)
  const e = made;
  if (e) toastKept(says(nameOf(e.path).replace(/\.ipynb$/i, "")), () => open(e));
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
async function downloadApart(id: string, say: typeof toast) {
  const n: any = await apart((st, done) => { const r = st.get(id); r.onsuccess = () => done(r.result); });
  if (!n) return say("It isn't kept in this browser any more.", 6_000);
  // (its name cut, never its extension)
  const f = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([toIpynb(n)], { type: "application/x-ipynb+json" })), download: safeName(n.name, 194) + ".ipynb" });
  document.body.append(f); f.click(); f.remove();
  setTimeout(() => URL.revokeObjectURL(f.href), 10_000);
}
/** What was made while the files here were closed, listed at the end of `box`, if anything was: a notebook is downloaded, a
 *  board opened on its page. */
export async function listApart(box: HTMLElement, say: typeof toast) {
  const l = await madeApart();
  if (!l.length || !box.isConnected) return;
  const ul = Object.assign(document.createElement("ul"), { className: "files-apart" });
  for (const { title, href, notebook } of l) {
    const a = Object.assign(document.createElement("a"), { textContent: title, title: notebook ? `Download ${title}` : title, href: href ?? "#" });
    if (notebook) a.onclick = (e) => { e.preventDefault(); downloadApart(notebook, say).catch((err) => say(`Not downloaded: ${String(err?.message ?? err).slice(0, 200)}`, 6_000)); };
    const li = document.createElement("li");
    li.append(a);
    ul.append(li);
  }
  box.append(Object.assign(document.createElement("div"), { textContent: "Made here while signed out:" }), ul);
}
const HID = "sb-apart-line-hid";
/** With the files open (`box`: theirs): that something was made here while they were closed, and where it is. None of it is
 *  named: it may be another person's. Its ✕ hides it, till more is made. */
export async function apartLine(box: HTMLElement, say: typeof toast) {
  const l = await madeApart(), newest = l[0]?.at ?? 0;
  box.querySelector(":scope > .files-apart-line")?.remove();
  if (!l.length || !box.isConnected || box.classList.contains("locked")) return;
  try { if (Number(localStorage.getItem(HID)) >= newest) return; } catch {}
  const line = Object.assign(document.createElement("div"), { className: "files-apart-line" }), p = document.createElement("span");
  if (signedInHere()) p.textContent = "Notebooks and boards made here while signed out are kept apart. Sign out to see them.";
  else void listApart(p, say);
  const x = Object.assign(document.createElement("button"), { type: "button", textContent: "✕", title: "Hide" });
  x.setAttribute("aria-label", "Hide");
  x.onclick = () => { try { localStorage.setItem(HID, String(newest)); } catch {} line.remove(); };
  line.append(p, x);
  box.append(line);
}
