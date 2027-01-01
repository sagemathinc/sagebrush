// What a night says of people's files.  Their bytes aren't in the records: another program copies them (copier.ts), and goes
// by what is said here.  Of each volume: HEAD's bytes, and every file it had just before HEAD was read or just after.  So
// what that HEAD needs is among them, or was gone before; and once all of those are in the copy, that HEAD opens there.
// These lines aren't encrypted (they hold names, sizes and sealed bytes, which who copies the files sees anyway), and the
// night's signed list names each part of them with its hash (night.ts).
//
// Whether a volume can be opened at all is asked of the night's own rows (Opens): its keys, its account's keyrings, the key
// chain, and the recovery code's wrapper.  A volume of which that isn't sure gets no HEAD in the copy that night.
// Nothing calls this yet but its test.

import { NightError, outside } from "./night.ts";
import { HOST_VOLUME_ID, VOLUME_ID } from "../../workspace/e2e/volume-key.mjs";

export interface Found { key: string; size: number; etag: string; uploaded: Date }
/** What is asked of the site's bucket: R2's own and PortableS3Bucket (../portable/r2-s3.ts) have it */
export interface Bucket {
  list(o: { prefix?: string; cursor?: string }): Promise<{ objects: Found[]; truncated: boolean; cursor?: string }>;
  get(key: string): Promise<{ size: number; arrayBuffer(): Promise<ArrayBuffer> } | object | null>;
}

/** The site's buckets with people's files (marks.ts, STORES).  `folders`: of the store with the folders saved from people's own
 * computers (../store); a site without one hasn't got it */
export type Buckets = Record<"cloud" | "share", Bucket> & { folders?: Bucket };
/** Every place in each of them, by how its names begin: copied, or left out, because.  A name that begins otherwise is said
 * to a person each night: a new place is decided on, never forgotten */
export const PLACES: Record<keyof Buckets, Record<string, "volumes" | "files" | { left: string }>> = {
  cloud: { "v/": "volumes", "up/": { left: "uploads that were still going on" } },
  // (what people shared, and what the older notebook sync keeps: not sealed by a browser)
  share: { "a/": "files", "s/": "files" },
  // (which volume is in which jurisdiction, and which ones the store made: without the first it refuses them.  And what says that a folder
  //  is held (../store/held.ts): without it the store would let the only copy of one be written over)
  folders: { "vols/": "volumes", "_sb/places/": "files", "_sb/volumes/": "files", "_sb/held/": "files", "_sb/usage/": { left: "counts, which the store makes again" } },
};
const placeOf = (key: string, places: object) => Object.keys(places).find((p) => key.startsWith(p)) ?? (key.slice(0, key.indexOf("/") + 1) || key);
/** A saved folder's volume, by its name; the others are people's My files */
export const isFolder = (volume: string) => HOST_VOLUME_ID.test(volume);
/** Where a volume's files lie, and in which bucket */
export const volumePlace = (volume: string) => (isFolder(volume) ? `vols/${volume}/` : `v/${volume}/`);
export const volumeBucket = (volume: string): keyof Buckets => (isFolder(volume) ? "folders" : "cloud");
/** Whether files in this place are a volume's: sealed before they came to the site, and named by their hash where they can be */
export const inVolume = (place: string) => /^(?:v|vols)\//.test(place);

/** name (after the volume's own beginning), bytes, the bucket's own MD5 of it, and since when it lies there, in ms by the store's
 * clock: one that was written anew has another time, though its bytes be the same */
export type FileLine = [name: string, size: number, etag: string, at: number];
const lineOf = (name: string, f: Found): FileLine => [name, f.size, f.etag, f.uploaded.getTime()];
/** `why`: HEAD can't be used tonight, whatever the copy has */
export interface VolumeLine { volume: string; head: string | null; files: FileLine[]; why?: string }
export interface PlaceLine { place: string; files: FileLine[] }
export type Line = VolumeLine | PlaceLine;
export const isVolume = (l: Line): l is VolumeLine => "volume" in l;

const HEX64 = /^[0-9a-f]{64}$/, MOST_AT_ONCE = 5000, HEAD_MOST = 16 << 20;
/** The hash a volume's file is named by, or null: then its size and MD5 are what it is compared with */
export function hashIn(name: string): string | null {
  const m = /^(?:repo\/)?(?:data\/([0-9a-f]{2})|index|snapshots|keys|before)\/([^/]+)$/.exec(name);
  return m && HEX64.test(m[2]) && (m[1] === undefined || m[2].startsWith(m[1])) ? m[2] : null;
}
const b64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
export const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Asked again after a while when it fails, as a store does now and then */
export type Wait = (ms: number) => Promise<void>;
export const waiting: Wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function again<T>(wait: Wait, f: () => Promise<T>): Promise<T> {
  for (const ms of [500, 3000]) { try { return await f(); } catch { await wait(ms); } }
  return f();
}
/** What fails costs only itself, until so many fail that it's the store: more than 20, and more than one in twenty */
export class Failing {
  private tried = 0; private failed = 0;
  constructor(private what: string) {}
  one(ok: boolean) { this.tried++; if (!ok && ++this.failed > Math.max(20, this.tried / 20)) throw new NightError(`${this.what}: ${this.failed} of ${this.tried} couldn't be read or stored`); }
}

/** Every file under a prefix, in the order of their names, each once */
export async function* listed(b: Pick<Bucket, "list">, prefix: string, wait: Wait = waiting): AsyncGenerator<Found> {
  let last = "";
  for (let cursor: string | undefined; ; ) {
    const page = await outside("the site's files couldn't be listed", () => again(wait, () => b.list({ prefix, ...(cursor ? { cursor } : {}) })));
    for (const f of page.objects) {
      // (a list out of order, or that begins again, would pass for a whole one)
      if (!f.key.startsWith(prefix) || (last && !before(last, f.key)) || !Number.isSafeInteger(f.size) || typeof f.etag !== "string" || !f.etag || !Number.isSafeInteger(f.uploaded?.getTime?.())) throw new NightError("the site's files couldn't be listed whole");
      last = f.key;
      yield f;
    }
    if (!page.truncated) return;
    if (!page.cursor || page.cursor === cursor) throw new NightError("the site's files couldn't be listed whole");
    cursor = page.cursor;
  }
}
/** By their bytes in UTF-8, as buckets sort (names here are ASCII but for what a stranger could never have put there) */
function before(a: string, b: string): boolean {
  if (/^[\x00-\x7f]*$/.test(a + b)) return a < b;
  const [x, y] = [a, b].map((s) => new TextEncoder().encode(s));
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] < y[i];
  return x.length < y.length;
}

/** What a HEAD names itself: the packs aren't among it, they are sealed.  Nor is the locator held against it: it only says
 * where things are, and a browser does without */
function named(head: Uint8Array): string[] | null {
  try {
    const h = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(head)) as { v?: unknown; snapshot?: unknown; index?: unknown; generation?: unknown; before?: unknown };
    if (h?.v !== 1 || !Number.isSafeInteger(h.generation) || !Array.isArray(h.index) || !(h.snapshot === null || typeof h.snapshot === "string") || !h.index.every((i) => typeof i === "string" && HEX64.test(i))) return null;
    return ["config", ...(h.snapshot === null ? [] : [`snapshots/${h.snapshot}`]), ...(h.index as string[]).map((i) => `index/${i}`), ...(typeof h.before === "string" ? [`before/${h.before}`] : [])];
  } catch { return null; }
}

/** The same of a saved folder's (host/src/drive/save.ts) */
function namedByFolder(head: Uint8Array): string[] | null {
  try {
    const h = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(head)) as { snapshot?: unknown; index?: unknown; generation?: unknown };
    if (!Number.isSafeInteger(h?.generation) || (h.generation as number) < 1 || typeof h.snapshot !== "string" || !HEX64.test(h.snapshot) || !Array.isArray(h.index) || !h.index.every((i) => typeof i === "string" && HEX64.test(i))) return null;
    return ["repo/config", `repo/snapshots/${h.snapshot}`, ...(h.index as string[]).map((i) => `repo/index/${i}`)];
  } catch { return null; }
}

/** What lay in the bucket for a volume, uploads still going on among it: bytes, objects, and when that was listed, in ms */
export type Sizes = Map<string, { bytes: number; objects: number; at: number }>;
function count(sizes: Sizes, volume: string, size: number) {
  const s = sizes.get(volume) ?? { bytes: 0, objects: 0, at: Date.now() };
  sizes.set(volume, { bytes: s.bytes + size, objects: s.objects + 1, at: Date.now() });
}

/** Something that compares a volume with what else is known of it, while the night looks: it's given what lists the volume's
 * files (HEAD too), and right after them its uploads that are still going on; and gives back what that found.  It throws only
 * what the listing threw */
export type Beside = (volume: string, list: () => Promise<Found[]>) => Promise<Found[]>;

/** One volume: `files` was listed before.  HEAD is read, then its files are listed again */
export async function look(b: Bucket, volume: string, files: Found[], wait: Wait, failing: Failing, sizes: Sizes, beside?: Beside): Promise<VolumeLine> {
  const own = volumePlace(volume), all = new Map<string, FileLine>(), changed: string[] = [];
  const add = (f: Found) => {
    const name = f.key.slice(own.length), was = all.get(name);
    if (name === "HEAD") return;
    if (was && (was[1] !== f.size || was[2] !== f.etag)) changed.push(name);
    all.set(name, lineOf(name, f));
  };
  for (const f of files) add(f);
  let unread = "", head: Uint8Array | null = null;
  try {
    head = await again(wait, async () => {
      const o = (await b.get(own + "HEAD")) as { size: number; body?: { cancel(): Promise<void> }; arrayBuffer(): Promise<ArrayBuffer> } | null;
      if (!o) return null;
      if (o.size > HEAD_MOST) { unread = "its HEAD is larger than it may be"; await o.body?.cancel(); return null; }
      return new Uint8Array(await o.arrayBuffer());
    });
  } catch { unread = "its HEAD couldn't be read from the site"; }
  failing.one(!unread);
  // (only this second list is counted, HEAD too: what was deleted between the two isn't there any more)
  const list = async () => {
    const l: Found[] = [];
    for (const p of beside && !isFolder(volume) ? [own, `up/${volume}/`] : [own]) for await (const f of listed(b, p, wait)) l.push(f);
    return l;
  };
  for (const f of await (beside ? beside(volume, list) : list())) if (f.key.startsWith(own)) { add(f); count(sizes, volume, f.size); }
  const out: VolumeLine = { volume, head: head && b64(head), files: [...all.values()].sort((x, y) => (x[0] < y[0] ? -1 : 1)) };
  const needs = head && (isFolder(volume) ? namedByFolder(head) : named(head)), missing = needs ? needs.filter((n) => !all.has(n)) : [];
  if (unread) out.why = unread;
  else if (!head) out.why = "it has no HEAD";
  else if (!needs) out.why = "its HEAD can't be read";
  else if (missing.length) out.why = `its HEAD names ${missing[0]}${missing.length > 1 ? ` and ${missing.length - 1} more` : ""}, which the site hasn't got`;
  else if (isFolder(volume) && ![...all.keys()].some((n) => n.startsWith("repo/keys/"))) out.why = "it has no key file";
  else if (changed.length) out.why = `${changed[0]} was changed while it was read`;
  return out;
}

/** Before the records are read: every volume, and the places of single files.  `strange`: the beginnings PLACES doesn't know.
 * `sizes` is filled with what each volume has; whole only once the last line was given */
export async function* looks(bs: Buckets, strange: Set<string>, wait: Wait = waiting, sizes: Sizes = new Map(), beside?: Beside): AsyncGenerator<Line> {
  const failing = new Failing("the volumes' HEADs");
  for (const of of Object.keys(PLACES) as (keyof Buckets)[]) if (bs[of]) yield* looksIn(bs[of], of, strange, wait, failing, sizes, beside);
}
async function* looksIn(b: Bucket, of: keyof Buckets, strange: Set<string>, wait: Wait, failing: Failing, sizes: Sizes, beside?: Beside): AsyncGenerator<Line> {
  const places = PLACES[of];
  let volume = "", held: Found[] = [], place = "", files: FileLine[] = [];
  for await (const f of listed(b, "", wait)) {
    const p = placeOf(f.key, places), mark = Object.hasOwn(places, p) ? places[p] : null, end = f.key.indexOf("/", p.length);
    // (a name that isn't of the form v/ID/... is no volume's, and no other volume's either)
    const v = mark === "volumes" && end > 0 && end + 1 < f.key.length && (of === "folders" ? HOST_VOLUME_ID : VOLUME_ID).test(f.key.slice(p.length, end)) ? f.key.slice(p.length, end) : "", kind = mark === "volumes" && !v ? null : mark;
    if (volume && v !== volume) { yield await look(b, volume, held, wait, failing, sizes, beside); held = []; }
    volume = v;
    if (files.length && (p !== place || files.length >= MOST_AT_ONCE)) { yield { place, files }; files = []; }
    if (kind === null) strange.add(`${of}: ${(mark ? f.key : p).slice(0, 40)}`);
    else if (kind === "volumes") held.push(f);
    // (up/VOLUME/…)
    else if (p === "up/" && VOLUME_ID.test(f.key.split("/")[1])) count(sizes, f.key.split("/")[1], f.size);
    else if (kind === "files") { place = p; files.push(lineOf(f.key.slice(p.length), f)); }
  }
  if (volume) yield await look(b, volume, held, wait, failing, sizes, beside);
  if (files.length) yield { place, files };
}
/** The small files beside a saved folder that are its own, in each place of its store */
export async function beside(b: Bucket, volume: string, wait: Wait = waiting): Promise<PlaceLine[]> {
  const out: PlaceLine[] = [];
  for (const [of, place] of single()) if (of === volumeBucket(volume)) {
    const files: FileLine[] = [];
    for await (const f of listed(b, place + volume, wait)) if (/^(?:[./]|$)/.test(f.key.slice(place.length + volume.length))) files.push(lineOf(f.key.slice(place.length), f));
    if (files.length) out.push({ place, files });
  }
  return out;
}
/** The places of single files, and their buckets */
export const single = (): [of: keyof Buckets, place: string][] => (Object.keys(PLACES) as (keyof Buckets)[]).flatMap((of) => Object.keys(PLACES[of]).filter((p) => PLACES[of][p] === "files").map((p): [keyof Buckets, string] => [of, p]));
/** After the records: the places of single files once more, as what a row names may have been stored since */
export async function* looksAgain(bs: Buckets, wait: Wait = waiting): AsyncGenerator<PlaceLine> {
  for (const [of, place] of single()) {
    const b = bs[of];
    let files: FileLine[] = [];
    if (b) for await (const f of listed(b, place, wait)) {
      files.push(lineOf(f.key.slice(place.length), f));
      if (files.length >= MOST_AT_ONCE) { yield { place, files }; files = []; }
    }
    if (files.length) yield { place, files };
  }
}

/** Which volumes the night's records can open.  It is the last of a night's files, and not encrypted either */
export interface Keys {
  /** each volume with a key: its account's hash, "yes" or why not, and whether it can wait: `late`, its key isn't sealed for the
   * chain's newest epoch yet, so that a new browser opens it only after one of the older ones was there (as on the site itself) */
  volumes: [volume: string, account: string, opens: string, late?: "late"][];
  /** what the records say was deleted: volumes, and accounts by their hashes; and the time each of these deletions has there,
   * by which it is told from an earlier or a later one of the same volume.  In ms, an account's in seconds.  `gone`: that is
   * when its last file was gone; an account's, only by the record of its closing that says so: the site drops its row on the
   * first day, long before its files.  Else it was only begun */
  deleted: [volume: string, at: number, gone?: "gone"][]; closed: [account: string, at: number, gone?: "gone"][];
  /** single files that the site removed for good (files_gone), and when each was gone, in ms.  `all`: every one whose name begins
   * so, of an account that was closed */
  unshared: [name: string, at: number, all?: "all"][];
  /** the line of its numbers that each volume's object names, where it isn't the first (`meta`, line): another one after it was put back */
  lines: [volume: string, line: string][];
  /** when the night began, in ms */
  began: number;
  /** folders of people's own computers saved on the site (hostdrive), where this night didn't look at their files */
  hosts: string[];
  /** those of them that it did look at and whose password isn't sealed for their account, or not so that it opens: only their
   * computer can open them, and browsers it gave the password to */
  unsealed: string[];
  strange: string[];
  /** how many files the night has of what it says of people's files, and which night it is: the first line of each says that too */
  parts: number; night: number;
  end: "keys";
}

/** What the first line of each of these files says, so that one of another night, or in another's place, isn't taken for it */
export const firstLine = (night: number, part: number) => JSON.stringify({ night, part });
/** The lines of one of them, once its first says that it is this one */
export function linesOf(text: string, night: number, part: number): string[] | null {
  const l = text.split("\n");
  return l.pop() === "" && l.shift() === firstLine(night, part) ? l : null;
}

/** Follows the rows of a night as they pass.  An account's own object comes whole, by itself */
export class Opens {
  private out = { volumes: [] as Keys["volumes"], deleted: [] as Keys["deleted"], closed: [] as Keys["closed"], unshared: [] as Keys["unshared"], lines: [] as Keys["lines"], hosts: [] as string[], unsealed: [] as string[] };
  /** each saved folder's account, by its id, as the share database has it */
  private folders = new Map<string, string>();
  /** saved folders whose password an account's keys open, by the folder and the account: "late" or not.  Only its own account counts */
  private sealed = new Map<string, boolean>();
  private account = "";
  /** `looked`: whether the night looks at the saved folders' files */
  constructor(private looked = false) {}
  /** the ids of the accounts the share database still has, also of one being closed */
  readonly accounts: string[] = [];
  private wraps = new Map<string, Map<number, Set<number>>>();
  /** of a volume's keys after number 1, the number each says came before it (e2e_volume_before); null, it was the first */
  private befores = new Map<string, Map<number, number | null>>();
  private rings = new Map<number, { hash: string; prev: string }>();
  private chain = new Map<number, string>();
  private head: { seq: number; head: string; base: number; epoch: number; generation: string } | null = null;
  private checkpoint: { seq: number; hash: string; generation: string } | null = null;
  private recovery = new Set<number>();
  private damaged = false;
  row(what: string, table: string, r: Record<string, unknown>) {
    if (!what.startsWith("acct:")) return this.read(what, table, r);
    if (what !== this.account) { this.finish(); this.account = what; }
    // (one account's damaged row costs that account its HEADs, not everybody the night)
    try { this.read(what, table, r); } catch { this.damaged = true; }
  }
  private read(what: string, table: string, r: Record<string, unknown>) {
    const n = (c: string) => { if (!Number.isSafeInteger(r[c])) throw new Error("a row without its number"); return r[c] as number; };
    const s = (c: string) => { if (typeof r[c] !== "string") throw new Error("a row without its text"); return r[c] as string; };
    if (what === "db:share" && table === "accounts") this.accounts.push(s("account_id"));
    if (what === "db:share" && table === "tombstones") this.out.closed.push([s("account_hash"), n("created")]);
    if (what === "db:share" && table === "purges" && r.kind === "admin" && r.status === "done" && r.finished !== null) this.out.closed.push([s("account_hash"), n("finished"), "gone"]);
    // (without its time it may be there still)
    if (what === "db:share" && table === "files_gone" && r.at !== null) this.out.unshared.push(r.prefix === 1 ? [s("name"), n("at") * 1000, "all"] : [s("name"), n("at") * 1000]);
    // (written once the last of its files was seen to be gone; `deleting`, when they begin to go)
    if (what === "db:share" && table === "host_drives_gone") this.out.deleted.push([s("volume"), n("gone") * 1000, "gone"]);
    if (what === "db:share" && table === "host_drives") {
      // (one whose deletion was begun is a volume like the others until its files are gone: they may have come back)
      if (r.deleting !== null) this.out.deleted.push([s("volume"), n("deleting") * 1000]);
      this.folders.set(s("volume"), s("account_id"));
    }
    if (what.startsWith("vol:") && table === "meta" && r.k === "deleting" && r.v !== "deciding") this.out.deleted.push([what.slice(4), /^\d{1,15}$/.test(String(r.v)) ? Number(r.v) : 0]);
    if (what.startsWith("vol:") && table === "meta" && r.k === "line") this.out.lines.push([what.slice(4), String(r.v)]);
    if (!what.startsWith("acct:")) return;
    if (table === "e2e_volumes_gone") this.out.deleted.push([s("vid"), n("at"), "gone"]);
    if (table === "e2e_keyrings") this.rings.set(n("epoch"), { hash: s("hash"), prev: s("prev_ring") });
    if (table === "e2e_chain") this.chain.set(n("seq"), s("head"));
    if (table === "e2e_head") this.head = { seq: n("seq"), head: s("head"), base: n("base"), epoch: n("epoch"), generation: s("generation") };
    if (table === "e2e_checkpoint") this.checkpoint = { seq: n("seq"), hash: s("hash"), generation: s("generation") };
    if (table === "e2e_wrappers" && r.kind === "recovery") this.recovery.add(n("epoch"));
    if (table === "e2e_volume_before") this.befores.set(s("vid"), (this.befores.get(s("vid")) ?? new Map<number, number | null>()).set(n("key_gen"), r.before_gen === null ? null : n("before_gen")));
    if (table === "e2e_volume_wraps") {
      const gens = this.wraps.get(s("vid")) ?? new Map<number, Set<number>>();
      this.wraps.set(s("vid"), gens);
      const epoch = Number(s("recipient_id")), of = gens.get(n("key_gen")) ?? new Set<number>();
      if (s("recipient_kind") !== "account-epoch" || !Number.isSafeInteger(epoch) || epoch < 0) throw new Error("a key sealed for something else");
      gens.set(n("key_gen"), of.add(epoch));
    }
  }
  /** Why nothing of this account opens, or null */
  private shut(): string | null {
    const h = this.head;
    if (this.damaged) return "a row of its account's keys is damaged";
    if (!h) return "its account's key chain isn't in the records";
    for (let i = h.base; i <= h.seq; i++) if (!this.chain.has(i)) return `its account's key chain lacks entry ${i}`;
    // (one that begins with a reset is opened under what the site wrote down of that very reset)
    const cp = this.checkpoint;
    if (h.base > 0 && !cp) return "its account's key chain begins with a reset, and that one's checkpoint isn't in the records";
    if (h.base > 0 && (cp!.seq !== h.base || cp!.hash !== this.chain.get(h.base) || cp!.generation !== h.generation)) return "its account's key chain begins with a reset, and the checkpoint in the records is another one's";
    if (this.chain.get(h.seq) !== h.head) return "its account's key chain doesn't end where it says";
    // (epoch 0 has no keyring: there is no key before it)
    for (let e = 1; e <= h.epoch; e++) {
      const ring = this.rings.get(e);
      if (!ring) return `its account's keyring ${e} isn't in the records`;
      if (ring.prev !== (e === 1 ? "" : this.rings.get(e - 1)!.hash)) return `its account's keyring ${e} doesn't follow the one before`;
    }
    if (!this.recovery.has(h.epoch)) return "its account's recovery code has no key in the records";
    return null;
  }
  /** Why a volume's keys aren't all there, or null.  Numbers may be skipped (each is made in an epoch in which somebody saved),
   * so each says which came before it, down to the first.  Number 1 has no line of its own: nothing can come before it */
  private gap(v: string, gens: Map<number, unknown>): string | null {
    const newest = Math.max(...gens.keys()), befores = this.befores.get(v);
    for (const g of befores?.keys() ?? []) if (!gens.has(g)) return `its key ${g} isn't in the records`;
    let left = gens.size;
    for (let g = newest; ; ) {
      const b = befores?.get(g) ?? (g === 1 || befores?.has(g) ? null : undefined);
      left--;
      if (b === undefined) return `the records don't say which came before its key ${g}`;
      if (b === null) return left ? "one of its keys is named by none of the later ones" : null;
      if (b < 1 || b >= g) return `its key ${g} can't have come after the one it names`;
      if (!gens.has(b)) return `its key ${b} isn't in the records`;
      g = b;
    }
  }
  private finish() {
    const shut = this.wraps.size ? this.shut() : null;
    for (const [v, gens] of this.wraps) {
      let why = shut ?? this.gap(v, gens), newest = -1;
      for (const of of gens.values()) for (const e of of) { newest = Math.max(newest, e); if (!why && e > this.head!.epoch) why = `its key is sealed for epoch ${e}, which its account hasn't begun`; }
      if (isFolder(v)) { if (!why) this.sealed.set(`${v} ${this.account.slice(5)}`, newest < this.head!.epoch); continue; }
      const of: [string, string, string] = [v, this.account.slice(5), why ?? "yes"];
      this.out.volumes.push(!why && newest < this.head!.epoch ? [...of, "late"] : of);
    }
    this.account = ""; this.wraps = new Map(); this.befores = new Map(); this.rings = new Map(); this.chain = new Map(); this.head = null; this.checkpoint = null; this.recovery = new Set(); this.damaged = false;
  }
  /** `strange`: places of the bucket nobody has marked; `there`: the hash of each of `accounts` */
  end(strange: Iterable<string>, night: number, parts: number, began: number, by: Map<string, string>): Keys {
    this.finish();
    // (a folder's computer opens it with the password it has: so its copy is good whether or not the account's keys do)
    for (const [v, id] of this.folders) {
      if (!this.looked) { this.out.hosts.push(v); continue; }
      const account = by.get(id);
      if (!account) continue;
      const late = this.sealed.get(`${v} ${account}`);
      this.out.volumes.push(late ? [v, account, "yes", "late"] : [v, account, "yes"]);
      if (late === undefined) this.out.unsealed.push(v);
    }
    const each = <T extends [string, number, ...unknown[]]>(l: T[]) => [...new Map(l.map((x) => [x.join(), x])).values()].sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] < b[0] ? -1 : 1));
    const sorted = (l: Iterable<string>) => [...new Set(l)].sort();
    // (the site gives a volume to one account: where two have its keys, it gets no HEAD)
    const volumes = new Map<string, Keys["volumes"][number]>();
    for (const v of this.out.volumes) volumes.set(v[0], volumes.has(v[0]) ? [v[0], v[1], "it has keys in two accounts"] : v);
    return { volumes: [...volumes.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1)), deleted: each(this.out.deleted), closed: each(this.out.closed), unshared: each(this.out.unshared), lines: this.out.lines, hosts: sorted(this.out.hosts), unsealed: sorted(this.out.unsealed), strange: sorted(strange), parts, night, began, end: "keys" };
  }
}
