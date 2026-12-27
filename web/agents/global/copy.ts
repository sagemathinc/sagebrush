// The page's copy of the global records (host/src/global/records.ts has the rules, host/docs/global.md the design): what
// the person's agents share across their hosts and with the agents in this page. Kept in this browser (db.ts); given to
// and taken from each host the page is connected to (carry.ts).
//   - Whose word: this browser's own signatures, and those of a browser the person vouched for here (`vouch`), are the
//     person's. No host's word makes a record theirs.
//   - Changes go one after another (`turn`), so a version comes after what is here as it's made.
import { sha256Hex } from "../../sha256";
import { hasCredential } from "../../../host/src/secrets";
import { afterOf, bytesOf, check, COPY_BYTES, COPY_MAX, isSigned, type Kept, namesAll, placesOf, type Rec, type Said, sinceOf, textOf, THREAD_MAX, topOf, trustedKeys, VERSIONS_MAX, wordsIn } from "../../../host/src/global/records";
import { everTheirs, wordRoom } from "../../../host/src/global/hostword";
import { Gone, openShares, spent, whatWent } from "../../../host/src/global/shares";
import { signedBy, type SignKey } from "../../workspace/hostlink/sign-key";

/** A record as it's kept. got: when it came; since: when there was one (records.ts), if earlier; from: the host it came from, none: made in this browser. there: some host has it
 *  (one no host has goes at a sign-out: workspace/hostlink/sign-out.ts, onlyHere). */
export type Row = { id: string; rec: Rec; got: number; since?: number; from?: string; there?: true };
/** Applied to the latest exclusions in the same transaction as the records, so two tabs keep each other's changes. */
type Edit = (stored: unknown) => [string, string[]][];
function readGone(stored: unknown): Gone {
  try { return new Gone(stored === undefined ? [] : Gone.check(stored)); }
  catch (e) { console.warn("global: what went to make room isn't known:", e); return new Gone(); }
}
const editGone = (edit: (g: Gone) => void): Edit => (stored) => { const g = readGone(stored); edit(g); return g.list(); };
export type Db = {
  /** the records, and this browser's id (made once) */
  load(): Promise<{ rows: Row[]; id: string; /** by how much the clock was put back, in all */ back?: number }>;
  setBack?(ms: number): Promise<unknown>;
  put(rows: Row[], edit?: Edit): Promise<void>;
  /** what each chat was told of the board (board.ts) */
  told?(next?: unknown): Promise<unknown>;
  /** what went to make room (shares.ts): not taken again. drop: these go now, and are in it */
  gone?(): Promise<unknown>; drop?(ids: string[], edit: Edit): Promise<void>;
};
export type Gave = { took: string[]; had: number; refused: { at: number; id?: string; why: string; /** later, it may be taken */ later?: true }[]; /** what went from here is wanted again: something new is said of the same */ again?: true };

/** (less than this isn't looked at: setBack) */
const BACK_MS = 60_000;

const enc = new TextEncoder();
export const hashOf = (s: string | Uint8Array) => sha256Hex(typeof s === "string" ? enc.encode(s) : s);
export const idOf = (r: Rec) => hashOf(textOf(r)).slice(0, 40);
/** A browser's code, shown in both of the person's browsers so that they can compare them: 100 bits of its key's hash, as
 *  20 letters and digits (none of I, L, O and U) in groups of 5. */
const DIGITS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const codeOf = (key: string) => [...BigInt(`0x${hashOf(key).slice(0, 25)}`).toString(32).padStart(20, "0")].map((c) => DIGITS[parseInt(c, 32)]).join("").replace(/(.{5})(?=.)/g, "$1 ");

export type CopyOptions = { db: Db; signer: () => Promise<SignKey>; now?: () => number; /** another tab is told: these came or changed; of these things, those records went */ tell?: (ids: string[], went?: [string, string[]][]) => void; /** a change begins, now; what it gives is called once it's kept or refused */ begin?: () => Promise<() => void>; verify?: typeof signedBy; /** (tests) how many records one share is, and the whole copy */ share?: number; most?: number };
export async function openCopy(o: CopyOptions) {
  const now = o.now ?? Date.now, verify = o.verify ?? signedBy, most = o.most ?? COPY_MAX;
  const all = new Map<string, Kept>(), rows = new Map<string, Row>(), about = new Map<string, Kept[]>(), size = new Map<string, number>(), listeners = new Set<(ids: string[]) => void>();
  let newest = 0, top = 0, places: { rev: number; is: ReturnType<typeof placesOf> } | undefined;
  let bytes = 0, rev = 0, keys = new Set<string>(), over = false, queue: Promise<unknown> = Promise.resolve();
  const key = await o.signer(), { rows: had, id: me, back: back0 = 0 } = await o.db.load(), shares = openShares(o.share), looked = new Map<string, number>();
  const gone = readGone(await o.db.gone?.());
  /** This device's clock was put back by so much, in all: rows have times as if it hadn't been (`tick`), so nothing gets
   *  younger or lies ahead by that. */
  let back = Number.isSafeInteger(back0) && back0 > 0 ? back0 : 0;
  const tick = () => now() + back;
  function setBack() {
    const t = tick(), by = newest - t;
    if (by <= BACK_MS) { newest = Math.max(newest, t); return; }
    back += by; rev++;
    for (const r of rows.values()) hold(r);
    void o.db.setBack?.(back).catch(() => {});
  }

  function hold(r: Row) {
    if (!all.has(r.id)) { const n = bytesOf(JSON.stringify(r.rec)); size.set(r.id, n); bytes += n; }
    const k: Kept = { id: r.id, rec: r.rec, person: isSigned(r.rec.by) && keys.has(r.rec.by.key), since: Math.min((r.since ?? r.got) - back, now()), ...(r.from ? { from: r.from } : {}) };
    newest = Math.max(newest, r.got); top = topOf(top, k);
    rows.set(r.id, r);
    all.set(r.id, k);
    shares.hold(k, size.get(r.id)!, r.got);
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
  const drops = (ids: string[]) => { for (const id of ids) { const r = rows.get(id); if (r) drop(r); } };
  /** Whose word is the person's, looked at again when a browser was vouched for, or no longer. */
  function settle() {
    const next = trustedKeys([key.key], all.values());
    if (next.size === keys.size && [...next].every((x) => keys.has(x))) return;
    keys = next;
    for (const r of rows.values()) hold(r);
  }
  const tell = (ids: string[], elsewhere = true) => { rev++; if (elsewhere && ids.length) o.tell?.(ids); for (const f of [...listeners]) { try { f(ids); } catch (e) { console.warn("global:", e); } } };
  for (const r of had) if (!gone.has(r.id) && check(r.rec).ok) hold(r);
  settle();
  setBack();

  const room1 = (r: Rec) => wordRoom(r, isSigned(r.by) && keys.has(r.by.key), r.kind === "host" ? everTheirs([key.key], all.values()) : keys, all.values());
  /** Why there's no room for one more, or null. `with1`: of the same, about to be kept with it; `more`: of any. */
  function full(r: Rec, with1 = 0, more = 0): { why: string; later?: true } | null {
    const count = all.size + more, room = room1(r);
    // (what the person says of their browsers and hosts always has room: a no mustn't fail because others filled this)
    if (room && count < most + room) return null;
    if (count >= most || bytes >= COPY_BYTES) return { why: "this browser holds the records it can", later: true };
    if (isSigned(r.by) && keys.has(r.by.key)) return null;
    // (signed by a browser that isn't known here yet: it may turn out to be theirs, and then its latest counts)
    const signed = isSigned(r.by), few = r.kind === "note" && !signed;
    if ((about.get(r.of) ?? []).filter((k) => !k.person && (r.kind !== "note" || isSigned(k.rec.by) === signed)).length + with1 >= (few ? VERSIONS_MAX : THREAD_MAX)) return { why: "there are too many versions of that already" };
    return null;
  }
  /** Room in a host's share: the oldest it brought that says nothing any more goes. False: there is none. */
  async function room(from: string, share: string): Promise<boolean> {
    if (tick() - (looked.get(share) ?? -Infinity) < 60_000) return false;
    looked.set(share, tick());
    const l = shares.oldest(spent(all.values(), from, now()), share).map((x): [string, string[]] => [x.of, x.l.map((k) => k.id)]);
    if (!l.length) return false;
    const ids = l.flatMap((x) => x[1]), remove = (g: Gone) => { for (const x of l) g.add(...x); };
    await o.db.drop?.(ids, editGone(remove));
    remove(gone);
    drops(ids);
    tell([], false); o.tell?.([], l);
    return true;
  }
  /** Something new is said of what went from here: the rest of it may come again. */
  const wanted = (ids: string[]) => whatWent(ids.flatMap((id) => all.get(id) ?? []), about, gone);
  async function put(list: Row[], ofs: string[]) {
    if (!ofs.length) return o.db.put(list);
    // A concurrent eviction of the same note may include this update. Leave that whole group excluded.
    const known = new Map(gone.list()), back = (g: Gone) => {
      for (const of of ofs) {
        const ids = g.back(of);
        if (ids && ids.some((id) => !known.get(of)?.includes(id))) g.add(of, ids);
      }
    };
    await o.db.put(list, editGone(back));
    back(gone);
  }
  /** One thing after another; nothing more once this copy is over (signed out). */
  function turn<T>(run: () => Promise<T>): Promise<T> {
    const began = o.begin?.();
    const p = queue.then(async () => { const end = await began; try { if (over) throw new Error("signed out"); setBack(); return await run(); } finally { end?.(); } });
    queue = p.catch(() => {});
    return p;
  }
  async function take(list: unknown[], from: string, ages: readonly unknown[]): Promise<Gave> {
    const got: Gave = { took: [], had: 0, refused: [] }, add: Row[] = [], again: string[] = [];
    // (first what they say of other browsers: whose word the rest is hangs on that)
    const l = [...list.entries()], vouches = ([, x]: [number, unknown]) => (x as { kind?: unknown } | null)?.kind === "browser", first = l.filter(vouches);
    for (const [i, [at, x]] of [...first, ...l.filter((e) => !vouches(e))].entries()) {
      if (i && i === first.length) settle();
      const c = check(x);
      if (!c.ok) { got.refused.push({ at, why: (c as { why: string }).why }); continue; }
      const id = idOf(c.rec);
      if (rows.has(id)) { got.had++; continue; }
      if (gone.has(id)) { got.refused.push({ at, id, why: "it went from here, to make room" }); continue; }
      if (isSigned(c.rec.by) && !(await verify(c.rec.by.key, c.rec.sig!, textOf(c.rec)))) { got.refused.push({ at, id, why: "its signature is wrong" }); continue; }
      const no = hasCredential(wordsIn(c.rec)) ? { why: "it contains what looks like a credential" } : full(c.rec);
      if (no) { got.refused.push({ at, id, ...no }); continue; }
      const free = (isSigned(c.rec.by) && keys.has(c.rec.by.key)) || !!room1(c.rec), over1 = () => (free ? null : shares.no(c.rec, from, bytesOf(JSON.stringify(c.rec)), tick()));
      let no1 = over1();
      if (no1?.full && await room(from, no1.full)) no1 = over1();
      if (no1) { got.refused.push({ at, id, why: no1.why, later: true }); continue; }
      const got1 = tick(), since = sinceOf(got1, ages[at]), r: Row = { id, rec: c.rec, got: got1, ...(since < got1 ? { since } : {}), from, there: true };
      // (held at once, so the limits count it; kept together, below)
      hold(r); add.push(r); got.took.push(id);
      // Only what had gone already: what goes for a later one of these stays gone.
      if (gone.some(r.rec.of)) again.push(id);
    }
    if (over) throw new Error("signed out");
    // (what couldn't be kept isn't here: it's asked for again)
    const ofs = wanted(again);
    if (add.length) try { await put(add.filter((r) => rows.has(r.id)), ofs); } catch (e) { drops(add.map((r) => r.id)); settle(); tell([], false); throw e; }
    settle();
    // A failed write must not let an older version come back by itself.
    if (ofs.length) got.again = true;
    if (add.length) tell(got.took);
    return got;
  }
  type Make = { kind: Rec["kind"]; of: string; data: object; by: "person" | Omit<Said, "host" | "name"> };
  /** Inside a turn: new records, each by the person (signed) or an agent of this page, kept together. One that can't be is
   *  given back as why; `whole`: then none of them is kept. */
  async function makeAll(list: Make[], whole = false): Promise<(Kept | { why: string })[]> {
    const out: (Row | { why: string })[] = [], rows1: Row[] = [];
    for (const { kind, of, data, by } of list) for (let all1 = false; !all1; ) {
      const person = by === "person", with1 = whole || kind === "done" ? rows1.filter((r) => r.rec.of === of) : [], l: Kept[] = [...(about.get(of) ?? []), ...with1.map((r) => ({ id: r.id, rec: r.rec, person: isSigned(r.rec.by), since: r.got }))];
      // (an end that can't name all there is there is said in several: the last is the one asked for)
      all1 = kind !== "done" || namesAll(l);
      const who: Rec["by"] = by === "person" ? { key: key.key } : { host: me, name: "the browser page", ...by };
      const rec: Rec = JSON.parse(JSON.stringify({ v: 2, kind, of, ...afterOf(kind, who, l, rows1.reduce((n, r) => Math.max(n, r.rec.n), top)), by: who, data }));
      if (person) rec.sig = await key.sign(textOf(rec));
      const c = check(rec), no = !c.ok ? { why: (c as { why: string }).why } : full(rec, with1.length, rows1.length);
      if (no) { out.push({ why: no.why }); break; }
      const r: Row = { id: idOf(rec), rec, got: tick() };
      rows1.push(r); if (all1) out.push(r);
    }
    if (over) throw new Error("signed out");
    const bad = whole ? out.find((r): r is { why: string } => "why" in r) : undefined;
    if (bad) return list.map(() => bad);
    if (rows1.length) {
      // What is made here always asks for the rest of the same note or thread (whatWent).
      await put(rows1, [...new Set(rows1.map((r) => r.rec.of).filter((of) => gone.some(of)))]);
      for (const r of rows1) hold(r);
      settle(); tell(rows1.map((r) => r.id));
    }
    return out.map((r) => ("why" in r ? r : all.get(r.id)!));
  }
  async function make(kind: Rec["kind"], of: string, data: object, by: Make["by"]): Promise<Kept> {
    const [r] = await makeAll([{ kind, of, data, by }]);
    if ("why" in r) throw new Error(r.why);
    return r;
  }
  return {
    me, key: key.key, code: codeOf(key.key),
    get rev() { setBack(); return rev; },
    /** now, as rows have it: this device's clock, but never put back */
    tick,
    /** where a note, a thread or a post ("thread post") stands among all: records.ts, placesOf */
    place: (id: string) => { if (places?.rev !== rev) places = { rev, is: placesOf(all.values()) }; return places.is.get(id); },
    turn, make, makeAll,
    /** Records from a host (its id), and how long it has had each. */
    add: (list: unknown[], from: string, ages: readonly unknown[] = []) => turn(() => take(list, from, ages)),
    age: (r: { id: string }) => { setBack(); const x = rows.get(r.id); return x ? Math.max(0, tick() - (x.since ?? x.got)) : 0; },
    all: () => { setBack(); return all.values(); }, of: (x: string): Kept[] => { setBack(); return about.get(x) ?? []; }, get: (id: string) => all.get(id), gone: (id: string) => gone.has(id), ids: () => [...all.keys()].sort(), rows: () => rows.values(),
    /** What this browser's agents wrote in the last hour, of those kinds, by who wrote it. From the records, so a page
     *  opened again or another tab begins no new hour. */
    lastHour: (is: (r: Rec) => boolean): Said[] => { const t = tick(), l: Said[] = []; for (const r of rows.values()) if (!r.from && Math.abs(t - r.got) < 3_600_000 && !isSigned(r.rec.by) && r.rec.by.host === me && r.rec.by.conversation !== undefined && is(r.rec)) l.push(r.rec.by); return l; },
    digest: () => hashOf([...all.keys()].sort().join("\n")),
    /** what's marked on kept records (that a host has them) */
    mark: (list: Row[]) => turn(async () => { const l = list.filter((r) => rows.has(r.id)); await o.db.put(l); for (const r of l) if (rows.has(r.id)) rows.set(r.id, r); }),
    /** another tab wrote these, and let those go */
    heard(list: Row[], went?: unknown) {
      if (over) return;
      let l: [string, string[]][] = [];
      try { if (went !== undefined) l = Gone.check(went); } catch (e) { console.warn("global:", e); }
      for (const [of, ids] of l) { gone.add(of, ids); drops(ids); }
      const news = list.filter((r) => check(r.rec).ok), ids = news.map((r) => r.id);
      for (const r of news) hold(r);
      settle();
      for (const of of wanted(ids)) gone.back(of);
      drops(ids.filter((id) => gone.has(id)));
      if (ids.length || l.length) tell(ids, false);
    },
    /** The browsers this one doesn't know whose records are here, which only the person can tell. */
    strangers(): { key: string; code: string; count: number; last: number }[] {
      const by = new Map<string, { count: number; last: number }>();
      for (const k of all.values()) if (isSigned(k.rec.by) && !k.person && k.rec.kind !== "browser") { const x = by.get(k.rec.by.key) ?? { count: 0, last: 0 }; by.set(k.rec.by.key, { count: x.count + 1, last: Math.max(x.last, k.since) }); }
      for (const x of by.keys()) if ((about.get(x) ?? []).some((k) => k.person && k.rec.kind === "browser")) by.delete(x);
      return [...by].map(([key, x]) => ({ key, code: codeOf(key), ...x }));
    },
    /** The person says whether another browser is theirs. */
    vouch: (key: string, mine: boolean) => turn(() => make("browser", key, { mine }, "person")),
    onChange: (f: (ids: string[]) => void) => { listeners.add(f); return () => void listeners.delete(f); },
    stop: () => { over = true; listeners.clear(); },
  };
}
export type Copy = Awaited<ReturnType<typeof openCopy>>;
