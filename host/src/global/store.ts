// This host's copy of the global records (records.ts has the rules, docs/global.md the design): a file each,
// <host>/global/records/<id>.json, with the host's MAC over what the host found out about it (whether it's the person's,
// where it came from, and since when there has been one, by this host's clock). A file changed outside the host is left out, and the next page that connects gives the record again.
//
// The person's word: a record signed by a device paired with this host, or by a browser such a device vouched for, is
// taken as the person's when it comes, or later, once that device has said its key. It stays taken when the device is
// removed: what the person decided doesn't go with an old laptop. Nothing that comes after is.
import { createHash, createHmac, createPublicKey, timingSafeEqual, verify } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { hasCredential, inName, scrubCredentials } from "../secrets.ts";
import { readState, type StateFormat, writeFileAtomic, writeState } from "../state-file.ts";
import { everTheirs, wordRoom } from "./hostword.ts";
import { afterOf, bytesOf, check, COPY_BYTES, COPY_MAX, Gone, isSigned, type Kept, type Lived, livedAt, notGiven, oldVersions, overOf, type Rec, REC_ID, type Said, sinceOf, textOf, THREAD_MAX, trustedKeys, versioned, VERSIONS_MAX, wordsIn, WORDS_MAX } from "./records.ts";
import { openShares, spent } from "./shares.ts";

export const idOf = (r: Rec) => createHash("sha256").update(textOf(r)).digest("hex").slice(0, 40);
/** (less than this isn't looked at: setBack) */
const BACK_MS = 60_000;
/** what's over is cleared out so often */
const CLEAR_MS = 6 * 3_600_000;
/** What that goes by, beside the records: how long this copy has lived, how long it had when it got each record (one that
 *  isn't there: now), and the threads that went. */
type Ages = Lived & { had: Record<string, number>; gone: [string, string[]][] };
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;
const AGES: StateFormat<Ages | null> = {
  name: "ages of the global records", version: 1, initial: () => null,
  check: (d: any) => {
    if (!d || typeof d !== "object" || !isNum(d.lived) || !isNum(d.wall) || !d.had || typeof d.had !== "object" || !Object.values(d.had).every(isNum)) throw new Error("not ages");
    return { lived: d.lived, wall: d.wall, had: d.had, gone: Gone.check(d.gone) };
  },
};
/** (a P-256 public key's DER, up to its point) */
const SPKI = Buffer.from("3059301306072a8648ce3d020106082a8648ce3d030107034200", "hex");
/** Whether a record's signature is its key's over its text. */
export function signedRight(r: Rec): boolean {
  if (!isSigned(r.by) || !r.sig) return false;
  try {
    const key = createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(r.by.key, "base64url")]), format: "der", type: "spki" });
    return verify("sha256", Buffer.from(textOf(r)), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(r.sig, "base64url"));
  } catch { return false; }
}

/** The records that went to make room (shares.ts), by id: not taken again. */
const ROOMED: StateFormat<string[]> = { name: "global records gone to make room", version: 1, initial: () => [], check: (d: any) => { if (!Array.isArray(d) || !d.every((x) => typeof x === "string" && REC_ID.test(x))) throw new Error("not a list of ids"); return d; } };
/** how many are kept before the host does its other work for a moment */
const PART = 10;

export type GlobalOptions = {
  dir: string;
  macKey: Uint8Array;
  /** the signing keys of the devices paired with this host; and of all that ever were */
  signers: () => string[]; ever?: () => string[];
  /** the host's own secrets: a record carrying one is refused; one shorter than 16 characters is masked in what's made
   *  here */
  known?: () => readonly string[];
  log?: (s: string) => void;
  now?: () => number;
  /** (tests) how many records one share is, and the whole copy */
  share?: number; most?: number;
};
export type Global = ReturnType<typeof openGlobal>;
export type Gave = { took: string[]; had: number; refused: { at: number; id?: string; why: string; /** it may be taken in a while */ later?: true }[] };

export function openGlobal(o: GlobalOptions) {
  const log = o.log ?? (() => {}), now = o.now ?? Date.now, most = o.most ?? COPY_MAX, dir = join(o.dir, "records");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const macOf = (k: Kept) => createHmac("sha256", Buffer.from(o.macKey)).update(JSON.stringify(["global record, v2", k.id, k.person, k.from ?? null, k.since])).digest("hex");
  const same = (a: string, b: unknown) => { const x = Buffer.from(a, "hex"), y = Buffer.from(typeof b === "string" ? b : "", "hex"); return x.length === y.length && timingSafeEqual(x, y); };
  const all = new Map<string, Kept>(), about = new Map<string, Kept[]>(), size = new Map<string, number>();
  let bytes = 0, rev = 0, digest: string | null = null, newest = 0, given: string[] | null = null;
  const listeners: ((came: Kept[]) => void)[] = [], agesAt = join(o.dir, "ages.json");
  let was: Ages | null = null;
  try { was = readState(agesAt, AGES); } catch (e) { log(`[global] how long each record has been here is counted from now: ${(e as Error).message}`); }
  let age: Lived = was ?? { lived: 0, wall: now() };
  const had = new Map<string, number>(), hadBefore = new Map(Object.entries(was?.had ?? {})), gone = new Gone(was?.gone);
  /** for how long this copy has had one, of the time it has lived */
  const hadFor = (k: Kept) => livedAt(age, now()).lived - (had.get(k.id) ?? Infinity);
  /** how much others have put here; what of it went again; and when room was last looked for in a share */
  const shares = openShares(o.share), roomAt = join(o.dir, "roomed.json"), looked = new Map<string, number>();
  let roomed = new Set<string>();
  try { roomed = new Set(readState(roomAt, ROOMED)); } catch (e) { log(`[global] what went to make room isn't known: ${(e as Error).message}`); }

  function keep(k: Kept, len: number, got = now()) {
    const was = all.get(k.id);
    rev++;
    newest = Math.max(newest, k.since);
    all.set(k.id, k);
    const l = about.get(k.rec.of) ?? [];
    about.set(k.rec.of, was ? l.map((x) => (x.id === k.id ? k : x)) : [...l, k]);
    if (!was) { size.set(k.id, len); bytes += len; digest = null; given = null; had.set(k.id, hadBefore.get(k.id) ?? livedAt(age, now()).lived); gone.back(k.rec.of); }
    if (was?.person !== k.person) shares.hold(k, size.get(k.id)!, got);
  }
  /** Not kept any more. (One whose file can't be removed stays till the next time.) */
  function let_go(l: Kept[]): number {
    let n = 0;
    for (const k of l) {
      try { rmSync(join(dir, `${k.id}.json`), { force: true }); } catch (e) { log(`[global] ${k.id} couldn't be cleared out: ${(e as Error).message}`); continue; }
      const left = (about.get(k.rec.of) ?? []).filter((x) => x.id !== k.id);
      if (left.length) about.set(k.rec.of, left); else about.delete(k.rec.of);
      bytes -= size.get(k.id) ?? 0; size.delete(k.id); all.delete(k.id); had.delete(k.id); shares.drop(k.id); n++;
    }
    if (n) { rev++; digest = null; given = null; }
    return n;
  }
  /** What nothing hangs on any more goes: a note's older versions, and threads that are over (records.ts). This host's own
   *  board keeps those threads, and its agents find them there. */
  function clear(): number {
    setBack();
    age = livedAt(age, now());
    // (all there is of one: it's over, and known for it. Else only older versions of what stays)
    const over = [...about].map(([of, all]) => ({ of, all, go: overOf(all, hadFor) })), l = over.flatMap((x) => x.go), threads = over.filter((x) => x.go.length && x.go.length === x.all.length).map((x): [string, string[]] => [x.of, x.go.map((k) => k.id)]);
    for (const [of, ids] of threads) gone.add(of, ids);
    // (before anything goes: a thread that is here is none that went, whatever that says)
    try { writeState(agesAt, AGES, { ...age, had: Object.fromEntries(had), gone: gone.list() }); } catch (e) { log(`[global] how long each record has been here couldn't be saved: ${(e as Error).message}`); }
    const n = let_go(l);
    if (n) log(`[global] cleared out ${n} records that nothing hangs on any more`);
    return n;
  }
  /** The ids of all this host has for others: but for a note's older versions. */
  function forOthers(): string[] {
    if (!given) { const not = new Set([...about.values()].flatMap(notGiven).map((k) => k.id)); given = [...all.keys()].filter((id) => !not.has(id)).sort(); }
    return given;
  }
  /** Room in a host's share: the oldest it brought that says nothing any more goes. False: there is none. */
  function room(from: string, share: string): boolean {
    if (Math.abs(now() - (looked.get(share) ?? -Infinity)) < 60_000) return false;
    looked.set(share, now());
    const l = shares.oldest(spent(all.values(), from, now()), share);
    if (!l.length) return false;
    roomed = new Set([...roomed, ...l.map((k) => k.id)].slice(-COPY_MAX));
    try { writeState(roomAt, ROOMED, [...roomed]); } catch (e) { log(`[global] ${(e as Error).message}`); return false; }
    const n = let_go(l);
    if (n) log(`[global] ${n} old records of a host's went to make room`);
    return n > 0;
  }
  /** This host's clock was put back: what would now be from later is from now, or a claim would hold for as long as the
   *  clock was ahead. */
  function setBack() {
    const t = now();
    if (newest <= t + BACK_MS) return;
    newest = t;
    for (const k of [...all.values()]) if (k.since > t) keep({ ...k, since: t }, 0);
  }
  const fileOf = (k: Kept) => JSON.stringify({ rec: k.rec, person: k.person, since: k.since, ...(k.from ? { from: k.from } : {}), mac: macOf(k) });
  function save(k: Kept) {
    const t = fileOf(k);
    writeFileAtomic(join(dir, `${k.id}.json`), t);
    keep(k, bytesOf(t));
  }
  let older = 0;
  for (const f of readdirSync(dir)) {
    const id = f.replace(/\.json$/, "");
    if (f === id || !REC_ID.test(id)) continue;
    try {
      const t = readFileSync(join(dir, f), "utf8"), x = JSON.parse(t), c = check(x.rec);
      // (from before records said what they come after: not read, and left where it is)
      if (x.rec?.v === 1) { older++; continue; }
      const k: Kept | null = c.ok && Number.isSafeInteger(x.since) ? { id, rec: c.rec, person: x.person === true, since: x.since, ...(typeof x.from === "string" ? { from: x.from } : {}) } : null;
      if (!k || idOf(k.rec) !== id || !same(macOf(k), x.mac)) throw new Error("it isn't as this host wrote it");
      keep(k, bytesOf(t), statSync(join(dir, f)).mtimeMs);
    } catch (e) { log(`[global] ${f} is left out: ${(e as Error).message}`); }
  }
  if (older) log(`[global] ${older} records of an earlier kind aren't read`);
  hadBefore.clear();

  /** Which of the signed ones are the person's now: those that weren't known for it before. */
  function settle(): Kept[] {
    const keys = trustedKeys(o.signers(), all.values()), turned: Kept[] = [];
    for (const k of all.values()) if (!k.person && isSigned(k.rec.by) && keys.has(k.rec.by.key)) turned.push({ ...k, person: true });
    for (const k of turned) { try { save(k); } catch (e) { log(`[global] ${k.id}: ${(e as Error).message}`); keep(k, 0); } }
    return turned;
  }
  const tell = (came: Kept[]) => { if (came.length) for (const f of listeners) { try { f(came); } catch (e) { log(`[global] a listener failed: ${(e as Error).message}`); } } };
  /** Why there's no room for one more, or null. `with1`: of the same, about to be kept with it. What the person says of their
   *  browsers and hosts always has room: a no mustn't fail because others filled this copy. */
  function full(r: Rec, person: boolean, len: number, with1 = 0, ever: Set<string> = new Set()): string | null {
    const more = wordRoom(r, person, ever, all.values());
    if (more && all.size < most + more) return null;
    if (all.size >= most || bytes + len > COPY_BYTES) return "this copy holds the records it can";
    const l = about.get(r.of) ?? [];
    if (!person && l.filter((k) => !k.person).length + with1 >= (versioned(r.kind) ? VERSIONS_MAX : THREAD_MAX)) return "there are too many versions of that already";
    return null;
  }

  /** Records from elsewhere: each checked by itself, so one bad one stops none of the others. from: the host they're from,
   *  or "page". ages: how long where they come from has had each, in ms. */
  function add(list: unknown[], from?: string, ages: readonly unknown[] = []): Gave {
    const got: Gave = { took: [], had: 0, refused: [] }, came: Kept[] = [], went: { x: unknown; at: number; id: string }[] = [];
    // (whose word is the person's, with what these say of other browsers: one they take back here counts for none of them)
    const said = list.flatMap((x) => { const c = check(x); return c.ok && c.rec.kind === "browser" && signedRight(c.rec) ? [{ id: idOf(c.rec), rec: c.rec, person: false, since: 0 }] : []; });
    const keys = trustedKeys(o.signers(), [...all.values(), ...said]), ever = everTheirs(o.ever?.() ?? [], [...all.values(), ...said]);
    const one = (x: unknown, at: number) => {
      const c = check(x);
      if (!c.ok) { got.refused.push({ at, why: c.why }); return; }
      const id = idOf(c.rec), no = (why: string) => { got.refused.push({ at, id, why }); };
      if (all.has(id)) { got.had++; return; }
      if (roomed.has(id)) return no("it went from here, to make room");
      if (gone.has(id)) { went.push({ x, at, id }); return; }
      // (a version of a note that a later one here stands for)
      const here = versioned(c.rec.kind) ? about.get(c.rec.of) : undefined;
      if (here && (!isSigned(c.rec.by) || signedRight(c.rec)) && oldVersions([...here, { id, rec: c.rec, person: false, since: 0, from: from ?? "elsewhere" }]).some((k) => k.id === id)) { got.had++; return; }
      if (isSigned(c.rec.by) && !signedRight(c.rec)) return no("its signature is wrong");
      const t = JSON.stringify(c.rec), person = isSigned(c.rec.by) && keys.has(c.rec.by.key), why = hasCredential(wordsIn(c.rec), o.known?.() ?? []) ? "it contains what looks like a credential" : full(c.rec, person, bytesOf(t), 0, ever);
      if (why) return no(why);
      const k: Kept = { id, rec: c.rec, person, since: sinceOf(now(), ages[at]), ...(from ? { from } : {}) };
      // (the person's, and what always has room: whatever room others have)
      const free = !from || person || !!wordRoom(c.rec, person, ever, all.values()), len = bytesOf(t);
      let over = free ? null : shares.no(c.rec, from!, len, now());
      if (over?.full && room(from!, over.full)) over = shares.no(c.rec, from!, len, now());
      if (over) { got.refused.push({ at, id, why: over.why, later: true }); return; }
      try { save(k); } catch (e) { return no(`it couldn't be saved: ${(e as Error).message}`); }
      got.took.push(id);
      came.push(k);
    };
    list.forEach(one);
    // (of a thread that went: had, unless something else in it came along)
    for (const w of went) if (gone.has(w.id)) got.had++; else one(w.x, w.at);
    const turned = came.length ? settle() : [];
    for (const of of new Set(came.filter((k) => versioned(k.rec.kind)).map((k) => k.rec.of))) let_go(oldVersions(about.get(of) ?? []));
    tell([...came.flatMap((k) => all.get(k.id) ?? []), ...turned.filter((k) => !got.took.includes(k.id))]);
    return got;
  }
  /** …many of them, with the host's other work in between. What they say of other browsers first, all of it: whose word the
   *  rest is hangs on that. */
  async function addAll(list: unknown[], from: string, ages: readonly unknown[] = [], over = () => false): Promise<Gave> {
    const vouches = (x: unknown) => (x as { kind?: unknown } | null)?.kind === "browser", l = list.map((x, at) => ({ x, at })), rest = l.filter((r) => !vouches(r.x)), first = l.filter((r) => vouches(r.x));
    const got: Gave = { took: [], had: 0, refused: [] };
    for (let part = [...first, ...rest.splice(0, PART)]; part.length && !over(); part = rest.splice(0, PART)) {
      const g = add(part.map((r) => r.x), from, part.map((r) => ages[r.at]));
      got.took.push(...g.took); got.had += g.had; got.refused.push(...g.refused.map((r) => ({ ...r, at: part[r.at].at })));
      if (rest.length) await new Promise<void>((r) => setImmediate(r));
    }
    return got;
  }
  /** What a record made here says, with every key this host knows replaced by [key] in its words: a record never changes
   *  once it's made. */
  function masked(data: Record<string, unknown>, known: readonly string[]): Record<string, unknown> {
    const m = (x: unknown): unknown => (typeof x === "string" ? scrubCredentials(x, known) : Array.isArray(x) ? x.map(m) : x);
    return Object.fromEntries(Object.entries(data).map(([k, x]) => [k, ["title", "text", "description", "body", "triggers"].includes(k) ? m(x) : x]));
  }
  /** A record made here, by an agent of this host's. `no`: told why there's
   *  none. */
  function make(kind: Rec["kind"], of: string, data: object, by: Said, since = now(), no?: (why: string) => void): Kept | null {
    const k = made(kind, of, data, by, since, [], no);
    if (k && !all.has(k.id)) { save(k); if (versioned(kind)) let_go(oldVersions(about.get(of) ?? [])); tell([k]); }
    return k;
  }
  /** …checked, and not kept yet. `with1`: those about the same to be kept with it. */
  function made(kind: Rec["kind"], of: string, data: object, by: Said, since: number, with1: Kept[] = [], no?: (why: string) => void): Kept | null {
    const known = o.known?.() ?? [], rec: Rec = { v: 2, kind, of, ...afterOf(kind, by, [...(about.get(of) ?? []), ...with1]), by, data: masked(data as Record<string, unknown>, known) };
    const c = check(JSON.parse(JSON.stringify(rec))), why = c.ok ? (inName(rec.data.name, known) ? "a key this host knows is in its name" : full(c.rec, false, 0, with1.length)) : c.why;
    if (!c.ok || why) { log(`[global] a ${kind} of ${of} stays on this host: ${why}`); no?.(String(why)); return null; }
    return { id: idOf(c.rec), rec: c.rec, person: false, since };
  }
  /** What an agent of this host's does in a thread, in several records: all of them, or none. */
  function makeAll(of: string, list: { kind: Rec["kind"]; data: object }[], by: Said): boolean {
    const l: Kept[] = [];
    for (const { kind, data } of list) { const k = made(kind, of, data, by, now(), l); if (!k) return false; l.push(k); }
    const news = l.filter((k) => !all.has(k.id)), at = (k: Kept) => join(dir, `${k.id}.json`), wrote: Kept[] = [];
    try { for (const k of news) { wrote.push(k); writeFileAtomic(at(k), fileOf(k)); } } catch (e) {
      log(`[global] ${of}: ${(e as Error).message}`);
      for (const k of wrote) rmSync(at(k), { force: true });
      return false;
    }
    for (const k of news) keep(k, bytesOf(fileOf(k)));
    tell(news);
    return true;
  }
  clear();
  const every = setInterval(clear, CLEAR_MS); every.unref?.();
  return {
    add, addAll, make, makeAll, clear,
    stop: () => clearInterval(every),
    all: () => { setBack(); return all.values(); }, of: (id: string): Kept[] => { setBack(); return about.get(id) ?? []; }, get: (id: string) => all.get(id), /** it went from here, to make room or with its thread */ gone: (id: string) => roomed.has(id) || gone.has(id), count: () => all.size,
    /** how long this host has had one, for whoever it's given to */
    age: (k: Kept) => Math.max(0, now() - k.since),
    ids: () => [...forOthers()],
    /** of what's said of browsers and of hosts: the person's first */
    words: () => [...all.values()].filter((k) => k.rec.kind === "browser" || k.rec.kind === "host").sort((a, b) => Number(b.person) - Number(a.person)).slice(0, 2 * WORDS_MAX).map((k) => k.id),
    digest: () => { const l = forOthers(); return (digest ??= createHash("sha256").update(l.join("\n")).digest("hex")); },
    /** grows with each change here, whose word one is among them */
    rev: () => { setBack(); return rev; },
    /** a device said its signing key: what it signed before is the person's from now on */
    settle: () => tell(settle()),
    onChange: (f: (came: Kept[]) => void) => { listeners.push(f); },
    /** (tests) */
    drop: (id: string) => rmSync(join(dir, `${id}.json`), { force: true }),
  };
}
