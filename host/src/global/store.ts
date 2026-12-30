// This host's copy of the global records (records.ts has the rules, docs/global.md the design): a file each,
// <host>/global/records/<id>.json, with the host's MAC over what the host found out about it (whether it's the person's,
// where it came from, and since when there has been one, by this host's clock as it counts on where that is put back: setBack). A file changed outside the host is left out, and the next page that connects gives the record again.
//
// The person's word: a record signed by a device paired with this host, or by a browser such a device vouched for, is
// taken as the person's when it comes, or later, once that device has said its key. It stays taken when the device is
// removed: what the person decided doesn't go with an old laptop. Nothing that comes after is.
import { createHash, createHmac, createPublicKey, timingSafeEqual, verify } from "node:crypto";
import { readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { hasCredential, inName, scrubCredentials } from "../secrets.ts";
import { filesIn, openFolder, readState, type StateFormat, writeFileAtomic, writeState } from "../state-file.ts";
import { everTheirs, isWord, wordRoom } from "./hostword.ts";
import { afterOf, bytesOf, check, COPY_BYTES, COPY_MAX, Gone, goesNow, goesOnce, isSigned, type Kept, type Lived, livedAt, namesAll, placesOf, type Rec, REC_ID, oldVersions, type Said, sinceOf, textOf, THREAD_MAX, topOf, trustedKeys, versioned, VERSIONS_MAX, type Went, wordsIn, WORDS_MAX } from "./records.ts";
import { LetGo, openShares, spent, whatWent } from "./shares.ts";

export const idOf = (r: Rec) => createHash("sha256").update(textOf(r)).digest("hex").slice(0, 40);
/** (less than this isn't looked at: setBack) */
const BACK_MS = 60_000;
/** threads that are over are looked for so often */
const CLEAR_MS = 6 * 3_600_000;
/** What that goes by, beside the records: how long this copy has lived, how long it had when it got each record of a thread
 *  (one that isn't there: now), and the threads that went. */
type Ages = Lived & { had: Record<string, number>; gone: Went[] };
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

/** What went to make room (shares.ts): not taken again. */
const GONE: StateFormat<[string, string[]][]> = { name: "global records gone", version: 1, initial: () => [], check: LetGo.check };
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
export type Gave = { took: string[]; had: number; refused: { at: number; id?: string; why: string; /** it may be taken in a while */ later?: true }[]; /** what went from here is wanted again: something new is said of the same */ again?: true };

export function openGlobal(o: GlobalOptions) {
  const log = o.log ?? (() => {}), now = o.now ?? Date.now, most = o.most ?? COPY_MAX, dir = join(o.dir, "records");
  openFolder(dir, log);
  const macOf = (k: Kept) => createHmac("sha256", Buffer.from(o.macKey)).update(JSON.stringify(["global record, v2", k.id, k.person, k.from ?? null, k.since])).digest("hex");
  const same = (a: string, b: unknown) => { const x = Buffer.from(a, "hex"), y = Buffer.from(typeof b === "string" ? b : "", "hex"); return x.length === y.length && timingSafeEqual(x, y); };
  const all = new Map<string, Kept>(), about = new Map<string, Kept[]>(), size = new Map<string, number>();
  let bytes = 0, rev = 0, digest: string | null = null, newest = 0, top = 0, places: { rev: number; is: ReturnType<typeof placesOf> } | undefined;
  /** by how much this host's clock was put back, in all: the files have times as if it hadn't been */
  let back = 0;
  const clock = join(o.dir, "clock.json"), clockMac = (ms: number) => createHmac("sha256", Buffer.from(o.macKey)).update(JSON.stringify(["global clock, v1", ms])).digest("hex");
  try { const x = JSON.parse(readFileSync(clock, "utf8")); if (Number.isSafeInteger(x.back) && x.back > 0 && same(clockMac(x.back), x.mac)) back = x.back; } catch {}
  const listeners: ((came: Kept[]) => void)[] = [], leaving: ((thread: string, goes: Kept[], over: boolean) => void)[] = [];
  const agesAt = join(o.dir, "ages.json"), had = new Map<string, number>();
  let was: Ages | null = null, noAges = "", every: ReturnType<typeof setInterval> | undefined;
  // (never written over then, a newer host's say: so nothing goes, as it would come back)
  try { was = readState(agesAt, AGES); } catch (e) { noAges = (e as Error).message; log(`[global] no thread is cleared out: ${noAges}`); }
  let age: Lived = was ?? { lived: 0, wall: now() };
  let gone = new Gone();
  /** something new came of what went from here (Gave) */
  let again = false;
  /** for how long this copy has had one, of the time it has lived */
  const hadFor = (k: Kept) => age.lived - (had.get(k.id) ?? Infinity);
  /** how much others have put here; what of it went again; and when room was last looked for in a share */
  const shares = openShares(o.share), goneAt = join(o.dir, "gone.json"), looked = new Map<string, number>();
  let letGo = new LetGo();
  try { letGo = new LetGo(readState(goneAt, GONE)); } catch (e) { log(`[global] what went to make room isn't known: ${(e as Error).message}`); }
  const leavers: ((of: string[]) => void)[] = [];

  /** got: when it came, as the files have times (`back`). Of one that is here already that stays. */
  function keep(k: Kept, len: number, got = now() + back) {
    const was = all.get(k.id);
    rev++;
    newest = Math.max(newest, k.since);
    top = topOf(top, k);
    all.set(k.id, k);
    const l = about.get(k.rec.of) ?? [];
    about.set(k.rec.of, was ? l.map((x) => (x.id === k.id ? k : x)) : [...l, k]);
    if (!was) { size.set(k.id, len); bytes += len; digest = null; if (goesOnce(k.rec)) { had.set(k.id, livedAt(age, now()).lived); if (gone.back(k.rec.of)) again = true; } }
    shares.hold(k, size.get(k.id)!, got);
  }
  /** Not kept any more. (A file that couldn't be deleted now is, as this host starts again: `gone` or `letGo` has it.) */
  function drop(k: Kept) {
    try { rmSync(join(dir, `${k.id}.json`), { force: true }); } catch (e) { log(`[global] ${k.id} couldn't be cleared out: ${(e as Error).message}`); }
    bytes -= size.get(k.id) ?? 0; digest = null; rev++;
    size.delete(k.id); all.delete(k.id); had.delete(k.id); shares.drop(k.id);
    const l = (about.get(k.rec.of) ?? []).filter((x) => x.id !== k.id);
    if (l.length) about.set(k.rec.of, l); else about.delete(k.rec.of);
  }
  /** Of what these are of, the versions that say nothing any more go (records.ts, oldVersions). */
  function tidy(l: Iterable<Kept>) { for (const of of new Set([...l].flatMap((k) => (versioned(k.rec.kind) ? [k.rec.of] : [])))) for (const k of oldVersions(about.get(of) ?? [])) drop(k); }
  /** Whether this host's own board has what is said in those of a thread, and says so: before any of them goes. */
  function kept(of: string, l: Kept[], over: boolean): boolean {
    try { for (const f of leaving) f(of, l, over); return true; } catch (e) { log(`[global] ${of} isn't cleared out: ${(e as Error).message}`); return false; }
  }
  /** Threads in which nobody has said anything for weeks go (records.ts, threadOver). This host's own board keeps them, and
   *  its agents find them there: it has taken what it needs before anything goes, and what goes is noted before too. */
  function clear(): number {
    setBack();
    age = livedAt(age, now());
    if (noAges) return 0;
    const goes = goesNow(about, gone, hadFor, (of, l) => kept(of, l, true));
    const next = new Gone(gone.list()), ids = new Set(goes.flatMap(([, l]) => l));
    for (const x of goes) next.add(...x);
    try { writeState(agesAt, AGES, { ...age, had: Object.fromEntries([...had].filter(([id]) => !ids.has(id))), gone: next.list() }); } catch (e) {
      log(`[global] no thread is cleared out: how long each has been here couldn't be saved: ${(e as Error).message}`);
      return 0;
    }
    gone = next;
    for (const id of ids) drop(all.get(id)!);
    if (goes.length) { rev++; log(`[global] cleared out ${goes.length} threads in which nobody had said anything for weeks`); }
    return goes.length;
  }
  /** Room in a host's share: the oldest it brought that says nothing any more goes. False: there is none. */
  function room(from: string, share: string): boolean {
    const t = now() + back;
    if (t - (looked.get(share) ?? -Infinity) < 60_000) return false;
    looked.set(share, t);
    const l = shares.oldest(spent(all.values(), from, now(), (of) => gone.over(of)), share).filter((x) => !x.l.some((k) => k.rec.kind === "post") || kept(x.of, x.l, false));
    if (!l.length) return false;
    // (written before anything goes: what is on it and here still as the host starts goes then)
    const next = new LetGo(letGo.list());
    for (const x of l) next.add(x.of, x.l.map((k) => k.id));
    try { writeState(goneAt, GONE, next.list()); } catch (e) { log(`[global] ${(e as Error).message}`); return false; }
    letGo = next;
    for (const k of l.flatMap((x) => x.l)) drop(k);
    log(`[global] ${l.reduce((n, x) => n + x.l.length, 0)} old records of a host's went to make room`);
    const whole = [...new Set(l.map((x) => x.of))].filter((of) => !about.has(of));
    if (whole.length) for (const f of leavers) { try { f(whole); } catch (e) { log(`[global] a listener failed: ${(e as Error).message}`); } }
    return true;
  }
  /** Something new is said of what went from here: the rest of it may come again. */
  function wanted(l: Kept[]) {
    const ofs = whatWent(l, about, letGo);
    if (!ofs.length) return;
    again = true;
    for (const of of ofs) letGo.back(of);
    try { writeState(goneAt, GONE, letGo.list()); } catch (e) { log(`[global] ${(e as Error).message}`); }
  }
  /** This host's clock was put back: everything stays as old as it was, or a claim would hold for as long as the clock was
   *  ahead. Told by the latest this host has seen it at; after a start, by the newest there is. */
  function setBack() {
    const t = now(), by = newest - t;
    if (by <= BACK_MS) { newest = Math.max(newest, t); return; }
    newest = t; back += by;
    for (const k of [...all.values()]) keep({ ...k, since: k.since - by }, 0);
    try { writeFileAtomic(clock, JSON.stringify({ back, mac: clockMac(back) })); } catch (e) { log(`[global] the clock was put back, which couldn't be kept: ${(e as Error).message}`); }
  }
  const fileOf = (k0: Kept) => { const k = { ...k0, since: k0.since + back }; return JSON.stringify({ rec: k.rec, person: k.person, since: k.since, ...(k.from ? { from: k.from } : {}), mac: macOf(k) }); };
  function save(k: Kept) {
    const t = fileOf(k);
    writeFileAtomic(join(dir, `${k.id}.json`), t);
    keep(k, bytesOf(t));
  }
  let older = 0;
  for (const f of filesIn(dir)) {
    const id = f.replace(/\.json$/, "");
    if (f === id || !REC_ID.test(id)) continue;
    // (the host stopped as it went)
    if (letGo.has(id)) { rmSync(join(dir, f), { force: true }); continue; }
    try {
      const t = readFileSync(join(dir, f), "utf8"), x = JSON.parse(t), c = check(x.rec);
      // (from before records said what they come after: not read, and left where it is)
      if (x.rec?.v === 1) { older++; continue; }
      const k: Kept | null = c.ok && Number.isSafeInteger(x.since) ? { id, rec: c.rec, person: x.person === true, since: x.since, ...(typeof x.from === "string" ? { from: x.from } : {}) } : null;
      if (!k || idOf(k.rec) !== id || !same(macOf(k), x.mac)) throw new Error("it isn't as this host wrote it");
      // (when it came: its file's own time, from before the clock was put back if that's ahead)
      const at = statSync(join(dir, f)).mtimeMs;
      keep({ ...k, since: k.since - back }, bytesOf(t), at > now() ? at : at + back);
    } catch (e) { log(`[global] ${f} is left out: ${(e as Error).message}`); }
  }
  for (const [id, at] of Object.entries(was?.had ?? {})) if (had.has(id)) had.set(id, at);
  // (those that went: one that is still here was to be deleted as this host stopped, unless something new came in its thread)
  for (const [of, ids, stayed] of was?.gone ?? []) {
    const l = about.get(of) ?? [], went = new Set(ids), known = new Set([...ids, ...stayed]);
    if (!l.every((k) => known.has(k.id))) continue;
    gone.add(of, ids, stayed);
    for (const k of l) if (went.has(k.id)) drop(k);
  }
  tidy(all.values());
  if (older) log(`[global] ${older} records of an earlier kind aren't read`);

  /** Which of the signed ones are the person's now: those that weren't known for it before. */
  function settle(): Kept[] {
    const keys = trustedKeys(o.signers(), all.values()), turned: Kept[] = [];
    for (const k of all.values()) if (!k.person && isSigned(k.rec.by) && keys.has(k.rec.by.key)) turned.push({ ...k, person: true });
    for (const k of turned) { try { save(k); } catch (e) { log(`[global] ${k.id}: ${(e as Error).message}`); keep(k, 0); } }
    tidy(turned);
    return turned.filter((k) => all.has(k.id));
  }
  const tell = (came: Kept[]) => { if (came.length) for (const f of listeners) { try { f(came); } catch (e) { log(`[global] a listener failed: ${(e as Error).message}`); } } };
  /** Why there's no room for one more, or null. `with1`: of the same, about to be kept with it. What the person says of their
   *  browsers and hosts always has room: a no mustn't fail because others filled this copy. */
  function full(r: Rec, person: boolean, len: number, with1 = 0, ever: Set<string> = new Set()): { why: string; later?: true } | null {
    const more = wordRoom(r, person, ever, all.values());
    if (more && all.size < most + more) return null;
    if (all.size >= most || bytes + len > COPY_BYTES) return { why: "this copy holds the records it can", later: true };
    const l = about.get(r.of) ?? [];
    // (signed by a browser that isn't known here yet: it may turn out to be theirs, and then its latest counts)
    const signed = isSigned(r.by), few = r.kind === "note" && !signed;
    if (!person && l.filter((k) => !k.person && (r.kind !== "note" || isSigned(k.rec.by) === signed)).length + with1 >= (few ? VERSIONS_MAX : THREAD_MAX)) return { why: "there are too many versions of that already" };
    return null;
  }

  /** Records from elsewhere: each checked by itself, so one bad one stops none of the others. from: the host they're from,
   *  or "page". ages: how long where they come from has had each, in ms. */
  function add(list: unknown[], from?: string, ages: readonly unknown[] = []): Gave {
    setBack();
    again = false;
    const got: Gave = { took: [], had: 0, refused: [] }, came: Kept[] = [], went: { x: unknown; at: number; id: string }[] = [];
    // (whose word is the person's, with what these say of other browsers: one they take back here counts for none of them)
    const said = list.flatMap((x) => { const c = check(x); return c.ok && c.rec.kind === "browser" && signedRight(c.rec) ? [{ id: idOf(c.rec), rec: c.rec, person: false, since: 0 }] : []; });
    const keys = trustedKeys(o.signers(), [...all.values(), ...said]), ever = everTheirs(o.ever?.() ?? [], [...all.values(), ...said]);
    const one = (x: unknown, at: number) => {
      const c = check(x);
      if (!c.ok) { got.refused.push({ at, why: c.why }); return; }
      const id = idOf(c.rec), no = (why: string, later?: true) => { got.refused.push({ at, id, why, ...(later ? { later } : {}) }); };
      if (all.has(id)) { got.had++; return; }
      if (gone.has(id)) { went.push({ x, at, id }); return; }
      if (letGo.has(id)) return no("it went from here, to make room");
      if (isSigned(c.rec.by) && !signedRight(c.rec)) return no("its signature is wrong");
      const t = JSON.stringify(c.rec), person = isSigned(c.rec.by) && keys.has(c.rec.by.key), over1 = hasCredential(wordsIn(c.rec), o.known?.() ?? []) ? { why: "it contains what looks like a credential" } : full(c.rec, person, bytesOf(t), 0, ever);
      if (over1) return no(over1.why, over1.later);
      const k: Kept = { id, rec: c.rec, person, since: sinceOf(now(), ages[at]), ...(from ? { from } : {}) };
      // (one that a later version here has replaced)
      if (oldVersions([...(about.get(c.rec.of) ?? []), k]).includes(k)) { got.had++; return; }
      // (the person's, and what always has room: whatever room others have)
      const free = !from || person || !!wordRoom(c.rec, person, ever, all.values()), len = bytesOf(t);
      let over = free ? null : shares.no(c.rec, from!, len, now() + back);
      if (over?.full && room(from!, over.full)) over = shares.no(c.rec, from!, len, now() + back);
      if (over) return no(over.why, true);
      try { save(k); } catch (e) { return no(`it couldn't be saved: ${(e as Error).message}`, true); }
      got.took.push(id);
      came.push(k);
      // (each as it comes: what goes for a later one of these stays gone)
      wanted([k]);
    };
    list.forEach(one);
    // (of a thread that went: had, unless something else in it came along)
    for (const w of went) if (gone.has(w.id)) got.had++; else one(w.x, w.at);
    if (again) got.again = true;
    const turned = came.length ? settle() : [];
    tidy(came);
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
      if (g.again) got.again = true;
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
    setBack();
    const k = made(kind, of, data, by, since, [], no);
    if (k && !all.has(k.id)) { save(k); wanted([k]); tell([k]); }
    return k;
  }
  /** …checked, and not kept yet. `with1`: those about the same to be kept with it. */
  function made(kind: Rec["kind"], of: string, data: object, by: Said, since: number, with1: Kept[] = [], no?: (why: string) => void): Kept | null {
    const known = o.known?.() ?? [], rec: Rec = { v: 2, kind, of, ...afterOf(kind, by, [...(about.get(of) ?? []), ...with1], with1.reduce((n, k) => Math.max(n, k.rec.n), top)), by, data: masked(data as Record<string, unknown>, known) };
    const c = check(JSON.parse(JSON.stringify(rec))), why = c.ok ? (inName(rec.data.name, known) ? "a key this host knows is in its name" : full(c.rec, false, 0, with1.length)?.why) : c.why;
    if (!c.ok || why) { log(`[global] a ${kind} of ${of} stays on this host: ${why}`); no?.(String(why)); return null; }
    return { id: idOf(c.rec), rec: c.rec, person: false, since };
  }
  /** What an agent of this host's does in a thread, in several records: all of them, or none. */
  function makeAll(of: string, list: { kind: Rec["kind"]; data: object }[], by: Said): boolean {
    setBack();
    const l: Kept[] = [];
    for (const { kind, data } of list) for (let whole = false; !whole; ) {
      whole = kind !== "done" || namesAll([...(about.get(of) ?? []), ...l]);
      const k = made(kind, of, data, by, now(), l);
      if (!k) return false;
      l.push(k);
    }
    const news = l.filter((k) => !all.has(k.id)), at = (k: Kept) => join(dir, `${k.id}.json`), wrote: Kept[] = [];
    try { for (const k of news) { wrote.push(k); writeFileAtomic(at(k), fileOf(k)); } } catch (e) {
      log(`[global] ${of}: ${(e as Error).message}`);
      for (const k of wrote) rmSync(at(k), { force: true });
      return false;
    }
    for (const k of news) keep(k, bytesOf(fileOf(k)));
    wanted(news);
    tell(news);
    return true;
  }
  return {
    add, addAll, make, makeAll, clear,
    /** once whoever keeps something of a thread listens (`onLeave`): what's over goes, now and every few hours */
    begin: () => { clear(); every ??= setInterval(clear, CLEAR_MS); every.unref?.(); },
    stop: () => { clearInterval(every); every = undefined; },
    /** whether that thread went from here: what stays of it says only that it ended */
    over: (thread: string) => gone.over(thread),
    /** told of a thread before these of it go (over: all of it does, but for what stays of such a one); one that throws keeps
     *  them here */
    onLeave: (f: (thread: string, goes: Kept[], over: boolean) => void) => { leaving.push(f); },
    all: () => { setBack(); return all.values(); }, of: (id: string): Kept[] => { setBack(); return about.get(id) ?? []; }, get: (id: string) => all.get(id), /** it went from here, to make room or with its thread */ gone: (id: string) => letGo.has(id) || gone.has(id), /** all of it went, to make room */ went: (of: string) => letGo.some(of) && !about.has(of), count: () => all.size,
    /** how long this host has had one, for whoever it's given to */
    age: (k: Kept) => { setBack(); return Math.max(0, now() - (all.get(k.id) ?? k).since); },
    /** where a note, a thread or a post ("thread post") stands among all: records.ts, placesOf */
    place: (id: string) => { if (places?.rev !== rev) places = { rev, is: placesOf(all.values()) }; return places.is.get(id); },
    /** the highest number there is, which one made here goes on from */
    top: () => top,
    ids: () => [...all.keys()].sort(),
    /** of what's said of browsers, hosts and agents outside: the person's first */
    words: () => [...all.values()].filter((k) => isWord(k.rec)).sort((a, b) => Number(b.person) - Number(a.person)).slice(0, 2 * WORDS_MAX).map((k) => k.id),
    digest: () => (digest ??= createHash("sha256").update([...all.keys()].sort().join("\n")).digest("hex")),
    /** grows with each change here, whose word one is among them */
    rev: () => { setBack(); return rev; },
    /** a device said its signing key: what it signed before is the person's from now on */
    settle: () => tell(settle()),
    onChange: (f: (came: Kept[]) => void) => { listeners.push(f); },
    /** what notes or threads (their ids) went whole */
    onGone: (f: (of: string[]) => void) => { leavers.push(f); },
    /** (tests) */
    drop: (id: string) => rmSync(join(dir, `${id}.json`), { force: true }),
  };
}
