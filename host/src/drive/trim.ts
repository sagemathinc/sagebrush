// Old versions of the saved folder taken out (host/docs/drive.md), by the saving process, which does one thing at a time: a save
// and this never run together. Which versions stay and what they need is web/workspace/old-versions.ts's, the browser's too.
//   - trim(): every version that stays is looked through, by HEAD's index as the store has it, never as it's kept here. The
//     volume without the others is stored and read back; then the list of what is left over; then HEAD moves, only from the
//     version that was read. A stop before that leaves the copy as it was. Nothing is deleted.
//   - The list names the version it was made with. So one that the site doesn't have yet, after a stop between HEAD and the
//     site, is known by the next run and handed in then: its days begin when the site has it.
//   - lastLook(): right before the site deletes. All of it is looked through once more, by the HEAD of that minute, which the
//     host then signs for. The site goes by HEAD's etag.
//   - Folders and files are named nowhere in a list, only encrypted objects.
import { Database } from "bun:sqlite";
import { join } from "node:path";
import { partsOf, type Core, type Fetch, type Repo } from "../../../web/workspace/cloud-core.ts";
import { lookAgain, sortOut, unfinished, versions, type Keep, type ListState, type Names, type Only, type Since, type Versions } from "../../../web/workspace/old-versions.ts";
import { isThere } from "../state-file.ts";
import type { VolumeStore } from "./s3.ts";
import { openAbout, sealAbout } from "./about.ts";
import { openWith, parseHead, SaveError, type Head } from "./save.ts";

/** What the site is to delete once its days are over. `snapshot`: the version it was made with, the generation after `from`. */
export type FolderList = { v: 1; volume: string; from: number; snapshot: string; why: "keep" | "now" | "unused"; n: number; stays: number; loose: number; since: Since; lost: { files: number; bytes: number; large: boolean } } & Names;
export type TrimJob = {
  volume: string; host: string; password: string;
  /** the host's place for this volume's list and cache */
  state: string;
  /** the person's choice (null: always), and its number */
  keep: Keep; n: number; why: FolderList["why"];
};
/** `list`: to be handed in, its exact bytes, whose sha256 is its name. `only`: files that no version that stays has */
export type Trimmed = { list: { id: string; text: string } | null; only?: Only; waits?: "file"; /** HEAD as it is now, and its version's own time, if that is another than before */ head?: { snapshot: string; generation: number; at: number } };
/** A large file whose parts are still being stored, over several steps: no version names them yet, so to a list they look like what
 *  nothing needs. While one goes on none is made; one that hasn't for so long is given up, and goes with the next. */
export const HALF = { days: 7 * 86_400_000 };
export type Half = { since: number; last: number };
/** `lists`: the site's for this folder, the newest first, and its time (ms). Asked for once HEAD was read: an Undo after that moves HEAD,
 *  and one before is in the answer. `strays`: versions that the site knows HEAD never had; `pressed`: the lists that a
 *  person said yes to. `half`: a large file that is stored in part, when that began and went on last (`waits`). */
export type TrimOptions = { store: VolumeStore; core: Core; lists: () => Promise<{ lists: ListState[]; now: number; strays?: string[]; pressed?: string[] }>; half?: Half | null; now?: () => number };

const dec = new TextDecoder(), enc = new TextEncoder(), sha = (b: Uint8Array) => new Bun.CryptoHasher("sha256").update(b).digest("hex");
const broken = (what: string) => new SaveError("broken", what);
const DAY = 86_400_000, KEPT_MAX = 96 << 20, HEX = /^[0-9a-f]{64}$/;

/** A list as it is stored: one that isn't exactly what its name says, or isn't this volume's, is an error. */
async function readList(store: VolumeStore, volume: string, id: string): Promise<{ text: string; l: FolderList }> {
  const r = await store.get(`trims/${id}`);
  if (!r || sha(r.body) !== id) throw broken("a list of old versions can't be read");
  const text = dec.decode(r.body), l = JSON.parse(text) as FolderList;
  if (l.v !== 1 || l.volume !== volume || ![l.packs, l.snapshots, l.index].every((x) => Array.isArray(x) && x.every((y) => HEX.test(y)))) throw broken("a list of old versions can't be read");
  return { text, l };
}

type At = { said: Awaited<ReturnType<TrimOptions["lists"]>>; head: Head; etag: string; repo: Repo; fetch: Fetch; v: Versions };
/** The volume by the HEAD of this minute: all of it from the store. */
async function opened(job: Pick<TrimJob, "host" | "password">, o: TrimOptions): Promise<At | null> {
  const { store } = o, read = await store.get("HEAD");
  if (!read) return null;
  const said = await o.lists(), head = parseHead(read.body), config = await store.get("repo/config");
  if (head.host !== job.host) throw new SaveError("other-host", "another computer saves there");
  if (!config) throw broken("the saved copy's configuration can't be read");
  const { repo } = await openWith(store, o.core, config.body, job.password);
  // (a pack has many folders' lists, asked for one by one: the last few are kept, in memory and for this once)
  const kept = new Map<string, Uint8Array>();
  let size = 0;
  const fetch = partsOf(async (k: string) => {
    let b = kept.get(k);
    if (b) kept.delete(k);
    else {
      const r = await store.get(`repo/${k}`);
      if (!r) throw Object.assign(new Error("not there"), { status: 404 });
      size += (b = r.body).length;
    }
    kept.set(k, b);
    for (const [old, x] of kept) { if (size <= KEPT_MAX || kept.size === 1) break; kept.delete(old); size -= x.length; }
    return b;
  });
  await repo.loadIndex(head.index, fetch);
  return { said, head, etag: read.etag, repo, fetch, v: await versions(repo, head.snapshot, fetch, said.lists) };
}
/** What of these the store has still. */
async function inStore(store: VolumeStore) {
  const [packs, snapshots, index] = await Promise.all(["data", "snapshots", "index"].map((k) => store.list(`repo/${k}/`)));
  return { packs, snapshots, index, still: (l: Names): Names => ({ packs: l.packs.filter((x) => packs.has(x)), snapshots: l.snapshots.filter((x) => snapshots.has(x)), index: l.index.filter((x) => index.has(x)) }) };
}

/** saved.sqlite goes with HEAD's version: the same files in a new one, so nothing has to be read again. Without it the next save
 *  reads the whole folder once. The other tables there aren't touched. */
function renamed(state: string, was: string, is: string): void {
  const path = join(state, "saved.sqlite");
  if (!isThere(path)) return;
  try {
    const db = new Database(path);
    try { db.exec("PRAGMA busy_timeout=5000"); db.query("UPDATE head SET snapshot = ? WHERE snapshot = ?").run(is, was); } finally { db.close(); }
  } catch {}
}

/** `fetch`, with what was just made. */
const own = (t: { objects: { key: string; bytes: Uint8Array }[] }, fetch: Fetch): Fetch => partsOf(async (k: string) => t.objects.find((x) => x.key === k)?.bytes ?? fetch(k));

export async function trim(job: TrimJob, o: TrimOptions): Promise<Trimmed> {
  const { store } = o, now = o.now ?? Date.now;
  const at = await opened(job, o);
  // (one at a time)
  if (!at || at.said.lists.some((l) => !["done", "lapsed"].includes(l.state))) return { list: null };
  const { said, head, repo, fetch, v } = at, there = await inStore(store), known = new Set(said.lists.map((l) => l.id)), chain = new Map(v.all.map((s) => [s.id, s]));

  // ---- one that was stored, and that the site doesn't have: it counts if HEAD came to the version it was made with, and if
  //      nothing has brought back what it names
  const inIndex = new Set((await repo.look!([], fetch)).map((r) => r.id));
  for (const id of (await store.list("trims/")).keys()) {
    if (known.has(id)) continue;
    const { text, l } = await readList(store, job.volume, id), s = chain.get(l.snapshot), left = there.still(l);
    if (!s || l.packs.some((x) => inIndex.has(x)) || l.index.some((x) => head.index.includes(x)) || !(left.packs.length + left.snapshots.length + left.index.length)) continue;
    if (s.parent && l.snapshot === head.snapshot) renamed(job.state, s.parent, s.id);
    return { list: { id, text }, head: { snapshot: head.snapshot, generation: head.generation, at: v.all[0].time_ms } };
  }

  if (o.half && now() - o.half.last < HALF.days) return { list: null, waits: "file" };
  const left: Names[] = [];
  for (const x of unfinished(said.lists)) left.push(there.still((await readList(store, job.volume, x.id)).l));
  // (the first list asks. What the lists since the last press took together the last one says. The browser that signs works all of this out again)
  const had = said.lists.find((l) => !(l.lapsed === "undone" && !l.gone)), before = had ? (await readList(store, job.volume, had.id)).l : null;
  const asks = before === null || ((!before.since || (before.lost.large && !said.pressed?.includes(had!.id)))) || Math.abs(now() - said.now) > DAY || v.all[0].time_ms > said.now + DAY / 24;
  const r = await sortOut(repo, head.index, v, said.lists, left, job.keep, { now: said.now, of: new Map([...there.snapshots].map(([id, x]) => [id, x.at])) }, fetch, { device: job.host, now: v.all[0].time_ms, unused: job.why === "unused", last: before?.since ?? null, asks, press: job.why === "now", strays: said.strays?.filter((id) => there.snapshots.has(id)) });
  if (!r) return { list: null };
  const { t, names, only } = r;
  /** stored, and read back as it is: half of one may be there from an earlier try */
  const put = async (key: string, b: Uint8Array) => {
    await store.create(key, b);
    const is = await store.get(key);
    if (!is || Buffer.compare(is.body, b) !== 0) throw broken("what was stored isn't what was sent");
  };
  for (const role of ["data", "index", "snapshot"]) for (const b of t.objects) if (b.role === role) await put(`repo/${b.key}`, b.bytes);
  const l: FolderList = { v: 1, volume: job.volume, from: head.generation, snapshot: t.snapshot, why: job.why, n: job.n, stays: r.stays, loose: r.loose, since: only.since, lost: { files: only.files, bytes: only.bytes, large: only.large }, ...names };
  const text = JSON.stringify(l), bytes = enc.encode(text), id = sha(bytes);
  await put(`trims/${id}`, bytes);
  // (HEAD's time stays the last save's: nothing of the folder was saved. The version's own is just after that of the one it keeps, and
  //  what the copy says of itself is sealed anew for it)
  const generation = head.generation + 1, own_at = (await repo.snapshot(t.snapshot, own(t, fetch))).time_ms, says = head.about === undefined ? null : await openAbout(job.password, { host: job.host, snapshot: head.snapshot }, head.about);
  const { about: _, ...rest } = head, h: Head = { ...rest, snapshot: t.snapshot, generation, index: t.index, ...(says ? { about: await sealAbout(job.password, { host: job.host, snapshot: t.snapshot }, { ...says, generation, at: own_at }) } : {}) };
  let e: string | null = null, x: unknown = new SaveError("moved", "something else saved there meanwhile");
  try { e = await store.swap("HEAD", enc.encode(JSON.stringify(h)), at.etag); } catch (y) { x = y; }
  if (e === null) {
    // (no answer, or one to its second try: it may have moved, to this)
    const is = await store.get("HEAD").catch(() => null), n = is && parseHead(is.body);
    if (!n || n.snapshot !== h.snapshot || n.generation !== h.generation || n.host !== h.host || n.index.join() !== h.index.join()) throw x;
  }
  renamed(job.state, head.snapshot, t.snapshot);
  return { list: { id, text }, only, head: { snapshot: t.snapshot, generation, at: own_at } };
}

/** What the host may sign for, for the site to delete the list `id`: the HEAD by which everything that stays was found whole. */
export async function lastLook(job: Pick<TrimJob, "volume" | "host" | "password"> & { id: string }, o: TrimOptions): Promise<{ generation: number; etag: string; id: string; text: string }> {
  const at = await opened(job, o), { l, text } = await readList(o.store, job.volume, job.id);
  if (!at) throw broken("the saved copy's HEAD isn't there");
  if (!at.v.all.some((s) => s.id === l.snapshot)) throw broken("the saved copy doesn't come from the version the list was made with");
  const packs = await o.store.list("repo/data/");
  await lookAgain(at.repo, at.head.index, at.v, at.said.lists, l, (r) => packs.get(r.id)?.bytes === r.bytes, at.fetch);
  return { generation: at.head.generation, etag: at.etag.replace(/^W\/|"/g, ""), id: sha(enc.encode(text)), text };
}
