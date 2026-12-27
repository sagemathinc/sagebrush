// The page's copy of the global records (host/src/global/records.ts has the rules, host/docs/global.md the design): what
// the person's agents share across their hosts and with the agents in this page. Kept in this browser (db.ts); given to
// and taken from each host the page is connected to (carry.ts).
//   - Whose word: this browser's own signatures, and those of a browser the person vouched for here (`vouch`), or that is one of
//     their account's (`theirs`), are the person's. No host's word makes a record theirs.
//   - Changes go one after another (`turn`), so a version comes after what is here as it's made.
import { sha256Hex } from "../../sha256";
import { hasCredential } from "../../../host/src/secrets";
import { afterOf, bytesOf, check, COPY_BYTES, COPY_MAX, Gone, isSigned, type Kept, type Lived, livedAt, notGiven, oldVersions, overOf, type Rec, type Said, sinceOf, textOf, THREAD_MAX, trustedKeys, versioned, VERSIONS_MAX, wordsIn } from "../../../host/src/global/records";
import { everTheirs, wordRoom } from "../../../host/src/global/hostword";
import { openShares, spent } from "../../../host/src/global/shares";
import { signedBy, type SignKey } from "../../workspace/hostlink/sign-key";

/** A record as it's kept. got: when it came; since: when there was one (records.ts), if earlier; from: the host it came from, none: made in this browser. there: some host has it
 *  (one no host has goes at a sign-out: workspace/hostlink/sign-out.ts, onlyHere). lived: how long this copy had lived then
 *  (records.ts: Lived). */
export type Row = { id: string; rec: Rec; got: number; since?: number; from?: string; there?: true; lived?: number };
export type Db = {
  /** the records, this browser's id (made once), how long this copy has lived, and the threads that went from it */
  load(): Promise<{ rows: Row[]; id: string; lived?: Lived; gone?: [string, string[]][] }>;
  /** done once they're stored for good. back: threads that went and are here again */
  put(rows: Row[], back?: string[]): Promise<void>;
  /** gone: the threads among them */
  remove(ids: string[], gone?: [string, string[]][]): Promise<void>;
  /** how long this copy has lived by `now`, counted on for all its tabs */
  lived(now: number): Promise<Lived>;
  /** what each chat was told of the board (board.ts) */
  told?(next?: unknown): Promise<unknown>;
  /** those that went to make room (shares.ts), by id: not taken again. drop: these go now, and are among them */
  roomed?(): Promise<string[]>; drop?(ids: string[], roomed: string[]): Promise<void>;
};
export type Gave = { took: string[]; had: number; refused: { at: number; id?: string; why: string; /** later, it may be taken */ later?: true }[] };
/** what's over is cleared out so often */
const CLEAR_MS = 6 * 3_600_000;

const enc = new TextEncoder();
export const hashOf = (s: string | Uint8Array) => sha256Hex(typeof s === "string" ? enc.encode(s) : s);
export const idOf = (r: Rec) => hashOf(textOf(r)).slice(0, 40);
/** A browser's code, shown in both of the person's browsers so that they can compare them: 100 bits of its key's hash, as
 *  20 letters and digits (none of I, L, O and U) in groups of 5. */
const DIGITS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const codeOf = (key: string) => [...BigInt(`0x${hashOf(key).slice(0, 25)}`).toString(32).padStart(20, "0")].map((c) => DIGITS[parseInt(c, 32)]).join("").replace(/(.{5})(?=.)/g, "$1 ");

export type CopyOptions = { db: Db; signer: () => Promise<SignKey>; now?: () => number; /** the keys of the person's other browsers, by the account (page/global.ts) */ theirs?: () => string[]; /** another tab is told */ tell?: (ids: string[]) => void; verify?: typeof signedBy; /** (tests) how many records one share is, and the whole copy */ share?: number; most?: number };
export async function openCopy(o: CopyOptions) {
  const now = o.now ?? Date.now, verify = o.verify ?? signedBy, most = o.most ?? COPY_MAX;
  const all = new Map<string, Kept>(), rows = new Map<string, Row>(), about = new Map<string, Kept[]>(), size = new Map<string, number>(), listeners = new Set<(ids: string[]) => void>();
  let given: { ids: string[]; digest: string; rev: number } | null = null, bytes = 0, rev = 0, keys = new Set<string>(), over = false, queue: Promise<unknown> = Promise.resolve();
  const key = await o.signer(), { rows: had, id: me, lived, gone: went } = await o.db.load(), gone = new Gone(went), shares = openShares(o.share), looked = new Map<string, number>();
  let roomed = new Set(await o.db.roomed?.() ?? []);
  let age: Lived = lived ?? { lived: 0, wall: now() };
  const livedNow = () => livedAt(age, now()).lived, hadFor = (k: Kept) => livedNow() - (rows.get(k.id)?.lived ?? Infinity);

  function hold(r: Row) {
    if (!all.has(r.id)) { const n = bytesOf(JSON.stringify(r.rec)); size.set(r.id, n); bytes += n; }
    const k: Kept = { id: r.id, rec: r.rec, person: isSigned(r.rec.by) && keys.has(r.rec.by.key), since: Math.min(r.since ?? r.got, now()), ...(r.from ? { from: r.from } : {}) };
    rows.set(r.id, r);
    all.set(r.id, k);
    shares.hold(k, size.get(r.id)!, r.got);
    gone.back(r.rec.of);
    const l = about.get(r.rec.of) ?? [];
    about.set(r.rec.of, [...l.filter((x) => x.id !== r.id), k]);
  }
  /** Not kept after all. */
  function drop(r: Row) {
    bytes -= size.get(r.id) ?? 0;
    size.delete(r.id); rows.delete(r.id); all.delete(r.id); shares.drop(r.id);
    const l = (about.get(r.rec.of) ?? []).filter((x) => x.id !== r.id);
    if (l.length) about.set(r.rec.of, l); else about.delete(r.rec.of);
  }
  /** What there is on whose word is the person's: the account's other browsers as this one's own yes to each, made before any no. */
  const words = (): Kept[] => [...all.values(), ...(o.theirs?.() ?? []).map((of): Kept => ({ id: `account ${of}`, rec: { kind: "browser", of, by: { key: key.key }, after: [], data: { mine: true } } as unknown as Rec, person: true, since: 0 }))];
  /** Whose word is the person's, looked at again when a browser was vouched for, or no longer. */
  function settle() {
    const next = trustedKeys([key.key], words());
    if (next.size === keys.size && [...next].every((x) => keys.has(x))) return false;
    keys = next;
    for (const r of rows.values()) hold(r);
    return true;
  }
  const tell = (ids: string[], elsewhere = true) => { rev++; if (elsewhere && ids.length) o.tell?.(ids); for (const f of [...listeners]) { try { f(ids); } catch (e) { console.warn("global:", e); } } };
  for (const r of had) if (check(r.rec).ok) hold(r);
  settle();
  /** What the person wrote, and no host has yet. */
  const onlyHere = (k: Kept) => isSigned(k.rec.by) && !rows.get(k.id)?.there;
  /** Inside a turn: what nothing hangs on any more goes (records.ts): a note's older versions, of all or of `notes`, but for
   *  the person's that no host has yet (a bookmark's or a history's go at once, also in a browser with no host: what was
   *  taken off is gone, and a week of history is written anew many times); and threads that are over, once a host has all of one. The hosts' own boards keep
   *  those they had. */
  async function letGo(notes?: Iterable<string>): Promise<number> {
    const old = (x: Kept[]) => oldVersions(x).filter((k) => k.rec.kind !== "note" || !onlyHere(k)), threads: [string, string[]][] = [];
    const l = notes ? [...new Set(notes)].flatMap((of) => old(about.get(of) ?? [])) : [...about].flatMap(([of, x]) => {
      const o = overOf(x, hadFor);
      if (versioned(x[0].rec.kind) && o.length < x.length) return old(x);
      if (!o.length || !o.every((k) => rows.get(k.id)?.there)) return [];
      threads.push([of, o.map((k) => k.id)]);
      return o;
    });
    if (!l.length) return 0;
    await o.db.remove(l.map((k) => k.id), threads);
    for (const [of, ids] of threads) gone.add(of, ids);
    for (const k of l) { const r = rows.get(k.id); if (r) drop(r); }
    rev++;
    return l.length;
  }
  /** The ids of all this copy has for others: but for a note's older versions, once a host has them. */
  function forOthers() {
    if (!given || given.rev !== rev) {
      const not = new Set([...about.values()].flatMap(notGiven).filter((k) => !onlyHere(k)).map((k) => k.id)), ids = [...all.keys()].filter((id) => !not.has(id)).sort();
      given = { ids, digest: hashOf(ids.join("\n")), rev };
    }
    return given;
  }

  const room1 = (r: Rec) => wordRoom(r, isSigned(r.by) && keys.has(r.by.key), r.kind === "host" || r.kind === "outside" ? everTheirs([key.key], words()) : keys, all.values());
  /** Why there's no room for one more, or null. `with1`: of the same, about to be kept with it; `more`: of any. */
  function full(r: Rec, with1 = 0, more = 0): { why: string } | null {
    const count = all.size + more, words = room1(r);
    // (what the person says of their browsers and hosts always has room: a no mustn't fail because others filled this)
    if (words && count < most + words) return null;
    if (count >= most || bytes >= COPY_BYTES) return { why: "this browser holds the records it can" };
    if (isSigned(r.by) && keys.has(r.by.key)) return null;
    if ((about.get(r.of) ?? []).filter((k) => !k.person).length + with1 >= (versioned(r.kind) ? VERSIONS_MAX : THREAD_MAX)) return { why: "there are too many versions of that already" };
    return null;
  }
  /** Room in a host's share: the oldest it brought that says nothing any more goes. False: there is none. */
  async function room(from: string, share: string): Promise<boolean> {
    if (Math.abs(now() - (looked.get(share) ?? -Infinity)) < 60_000) return false;
    looked.set(share, now());
    const l = shares.oldest(spent(all.values(), from, now()), share).map((k) => k.id);
    if (!l.length) return false;
    const next = new Set([...roomed, ...l].slice(-COPY_MAX));
    await o.db.drop?.(l, [...next]);
    roomed = next;
    for (const id of l) drop(rows.get(id)!);
    rev++;
    return true;
  }
  /** One thing after another; nothing more once this copy is over (signed out). */
  function turn<T>(run: () => Promise<T>): Promise<T> {
    const p = queue.then(() => { if (over) throw new Error("signed out"); return run(); });
    queue = p.catch(() => {});
    return p;
  }
  async function take(list: unknown[], from: string, ages: readonly unknown[]): Promise<Gave> {
    const got: Gave = { took: [], had: 0, refused: [] }, add: Row[] = [], back: [string, string[]][] = [], went: [number, unknown][] = [];
    const one = async (at: number, x: unknown, last = false): Promise<void> => {
      const c = check(x);
      if (!c.ok) { got.refused.push({ at, why: (c as { why: string }).why }); return; }
      const id = idOf(c.rec);
      if (rows.has(id)) { got.had++; return; }
      if (roomed.has(id)) { got.refused.push({ at, id, why: "it went from here, to make room" }); return; }
      // (of a thread that went: had, unless something else in it comes along)
      if (gone.has(id)) { if (last) got.had++; else went.push([at, x]); return; }
      if (isSigned(c.rec.by) && !(await verify(c.rec.by.key, c.rec.sig!, textOf(c.rec)))) { got.refused.push({ at, id, why: "its signature is wrong" }); return; }
      // (a version of a note that a later one here stands for)
      const here = versioned(c.rec.kind) ? about.get(c.rec.of) : undefined;
      if (here && oldVersions([...here, { id, rec: c.rec, person: false, since: 0, from }]).some((k) => k.id === id)) { got.had++; return; }
      const no = hasCredential(wordsIn(c.rec)) ? { why: "it contains what looks like a credential" } : full(c.rec);
      if (no) { got.refused.push({ at, id, ...no }); return; }
      const free = (isSigned(c.rec.by) && keys.has(c.rec.by.key)) || !!room1(c.rec), over1 = () => (free ? null : shares.no(c.rec, from, bytesOf(JSON.stringify(c.rec)), now()));
      let no1 = over1();
      if (no1?.full && await room(from, no1.full)) no1 = over1();
      if (no1) { got.refused.push({ at, id, why: no1.why, later: true }); return; }
      const got1 = now(), since = sinceOf(got1, ages[at]), r: Row = { id, rec: c.rec, got: got1, ...(since < got1 ? { since } : {}), from, there: true, lived: livedNow() }, was = gone.back(c.rec.of);
      if (was) back.push([c.rec.of, was]);
      // (held at once, so the limits count it; kept together, below)
      hold(r); add.push(r); got.took.push(id);
    };
    for (const [at, x] of list.entries()) await one(at, x);
    for (const [at, x] of went) await one(at, x, true);
    if (over) throw new Error("signed out");
    // (what couldn't be kept isn't here: it's asked for again)
    if (add.length) try { await o.db.put(add.filter((r) => rows.has(r.id)), back.map(([of]) => of)); } catch (e) { for (const r of add) drop(r); for (const b of back) gone.add(...b); tell([], false); throw e; }
    settle();
    // (a tab that can't clear out now does it later)
    if (add.length) { await letGo(add.filter((r) => versioned(r.rec.kind)).map((r) => r.rec.of)).catch(() => {}); tell(got.took); }
    return got;
  }
  type Make = { kind: Rec["kind"]; of: string; data: object; by: "person" | Omit<Said, "host" | "name"> };
  /** Inside a turn: new records, each by the person (signed) or an agent of this page, kept together. One that can't be is
   *  given back as why; `whole`: then none of them is kept. `check`: none is kept, only said whether they could be. */
  async function makeAll(list: Make[], whole = false, checked = false): Promise<(Kept | { why: string })[]> {
    const out: (Row | { why: string })[] = [], rows1: Row[] = [];
    for (const { kind, of, data, by } of list) {
      const person = by === "person", with1 = whole ? rows1.filter((r) => r.rec.of === of) : [], l: Kept[] = [...(about.get(of) ?? []), ...with1.map((r) => ({ id: r.id, rec: r.rec, person: isSigned(r.rec.by), since: r.got }))];
      const who: Rec["by"] = by === "person" ? { key: key.key } : { host: me, name: "the browser page", ...by };
      const rec: Rec = JSON.parse(JSON.stringify({ v: 2, kind, of, ...afterOf(kind, who, l), by: who, data }));
      if (person) rec.sig = await key.sign(textOf(rec));
      const c = check(rec), no = !c.ok ? { why: (c as { why: string }).why } : full(rec, with1.length, rows1.length);
      if (no) { out.push({ why: no.why }); continue; }
      const r: Row = { id: idOf(rec), rec, got: now(), lived: livedNow() };
      rows1.push(r); out.push(r);
    }
    if (over) throw new Error("signed out");
    const bad = whole ? out.find((r): r is { why: string } => "why" in r) : undefined;
    if (bad) return list.map(() => bad);
    if (checked) return [];
    if (rows1.length) { await o.db.put(rows1); for (const r of rows1) hold(r); settle(); const kept = new Map(rows1.map((r) => [r.id, all.get(r.id)!])); await letGo(rows1.filter((r) => versioned(r.rec.kind)).map((r) => r.rec.of)).catch(() => {}); tell(rows1.map((r) => r.id)); return out.map((r) => ("why" in r ? r : kept.get(r.id)!)); }
    return out.map((r) => ("why" in r ? r : all.get(r.id)!));
  }
  async function make(kind: Rec["kind"], of: string, data: object, by: Make["by"]): Promise<Kept> {
    const [r] = await makeAll([{ kind, of, data, by }]);
    if ("why" in r) throw new Error(r.why);
    return r;
  }
  const clear = () => turn(async () => {
    age = await o.db.lived(now());
    // (kept before this was counted: from now on)
    const none = [...rows.values()].filter((r) => r.lived === undefined).map((r) => ({ ...r, lived: age.lived }));
    if (none.length) { await o.db.put(none); for (const r of none) rows.set(r.id, r); }
    return letGo();
  }).then((n) => { if (n) tell([], false); return n; });
  void clear().catch(() => {});
  const every = setInterval(() => void clear().catch(() => {}), CLEAR_MS);
  return {
    clear,
    me, key: key.key, code: codeOf(key.key),
    get rev() { return rev; },
    turn, make, makeAll,
    /** Records from a host (its id), and how long it has had each. */
    add: (list: unknown[], from: string, ages: readonly unknown[] = []) => turn(() => take(list, from, ages)),
    age: (r: { id: string }) => { const x = rows.get(r.id); return x ? Math.max(0, now() - (x.since ?? x.got)) : 0; },
    all: () => all.values(), of: (x: string): Kept[] => about.get(x) ?? [], get: (id: string) => all.get(id), /** it went from here, to make room or with its thread */ gone: (id: string) => roomed.has(id) || gone.has(id), ids: () => [...forOthers().ids], rows: () => rows.values(),
    /** What this browser's agents wrote in the last hour, of those kinds, by who wrote it. From the records, so a page
     *  opened again or another tab begins no new hour. */
    lastHour: (is: (r: Rec) => boolean): Said[] => { const t = now(), l: Said[] = []; for (const r of rows.values()) if (!r.from && Math.abs(t - r.got) < 3_600_000 && !isSigned(r.rec.by) && r.rec.by.host === me && r.rec.by.conversation !== undefined && is(r.rec)) l.push(r.rec.by); return l; },
    digest: () => forOthers().digest,
    /** what's marked on kept records (that a host has them) */
    mark: (list: Row[]) => turn(async () => { const l = list.filter((r) => rows.has(r.id)); await o.db.put(l); for (const r of l) rows.set(r.id, r); given = null; }),
    /** another tab wrote these */
    heard: (list: Row[]) => { if (over) return; const news = list.filter((r) => check(r.rec).ok); for (const r of news) hold(r); settle(); if (news.length) tell(news.map((r) => r.id), false); },
    /** The browsers this one doesn't know whose records are here, which only the person can tell. */
    strangers(): { key: string; code: string; count: number; last: number }[] {
      const by = new Map<string, { count: number; last: number }>();
      for (const k of all.values()) if (isSigned(k.rec.by) && !k.person && k.rec.kind !== "browser") { const x = by.get(k.rec.by.key) ?? { count: 0, last: 0 }; by.set(k.rec.by.key, { count: x.count + 1, last: Math.max(x.last, k.since) }); }
      for (const x of by.keys()) if ((about.get(x) ?? []).some((k) => k.person && k.rec.kind === "browser")) by.delete(x);
      return [...by].map(([key, x]) => ({ key, code: codeOf(key), ...x }));
    },
    /** The person says whether another browser is theirs. */
    /** The account's browsers changed. */
    known: () => { if (!over && settle()) tell([], false); },
    vouch: (key: string, mine: boolean) => turn(() => make("browser", key, { mine }, "person")),
    onChange: (f: (ids: string[]) => void) => { listeners.add(f); return () => void listeners.delete(f); },
    stop: () => { over = true; clearInterval(every); listeners.clear(); },
  };
}
export type Copy = Awaited<ReturnType<typeof openCopy>>;
