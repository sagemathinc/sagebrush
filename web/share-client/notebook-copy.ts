// Notebook copies on the shared page. Loaded with the workspace, never for a first visit just to read.
import type { Entry, GhSource, Workspace } from "../workspace/api";
import type { File, GhView, Loaded } from "./view";

export type Copy = { ws: Workspace; at: string; rev: number; entry: Entry; saved: unknown };
type Remember = (key: string, at: string | null, ref?: string | null) => void;
const NOTEBOOK = /\.(ipynb|py|sage)$/i;
// (and a GitHub copy's identity, by the same key: the notebook's ref, which a rename keeps, so a copy moved or renamed in
// the reader's files is still found, and one put in Trash, or another notebook at its path, isn't taken for it)
const GH_COPIES = "sagebrush-gh-copies";
export const ghCopies = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(GH_COPIES) ?? "{}") ?? {}; } catch { return {}; } };
const rememberGh = (key: string, ref: string | null) => { const all = ghCopies(); if (ref) all[key] = ref; else delete all[key]; try { localStorage.setItem(GH_COPIES, JSON.stringify(all)); } catch {} };

// (a GitHub copy's source, as recorded in the reader's files (workspace ghSource): this repository's file `f`?)
const ghSrc = (gh: GhView, f: File, left: File[] = []): GhSource => ({ owner: gh.listing.owner, repo: gh.listing.repo, ref: gh.listing.ref, commit: gh.listing.commit,
  path: f.path, listed: (f.gitSha1 ?? f.sha256)!, left: left.map((x) => x.path) });
const sameRepo = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const ghIsCopyOf = (gh: GhView, src: GhSource | undefined, f: File) => !!src && sameRepo(src.owner, gh.listing.owner) && sameRepo(src.repo, gh.listing.repo) && src.path === f.path;
const inTrash = (e: Entry) => !!e.trashed || e.path === "/Trash" || e.path.startsWith("/Trash/");
// (whether `e` is the reader's copy of the GitHub notebook `f`: a notebook, not in Trash, whose recorded source is
// this repository's file)
const ghCopyIs = async (gh: GhView, ws: Workspace, e: Entry | undefined, f: File) =>
  !!e && e.kind === "notebook" && !!e.ref && !inTrash(e) && ghIsCopyOf(gh, await ws.ghSource("notebook", e.ref).catch(() => undefined), f);

// A shared chapter's lookup, legacy path binding and creation all use the same lock. Read
// the record inside it: what this tab showed when it opened can be several copies behind.
export function withCopy<T>(c: Loaded, work: () => Promise<T>): Promise<T> {
  return !c.kind && navigator.locks?.request ? navigator.locks.request("sagebrush-share-copies", work) : work();
}

/** Look up both on return and at the press. Earlier shares had only a path. Bind that path
 * once, with the files open. A known ref never falls back to whatever is at the old path. */
export async function findCopy(ws: Workspace, key: string, at: string | undefined, ref: string | undefined,
  c: Loaded, f: File, remember: Remember) {
  if (!at && !ref) return;
  const gh = c.gh;
  if (gh) ref = ghCopies()[key];
  const p = ref ? await ws.pathOf("notebook", ref) : gh ? undefined : at;
  const e = p ? await ws.stat(p) : undefined;
  if (ref && p && e?.ref !== ref) throw new Error("Your copy moved. Reload to see it.");
  if (!e?.ref || e.kind !== "notebook" || inTrash(e) || (gh && !(await ghCopyIs(gh, ws, e, f)))) {
    if (!c.kind) throw Object.assign(new Error(e && inTrash(e) ? "Your copy is in Trash." : "Your copy is gone."),
      { code: "missing", identity: ref ?? at });
    remember(key, null);
    if (gh) rememberGh(key, null);
    return;
  }
  if (e.path !== at || (!ref && !c.kind)) remember(key, e.path, c.kind ? null : e.ref);
  return e;
}

/** expect checks identity under the workspace lock, even if a second move occurs after pathOf. */
export async function saveCopy(copy: Copy, content: unknown) {
  const { ws, entry } = copy;
  const at = await ws.pathOf("notebook", entry.ref!);
  if (!at) throw new Error("Your copy is gone");
  // A rename may have advanced the revision to change the title. Only accept that revision
  // when everything this save could replace still matches our last saved document.
  let base = copy.rev;
  if (at !== copy.at) {
    const r = await ws.read(at);
    if (r.entry.ref === entry.ref && sameDoc(r.content, copy.saved)) base = r.rev;
  }
  const saved = await ws.write(at, content, { base, expect: entry });
  copy.saved = content;
  copy.at = at;
  copy.rev = saved.rev;
}

/** Leave Back pointing at the chapter actually open, keeping the version and the rest of the address. */
export function openCopy(ref: string, chapter: string | null) {
  if (chapter) {
    const u = new URL(location.href);
    if (u.searchParams.get("f") !== chapter) {
      u.searchParams.set("f", chapter);
      history.replaceState(history.state, "", u);
    }
  }
  location.href = `/?nb=${encodeURIComponent(ref)}`;
}

// (the copy: the notebook at <folder>/<its path>, and every data file of the collection beside it, unless the reader
// already has one there (theirs is kept); made once, on the first edit)
export async function makeCopy(ws: Workspace, c: Loaded, f: File, doc: any, key: string, base: string,
  fetchChecked: (f: File) => Promise<ArrayBuffer>, remember: Remember) {
  const gh = c.gh;
  const folder = gh ? `/GitHub/${gh.listing.owner}/${gh.listing.repo}` : base, at = `${folder}/${f.path}`.replace(/\.(py|sage)$/i, ".ipynb");
  const mk = async (dir: string) => { if (!(await ws.stat(dir))) await ws.mkdir(dir); };
  const dirs = (q: string) => q.split("/").slice(1, -1).map((_, i, a) => "/" + a.slice(0, i + 1).join("/"));
  const { rev: _r, id: _i, ...rest } = doc;
  // (a GitHub notebook's copy takes the files of its own folder and the folders under it, at most GH_COPY_FILES of them
  // and GH_COPY_BYTES in all; the rest stay on GitHub, recorded with the copy, whose line names them)
  const data = gh ? ghCopyFiles(f, c.manifest.files) : { take: c.manifest.files, left: [] as File[] };
  // (a GitHub notebook's copy is made by one tab at a time (Web Locks): a copy another tab made meanwhile, its source
  // recorded with it, is the one copy, and this tab's change is a conflict, said, never a second copy beside it)
  const locks = (navigator as any).locks;
  const oneTab = <T,>(g: () => Promise<T>): Promise<T> => (gh && locks && typeof locks.request === "function" ? locks.request("sagebrush-gh-copy", g) : g());
  const placed = await oneTab(async () => {
    for (const d of dirs(at)) await mk(d);
    let target = at;
    for (let n = 2; ; n++) {
      const e = await ws.stat(target);
      if (!e) break;
      if (gh && (await ghCopyIs(gh, ws, e, f))) return { target, ref: e.ref!, theirs: true };
      target = at.replace(/(\.ipynb)$/i, ` (${n})$1`);
    }
    const e = await ws.create(target, { content: rest });
    if (gh && e.ref) await ws.setGhSource("notebook", e.ref, ghSrc(gh, f, data.left));
    return { target, ref: e.ref, theirs: false };
  });
  const target = placed.target;
  if (gh && placed.ref) rememberGh(key, placed.ref);
  // (the revision later saves are based on: the one read now, taken only if it holds exactly what this tab wrote;
  // one another tab wrote meanwhile is a conflict, its contents kept, never written over (the correctness review B1-COPY-1))
  const made = await ws.read(target);
  const ours = !placed.theirs && made.entry.ref === placed.ref && sameDoc(made.content, rest);
  if (!placed.theirs) for (const d of data.take) {
    if (NOTEBOOK.test(d.path)) continue;
    const q = `${folder}/${d.path}`;
    if (await ws.stat(q)) continue;
    for (const x of dirs(q)) await mk(x);
    const e = await ws.create(q, { content: new Uint8Array(await fetchChecked(d)) });
    if (gh && e.fid) await ws.setGhSource("file", e.fid, ghSrc(gh, d));
  }
  remember(key, target, c.kind ? null : placed.ref);
  // (the copy already there: this tab's first edit isn't written into it, and the reader is told it is there, whichever
  // tab or visit made it)
  if (placed.theirs) throw Object.assign(new Error(`${target} is already the copy`), { code: "theirs" });
  if (!ours) throw Object.assign(new Error(`${target} was changed elsewhere`), { code: "conflict" });
  return { ws, at: target, rev: made.rev, entry: made.entry, saved: made.content };
}

// (a notebook as written: all of it, cells with their outputs, its language, its metadata, everything a later save
// replaces; key order aside.  Not the store's own envelope, which the workspace sets on every write (the revision,
// the journal's marks, the autosave's id, and the name, from the path): the correctness review B1-COPY-1.  Every field
// IdbStore.save leaves out of a record is here: test-share-copy-race.mjs reads them from stores.js)
const canon = (v: any): any => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
const asWritten = (d: any) => {
  const { id: _i, rev: _r, updated: _u, baseRev: _b, j: _j, hash: _h, unjournaled: _n, stampOf: _s, name: _m, at: _a, from: _f, proof: _p, historyAutosaveId: _aId, ...rest } = d ?? {};
  return JSON.stringify(canon({ ...rest, cells: rest.cells ?? [], mode: rest.mode ?? "python" }));
};
const sameDoc = (a: any, b: any) => asWritten(a) === asWritten(b);

export const GH_COPY_FILES = 20, GH_COPY_BYTES = 10e6;
/** what a copy of `f` takes from its own folder and the folders under it (data/x.csv too), within the copy's limits,
 * and what stays on GitHub (said, never dropped silently); other notebooks are left for their own copies */
function ghCopyFiles(f: File, files: File[]) {
  const dir = f.path.slice(0, f.path.lastIndexOf("/") + 1);
  const take: File[] = [], left: File[] = [];
  let bytes = 0;
  // (the folder's own files first, then each level below: a cap reached in data/ never leaves out what sits beside it)
  const depth = (p: string) => p.split("/").length;
  for (const d of [...files].sort((x, y) => depth(x.path) - depth(y.path) || (x.path < y.path ? -1 : 1))) {
    if (d === f || !d.path.startsWith(dir) || NOTEBOOK.test(d.path)) continue;
    if (take.length < GH_COPY_FILES && bytes + d.size <= GH_COPY_BYTES) { take.push(d); bytes += d.size; } else left.push(d);
  }
  return { take, left };
}
