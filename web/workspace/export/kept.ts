// Text of this browser's .tex files that isn't in them: the LaTeX editor keeps each edit as a draft of its own till its file
// has it (latex/drafts.ts), so one closed, or reloaded, before its save leaves the draft, which its next opening brings back.
// An export has the files only; it names these (agents/page/download-all.ts). Everything here is only looked at: nothing is
// fetched, stored, marked as used or cleared away.
import type { Draft } from "../../latex/autosave";
import { draftOf, found, LS_PREFIX, OVER, overUpTo } from "../../latex/drafts";
import type { Workspace } from "../api";

const AGAIN_MS = 1000, OPEN_MS = 5000;

/** What opening the file does with its text (latex/autosave.ts recover): `open`: puts it in, and it's saved; `ask`: asks
 *  whether to keep it or the file's; `several`: keeps each one as a version, none chosen. */
export type NotSaved = { path: string; how: "open" | "ask" | "several" };
/** `whole`: all of it could be looked at; false: there may be more than `files`. */
export type TexNotSaved = { files: NotSaved[]; whole: boolean };

/** Each document's drafts, by the id they're kept under. */
async function drafts() {
  const by = new Map<string, Draft[]>(), here: Draft[] = [], there: Draft[] = [], cut = new Map<string, number>(); // (up to where each writer's are over, as the database says)
  let whole = true;
  const add = (to: Draft[], v: unknown) => { const fid = (v as { fid?: unknown } | null)?.fid, d = typeof fid === "string" ? draftOf(v, fid) : null; if (d) to.push(d); };
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(LS_PREFIX)) try { add(here, JSON.parse(localStorage.getItem(k) ?? "null")); } catch {}
  }
  // (each in the database too, and a large one only there: one only a browser that had a draft has, never made here)
  await new Promise<void>((done) => {
    let made = false;
    const r = indexedDB.open("sagebrush-tex-drafts"), end = (ok: boolean) => { clearTimeout(late); whole &&= ok; done(); }, late = setTimeout(end, OPEN_MS, false);
    r.onupgradeneeded = () => { made = true; r.transaction!.abort(); };
    r.onerror = () => end(made);
    r.onsuccess = () => {
      const db = r.result, over = (ok: boolean) => { db.close(); end(ok); };
      try {
        const q = db.transaction("drafts", "readonly").objectStore("drafts").openCursor();
        q.onsuccess = () => { const c = q.result; if (c) { if (c.value?.fid === OVER) cut.set(c.value.writerId, c.value.gen); else add(there, c.value); c.continue(); } else over(true); };
        q.onerror = () => over(false);
      } catch { over(false); }
    };
  });
  for (const d of found(here, there, (d) => Math.max(overUpTo(localStorage, d.fid, d.writerId), cut.get(`${d.fid}:${d.writerId}`) ?? 0))) by.set(d.fid, [...(by.get(d.fid) ?? []), d]);
  return { by, whole };
}

const plain = (s: string) => s.replace(/\r\n?/g, "\n");
async function differing(ws: Workspace, older: (path: string) => Promise<string>): Promise<TexNotSaved> {
  const { by, whole } = await drafts(), of = new Map<string, Draft[]>(), files: NotSaved[] = [];
  const put = (path: string, ds: Draft[]) => of.set(path, [...(of.get(path) ?? []), ...ds]);
  let all = whole;
  for (const [fid, ds] of by) {
    const at = await ws.pathOfFile(fid);
    if (at.ok) put(at.path, ds);
    // (kept when the page knew a file by its name only, under an id made of that: the file of that name finds it)
    else for (const path of new Set(ds.map((d) => d.path))) if (await older(path) === fid) put(path, ds);
  }
  for (const [path, ds] of of) try {
    // (of each writer its latest, as the editor takes them)
    const best = new Map<string, Draft>();
    for (const d of ds) if (!(best.get(d.writerId)?.gen! >= d.gen)) best.set(d.writerId, d);
    const e = await ws.stat(path);
    // (not on this device: the export has nothing of it, and lists it)
    if (e?.kind !== "file" || e.remote) continue;
    const c: unknown = await ws.contents(e);
    if (c === undefined) continue;
    // (as the editor reads it, a mark at its start kept: latex/save.ts)
    const now = plain(typeof c === "string" ? c : new TextDecoder("utf-8", { ignoreBOM: true }).decode(c as Uint8Array));
    const live = [...best.values()].filter((d) => plain(d.text) !== now);
    if (live.length) files.push({ path, how: live.length > 1 ? "several" : live[0].down || live[0].baseRev !== (e.rev ?? 0) ? "ask" : "open" });
  } catch { all = false; }
  return { files, whole: all };
}
/** The .tex files here with typed text that isn't in them. `older`: the id a file of that name was known by before. */
export async function texNotSaved(ws: Workspace, older: (path: string) => Promise<string>): Promise<TexNotSaved> {
  const first = await differing(ws, older);
  if (!first.files.length) return first;
  // (typed in just now, in another tab say: saved within the second)
  await new Promise((r) => setTimeout(r, AGAIN_MS));
  const { files, whole } = await differing(ws, older);
  return { files: files.sort((a, b) => (a.path < b.path ? -1 : 1)), whole };
}
