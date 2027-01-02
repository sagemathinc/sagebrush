// A saved copy read back whole from its store and compared with the folder it's of, before that goes from the disk
// (host/docs/drive.md, "Put away"). Everything the copy names is fetched and opened as another computer would, with nothing kept from
// the save; every byte is compared with the disk's, and each name on either side has to be on the other. It changes nothing.
//   By `sums` (the usual way) no file's contents are fetched: the disk's bytes are cut as the core cuts them, and the sum of each part has to be the
// one that this version names; and each piece that the index names has to lie in the store with its length. That the pieces are whole is
// what the save looked at before it sent them, and what the second copy's word is about (away-word.ts). What can't be read, on the line or in the
// copy, is thrown: only what was compared is called the same.
import { randomInt } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readlinkSync, readSync, realpathSync, type BigIntStats } from "node:fs";
import { join } from "node:path";
import { partsOf, type Core } from "../../../web/workspace/cloud-core.ts";
import { openAbout } from "./about.ts";
import { treeFiles, treeOf, treeSaved, type TreeFile } from "./away-tree.ts";
import { sha256, storeList, type StoreList } from "./away-store.ts";
import { PIECE } from "./large.ts";
import { plainName } from "./restore.ts";
import type { VolumeStore } from "./s3.ts";
import { openWith, parseHead, SaveError } from "./save.ts";
import { FILE_MAX, WHOLE_MAX } from "./walk.ts";

/** gone: in the copy, not here. new: here, not in the copy. kind: a file here, a folder there, or the like. changing: it was written while it was
 *  read. unread: the disk doesn't give it */
export type DiffersWhy = "gone" | "new" | "kind" | "bytes" | "time" | "rights" | "link" | "changing" | "unread";
export type Compared = { same: boolean; /** when it was begun: what was changed later isn't in the copy */ at: number; files: number; bytes: number; folders: number; links: number; differs: { path: string; why: DiffersWhy }[]; differsTotal: number; /** over all of them, in any order: more may differ than `differs` names */ differsSum?: string;
  /** with `sums`: all that lies in the store, for the second copy's word to be held against; and HEAD's number */
  store?: StoreList; generation?: number;
  /** …and with `pick`: files of it chosen by chance */
  picked?: Picked };
/** open: small ones for a browser of the person's to open, with their sums as they are here. bring: what comes back over the line (away-sample.ts):
 *  all of a small folder; of any other some small files, the smallest among them, and the two `ends` of the largest */
export type Picked = { open: { path: string; size: number; sha256: string }[]; bring: { files: { path: string; size: number }[]; ends: { path: string; size: number } | null } };
export type CompareJob = {
  folder: string; password: string;
  /** the version it has to be, and the store's HEAD must name it: the one that is held, not whichever is newest */
  version: string;
  /** paths in the folder that the person said may be left out */
  leave: string[];
  /** git worktrees in it ("": itself): what their repositories keep of them has to be in the copy too, as it is now */
  trees?: string[];
  /** the look at the folder (away-look.ts) before and after, by its number: `id`, or it isn't the same. Without it (a folder just brought back)
   *  nothing says that it wasn't changed meanwhile */
  look?: { id: string; of: () => Promise<string> };
  /** no file's contents are fetched: the sums of its parts are compared, and what lies in the store */
  sums?: boolean;
  /** …and files chosen, by this computer and after the save, which nobody is told before */
  pick?: boolean;
};
export type CompareOptions = { store: VolumeStore; core: Core; signal?: AbortSignal; progress?: (p: { files: number; bytes: number; ofFiles: number; ofBytes: number }) => void;
  /** (tests only) files over so many bytes a part at a time; something done once a file was opened here */
  over?: number; max?: number; opened?: (path: string) => void };

const OPEN = { files: 3, each: 1 << 20 }, BRING = { files: 18, bytes: 100_000_000, each: 4 << 20 };
/** `n` of them by chance */
const some = <T>(l: T[], n: number): T[] => { const a = l.slice(); for (let i = 0; i < Math.min(n, a.length); i++) { const k = i + randomInt(a.length - i); [a[i], a[k]] = [a[k], a[i]]; } return a.slice(0, n); };
const CACHE_MAX = 64 << 20, DEPTH_MAX = 200, NAMED = 50, PIECES = 16, ENDS = 16;
type Kept = { name: string; type: string; size: number; mode: number; mtime_ms: number; target?: string };

export async function compareAway(job: CompareJob, o: CompareOptions): Promise<Compared> {
  const { store } = o, large = o.over ?? FILE_MAX, leave = new Set(job.leave), root = realpathSync(job.folder);
  const at = Date.now(), before = job.look ? await job.look.of() : null;
  const read = await store.get("HEAD");
  if (!read) throw new SaveError("broken", "there's no saved copy there");
  const head = parseHead(read.body);
  if (head.snapshot !== job.version) throw new SaveError("broken", "the saved copy isn't the version that is to be compared");
  const config = await store.get("repo/config");
  if (!config) throw new SaveError("broken", "the saved copy has no configuration");
  const { repo } = await openWith(store, o.core, config.body, job.password), big = repo.parts, packs = new Map<string, Uint8Array>();
  let held = 0;
  const fetch = partsOf(async (k: string) => {
    const had = packs.get(k);
    if (had) { packs.delete(k); packs.set(k, had); return had; }
    o.signal?.throwIfAborted();
    const r = await store.get(`repo/${k}`);
    if (!r) throw Object.assign(new Error("not there"), { status: 404 });
    packs.set(k, r.body); held += r.body.length;
    for (const [x, y] of packs) { if (held <= CACHE_MAX || x === k) break; packs.delete(x); held -= y.length; }
    return r.body;
  });
  await repo.loadIndex(head.index, fetch);
  const snap = await repo.snapshot(head.snapshot, fetch);

  if (!snap.whole) throw new SaveError("broken", "that isn't the copy of a folder that is put away");
  const out: Compared = { same: false, at, files: 0, bytes: 0, folders: 0, links: 0, differs: [], differsTotal: 0 };
  const sums: string[] = [];
  const differs = (path: string, why: DiffersWhy) => { out.differsTotal++; sums.push(sha256(Buffer.from(`${why} ${path}`))); if (out.differs.length < NAMED) out.differs.push({ path, why }); };

  // ---- what the repositories of its worktrees keep of them
  const said = job.trees?.length && head.about !== undefined ? await openAbout(job.password, { host: head.host, snapshot: head.snapshot }, head.about) : null, trees = said?.trees;
  const repositories = async () => { for (const path of job.trees ?? []) {
    const i = trees?.of.findIndex((t) => t.path === path) ?? -1, at = treeOf(join(root, path)), called = `${path ? `${path}/` : ""}.git`;
    if (i < 0 || !at || trees!.of[i].at !== at) { differs(called, i < 0 ? "new" : "gone"); continue; }
    const there = new Map<string, TreeFile>((await treeSaved(repo, trees!.snapshot, i, fetch)).map((f) => [f.name, f]));
    let here: TreeFile[]; try { here = treeFiles(at); } catch { differs(called, "unread"); continue; }
    for (const f of here) { const c = there.get(f.name); there.delete(f.name); if (!c) differs(`${called}/${f.name}`, "new"); else if (!Buffer.from(c.bytes).equals(f.bytes)) differs(`${called}/${f.name}`, "bytes"); }
    for (const n of there.keys()) differs(`${called}/${n}`, "gone");
  } };

  // ---- every piece that the index names lies there, as long as it says
  if (job.sums) {
    if (!repo.look) throw new SaveError("broken", "this program can't look through a saved copy");
    // (one that this program's own saves didn't look at before they sent it proves nothing: a new store is to be made for the folder)
    if (head.opened !== 1) throw new SaveError("broken", "not every piece of the saved copy was opened before it was sent");
    const l = await storeList(store);
    // (HEAD is what all of this was opened by)
    if (l.head.etag !== read.etag) throw new SaveError("moved", "something else saved there meanwhile");
    for (const p of await repo.look([job.version, ...(trees ? [trees.snapshot] : [])], fetch)) if (l.sizes.get(`repo/data/${p.id.slice(0, 2)}/${p.id}`) !== p.bytes) throw new SaveError("broken", "a piece of the saved copy isn't in its store as it should be");
    for (const id of head.index) if (!l.sizes.has(`repo/index/${id}`)) throw new SaveError("broken", "a list of the saved copy isn't in its store");
    // (the list was made anew as steps came and went: each piece itself says, at its end, what is in it and where)
    if (!repo.tables || !repo.ends) throw new SaveError("broken", "this program can't look at a saved copy's pieces");
    const ends = await repo.tables(fetch);
    for (let i = 0; i < ends.length; i += ENDS) {
      o.signal?.throwIfAborted();
      const got = await Promise.all(ends.slice(i, i + ENDS).map(async ({ id, from, bytes }) => { const end = await store.part(`repo/data/${id.slice(0, 2)}/${id}`, from, bytes); if (!end) throw new SaveError("broken", "a piece of the saved copy isn't in its store"); return { id, end }; }));
      if ((await repo.ends(got)).length) throw new SaveError("broken", "a piece of the saved copy isn't what its list says");
    }
    if ([job.version, ...(trees ? [trees.snapshot] : [])].some((v) => !l.sizes.has(`repo/snapshots/${v}`))) throw new SaveError("broken", "the version isn't in its store");
    out.store = l; out.generation = head.generation;
  }

  // ---- the names, on both sides; a folder of one side only is named once, not all that's in it
  const files: { path: string; n: Kept }[] = [], dirs = [""];
  let ofBytes = 0;
  /** a folder's own rights and time, where the copy has them */
  const own = (p: string, n: Pick<Kept, "mode" | "mtime_ms">) => {
    try { const s = lstatSync(join(root, p)); if ((s.mode & 0o7777) !== (n.mode & 0o7777)) differs(p || ".", "rights"); else if (Math.floor(s.mtimeMs) !== n.mtime_ms) differs(p || ".", "time"); } catch { differs(p || ".", "unread"); }
  };
  { const n = await repo.node!(snap, "", fetch); if (!n) throw new SaveError("broken", "the saved copy doesn't say what the folder itself is"); own("", n); }
  const kindHere = (s: BigIntStats) => (s.isFile() ? "file" : s.isDirectory() ? "dir" : s.isSymbolicLink() ? "symlink" : "other");
  while (dirs.length) {
    o.signal?.throwIfAborted();
    const d = dirs.pop()!, there = new Map<string, Kept>();
    for (const n of (await repo.list(snap, d, fetch)) as unknown as Kept[]) {
      if (!plainName(n.name) || there.has(n.name)) throw new SaveError("broken", "the saved copy has a name that can't be a file's");
      there.set(n.name, n);
    }
    let here: string[];
    try { here = readdirSync(join(root, d)); } catch { differs(d || ".", "unread"); continue; }
    const path = (n: string) => (d ? `${d}/${n}` : n);
    for (const name of here.sort()) if (!there.has(name) && !leave.has(path(name))) differs(path(name), "new");
    const has = new Set(here);
    for (const [name, n] of there) {
      const p = path(name);
      let st: BigIntStats | null = null;
      if (has.has(name)) try { st = lstatSync(join(root, p), { bigint: true }); } catch {}
      if (!st) { differs(p, "gone"); continue; }
      if (kindHere(st) !== n.type) { differs(p, "kind"); continue; }
      if (n.type === "dir") { if (p.split("/").length > DEPTH_MAX) throw new SaveError("broken", "the saved copy is too deep"); out.folders++; own(p, n); dirs.push(p); }
      else if (n.type === "symlink") { let to: Buffer | null = null; try { to = readlinkSync(join(root, p), { encoding: "buffer" }); } catch {} if (!to || !to.equals(Buffer.from(n.target ?? ""))) differs(p, "link"); else out.links++; }
      else { files.push({ path: p, n }); ofBytes += n.size; if (files.length > 2 * (o.max ?? WHOLE_MAX)) throw new SaveError("many", "the saved copy has too many files"); }
    }
  }

  if (job.pick) {
    const l = files.map((f) => ({ path: f.path, size: f.n.size })), all = ofBytes <= BRING.bytes, least = l.reduce<(typeof l)[number] | null>((a, b) => (a && a.size <= b.size ? a : b), null), most = l.reduce<(typeof l)[number] | null>((a, b) => (a && a.size >= b.size ? a : b), null);
    // (one with something in it, where there is one: an empty file says little)
    const small = l.filter((f) => f.size <= OPEN.each), full = small.filter((f) => f.size), bring = all ? l : [...new Set([...(least ? [least] : []), ...some(l.filter((f) => f.size <= BRING.each), BRING.files)])];
    out.picked = { open: some(full.length ? full : small, OPEN.files).map((f) => ({ ...f, sha256: "" })), bring: { files: bring, ends: all || !most || most.size <= large || !big ? null : most } };
  }

  // ---- the files, every byte
  /** the disk's own bytes from `at` on, into `b`: how many there were */
  const fill = (fd: number, b: Uint8Array, at: number) => { let n = 0; while (n < b.length) { const r = readSync(fd, b, n, b.length - n, at + n); if (r <= 0) break; n += r; } return n; };
  let seen = 0, seenBytes = 0;
  const tell = (more = 0) => o.progress?.({ files: seen, bytes: seenBytes + more, ofFiles: files.length, ofBytes });
  tell();
  for (const { path, n } of files) {
    o.signal?.throwIfAborted();
    // (first what the copy has: whatever goes wrong there isn't this disk's)
    const pieces = n.size > large && big ? await big.pieces(snap, path, fetch) : null, whole = pieces || job.sums ? null : await repo.read(snap, path, fetch);
    if (whole && whole.length !== n.size) throw new SaveError("broken", "a file in the saved copy is shorter or longer than it says");
    // (each of them is found through the index, or it could never be read)
    if (pieces && job.sums && (await big!.missing(pieces.map((x) => x.id))).length) throw new SaveError("broken", "a part of a file isn't in the saved copy");
    if (pieces && pieces.reduce((s, x) => s + x.bytes, 0) !== n.size) throw new SaveError("broken", "a file in the saved copy is shorter or longer than it says");
    let fd = -1, why: DiffersWhy | null = null;
    try {
      fd = openSync(join(root, path), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      const was = fstatSync(fd, { bigint: true });
      o.opened?.(path);
      if (!was.isFile()) why = "kind";
      else if (Number(was.size) !== n.size) why = "bytes";
      else if (whole) { const b = Buffer.alloc(whole.length); if (fill(fd, b, 0) !== b.length || !b.equals(whole)) why = "bytes"; }
      else if (!pieces) { const b = new Uint8Array(n.size); if (fill(fd, b, 0) !== b.length || !(await repo.holds(snap, path, b, fetch).catch((e) => { throw new Line(e); }))) why = "bytes"; }
      else if (job.sums) for (let i = 0, at = 0, b = new Uint8Array(PIECE); i < pieces.length && !why; i++) {
        const mine = pieces[i].bytes <= b.length ? b.subarray(0, pieces[i].bytes) : new Uint8Array(pieces[i].bytes);
        if (fill(fd, mine, at) !== mine.length || sha256(mine) !== pieces[i].id) why = "bytes";
        at += mine.length;
        if (i % PIECES === PIECES - 1) { tell(at); await new Promise<void>((r) => setImmediate(r)); o.signal?.throwIfAborted(); }
      }
      else for (let i = 0, at = 0; i < pieces!.length && !why; i += PIECES) {
        o.signal?.throwIfAborted();
        const some = pieces!.slice(i, i + PIECES), b = await big!.part(some.map((x) => x.id), fetch).catch((e) => { throw new Line(e); });
        // (what isn't compared isn't the same: with the lengths looked at above, all of the file is)
        if (b.length !== some.reduce((n, x) => n + x.bytes, 0)) throw new Line(new SaveError("broken", "a part of a file in the saved copy is shorter or longer than it says"));
        const mine = Buffer.alloc(b.length);
        if (fill(fd, mine, at) !== mine.length || !mine.equals(b)) why = "bytes";
        at += b.length; tell(at);
      }
      // (written while it was read: then neither of the two is known to be what's there now)
      const is = fstatSync(fd, { bigint: true });
      if (is.mtimeNs !== was.mtimeNs || is.ctimeNs !== was.ctimeNs || is.size !== was.size) why = "changing";
      // (the time as the save works it out, walk.ts and save.ts: in nanoseconds one just before a millisecond would be another)
      why ??= Number(was.mode & 0o7777n) !== (n.mode & 0o7777) ? "rights" : Math.floor(fstatSync(fd).mtimeMs) !== n.mtime_ms ? "time" : null;
    } catch (e) { if (e instanceof Line) throw e.why; if (o.signal?.aborted) throw e; why = "unread"; } finally { if (fd >= 0) closeSync(fd); }
    if (why) differs(path, why); else { out.files++; out.bytes += n.size; }
    seen++; seenBytes += n.size;
    tell();
  }
  // (each of them was the same just now; the look below sees it if one is changed meanwhile)
  if (out.differsTotal === 0) for (const f of out.picked?.open ?? []) { const b = Buffer.alloc(f.size), fd = openSync(join(root, f.path), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)); try { fill(fd, b, 0); } finally { closeSync(fd); } f.sha256 = sha256(b); }
  // (last, so that what was committed or staged meanwhile is seen)
  await repositories();
  // (each file was looked at in its turn: what was changed in one after that, or put in a folder listed already, is seen by this)
  if (job.look && !out.differsTotal && (before !== job.look.id || (await job.look.of()) !== job.look.id)) differs(".", "changing");
  out.same = out.differsTotal === 0;
  if (!out.same) out.differsSum = sha256(Buffer.from(sums.sort().join()));
  return out;
}
/** What went wrong isn't the disk's */
class Line extends Error { constructor(readonly why: unknown) { super("the saved copy"); } }
