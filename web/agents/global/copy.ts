// The page's copy of the global records (host/src/global/records.ts has the rules, host/docs/global.md the design): what
// the person's agents share across their hosts and with the agents in this page. Kept in this browser (db.ts); given to
// and taken from each host the page is connected to (carry.ts).
//   - Whose word: this browser's own signatures, and those of a browser the person vouched for here (`vouch`), or that is one of
//     their account's (`theirs`), are the person's. No host's word makes a record theirs.
//   - Changes go one after another (`turn`), so a version comes after what is here as it's made.
import { sha256Hex } from "../../sha256";
import { hasCredential } from "../../../host/src/secrets";
import { AFTER_MAX, afterOf, type Again as SaidAgain, bytesOf, check, COPY_BYTES, COPY_MAX, Gone, goesNow, inThread, isSigned, type Kept, latestOf, namesAll, oldVersions, outWithAll, placesOf, type Rec, type Said, sinceOf, textOf, stays, THREAD_MAX, tips, topOf, trustedKeys, versioned, VERSIONS_MAX, wordIsWhole, type Went as WentThread, wordsIn } from "../../../host/src/global/records";
import { everTheirs, wordRoom } from "../../../host/src/global/hostword";
import { GONE, type Item, once } from "../../../host/src/global/marks";
import { type Gate, OPEN } from "./gate";
import { LetGo, openShares, spent, whatWent } from "../../../host/src/global/shares";
import { signedBy, type SignKey } from "../../workspace/hostlink/sign-key";

/** A record as it's kept. got: when it came; since: when there was one (records.ts), if earlier; from: the host it came from, none: made in this browser. there: some host has it
 *  (one no host has goes at a sign-out: workspace/hostlink/sign-out.ts, onlyHere). whole: one host had all of its thread at
 *  once, this one too. lived: how long this copy had lived as it was stored (records.ts, Lived).
 *  was: another browser's word, which counted for the person's at some time while it was here (records.ts, stays). */
export type Row = { id: string; rec: Rec; got: number; since?: number; from?: string; there?: true; whole?: true; lived?: number; was?: true };
/** The threads that went, and what went to make room (shares.ts), which isn't taken again; each with how often that changed
 *  (-1: another tab changed something else that this one hasn't read yet, so it reads all there is when it next looks). */
export type Went = { list: WentThread[]; rev: number };
export type Room = { list: [string, string[]][]; rev: number };
/** All that a tab has of what is stored; without the lists, only some of the records: no list changed. back: by how much the
 *  clock was put back, in all. */
export type Stored = { rows: Row[]; back?: number; gone?: Went; letGo?: Room };
/** Where it's kept (stored.ts). */
export type Db = {
  /** all of it, and this browser's id (made once) */
  load(): Promise<Stored & { id: string }>;
  /** What a tab that is told of these takes: those, or all there is where a list isn't as it knows it. */
  since(ids: string[], known: { gone: number; letGo: number }): Promise<Stored>;
  setBack(ms: number): Promise<unknown>;
  /** known: how the tab knows the two lists, what went that comes back with these (threads; and what went to make room),
   *  whether some of a thing went as it knows, and all it has of one. The lists that aren't as the tab knew them, and
   *  those of the rows that another tab stored before, as they are. */
  put(rows: Row[], now: number, known: { gone: number; letGo: number; back: string[]; wanted: string[]; some: (of: string) => boolean; of: (of: string) => Row[] }): Promise<{ gone?: Went; letGo?: Room; had?: Row[] }>;
  /** on those that are still kept */
  mark(marks: (Pick<Row, "id"> & Pick<Partial<Row>, "there" | "whole" | "was">)[]): Promise<void>;
  /** How long this copy has lived is counted on, and what `goes` names, of all that's kept (`gone`: the threads that went
   *  before), goes. What there is after. */
  clear(now: number, goes: (rows: Row[], lived: number, gone: Gone) => WentThread[]): Promise<Stored & { went: number }>;
  /** these go: a later version says what they did (records.ts, oldVersions) */
  replaced(ids: string[]): Promise<void>;
  /** these go to make room. How the tab knows that list now */
  drop(l: [string, string[]][], known: number): Promise<number>;
  /** what each chat was told of the board (board.ts), the last 300; with a chat, that one's from now on (none: forgotten) */
  told?(chat?: string, t?: unknown): Promise<Record<string, unknown>>;
};
export type Gave = { took: string[]; had: number; refused: { at: number; id?: string; why: string; /** later, it may be taken */ later?: true }[]; /** what went from here is wanted again: something new is said of the same */ again?: true };
/** threads that are over are looked for so often */
const CLEAR_MS = 6 * 3_600_000;

/** (less than this isn't looked at: setBack) */
const BACK_MS = 60_000;

const enc = new TextEncoder();
export const hashOf = (s: string | Uint8Array) => sha256Hex(typeof s === "string" ? enc.encode(s) : s);
export const idOf = (r: Rec) => hashOf(textOf(r)).slice(0, 40);
/** A browser's code, shown in both of the person's browsers so that they can compare them: 100 bits of its key's hash, as
 *  20 letters and digits (none of I, L, O and U) in groups of 5. */
const DIGITS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const codeOf = (key: string) => [...BigInt(`0x${hashOf(key).slice(0, 25)}`).toString(32).padStart(20, "0")].map((c) => DIGITS[parseInt(c, 32)]).join("").replace(/(.{5})(?=.)/g, "$1 ");

export type CopyOptions = { db: Db; signer: () => Promise<SignKey>; now?: () => number; /** the keys of the person's other browsers, by the account (page/global.ts) */ theirs?: () => string[]; /** another tab is told: something is stored that wasn't, these records came or went (`heard`) */ tell?: (ids: string[]) => void; /** a change begins, now; what it gives is called once it's kept or refused */ begin?: () => Promise<() => void>; verify?: typeof signedBy; /** asked by whatever reads or changes this copy (gate.ts); `db` asks it too */ gate?: Gate; /** (tests) how many records one share is, and the whole copy */ share?: number; most?: number };
export async function openCopy(o: CopyOptions) {
  const gate = o.gate ?? OPEN, now = o.now ?? Date.now, verify = o.verify ?? signedBy, most = o.most ?? COPY_MAX;
  const all = new Map<string, Kept>(), rows = new Map<string, Row>(), about = new Map<string, Kept[]>(), size = new Map<string, number>(), listeners = new Set<(ids: string[]) => void>();
  let newest = 0, top = 0, places: { rev: number; is: ReturnType<typeof placesOf> } | undefined;
  let bytes = 0, rev = 0, keys = new Set<string>(), /** whose word is whose changed: all versions are looked at again (`tidy`) */ turned = false, over = false, queue: Promise<unknown> = Promise.resolve();
  const key = await o.signer(), { id: me, ...stored } = await o.db.load(), shares = openShares(o.share), looked = new Map<string, number>();
  // (Till this page has heard that a browser is out, it goes on taking what that one writes. Which browser added a thing is
  // that browser's own word, as all it signs while it's the person's.)
  /** Rows that began to count (`was`): kept with them before any word that the browser which signed them isn't theirs. */
  const counted: string[] = [];
  const keepCounted = async () => { const l = counted.splice(0).filter((id) => rows.has(id)); if (l.length) try { await o.db.mark(l.map((id) => ({ id, was: true as const }))); } catch (e) { counted.push(...l); throw e; } };
  /** something may count here that is signed by a browser that was taken out (`takeOver`) */
  let owed = false;
  /** the browsers that were taken out with all they added */
  let allOut = new Set<string>();
  /** Which browser added it: of a week of history, the one it was opened in. */
  const addedBy = (k: Kept) => { const d = k.rec.data as { added?: string; device?: { key?: string } }; return k.rec.kind === "seen" ? d.device?.key : d.added ?? (k.rec.by as { key: string }).key; };
  /** Whether there's something in it still. */
  const hasAny = (k: Kept) => { const d = k.rec.data as { gone?: boolean; ids?: string[]; was?: string[]; items?: Item[] }; return k.rec.kind === "seen" ? d.items!.some((x) => x.kind !== GONE) : k.rec.kind === "order" ? d.ids!.length + (d.was?.length ?? 0) > 0 : !d.gone; };
  const mustGo = (k: Kept) => allOut.size > 0 && versioned(k.rec.kind) && allOut.has(addedBy(k) ?? "") && hasAny(k);
  let gone = new Gone(), goneRev = 0;
  /** what went to make room (shares.ts) */
  let letGo = new LetGo(), letGoRev = 0;
  /** This device's clock was put back by so much, in all: rows have times as if it hadn't been (`tick`), so nothing gets
   *  younger or lies ahead by that. */
  let back = 0;
  const tick = () => now() + back;
  function setBack() {
    const t = tick(), by = newest - t;
    if (by <= BACK_MS) { newest = Math.max(newest, t); return; }
    back += by; rev++;
    for (const r of rows.values()) hold(r);
    void o.db.setBack(back).catch(() => {});
  }

  const kept = (r: Row): Kept => ({ id: r.id, rec: r.rec, person: false, since: Math.min((r.since ?? r.got) - back, now()), ...(r.from ? { from: r.from } : {}) });
  function hold(r: Row) {
    if (!all.has(r.id)) { const n = bytesOf(JSON.stringify(r.rec)); size.set(r.id, n); bytes += n; }
    const k = kept(r);
    k.person = isSigned(r.rec.by) && keys.has(r.rec.by.key);
    if (isSigned(r.rec.by) && r.rec.by.key !== key.key && stays(r.rec.kind)) {
      if (k.person && !r.was) { r = { ...r, was: true }; counted.push(r.id); }
      else if (!k.person && r.was) { k.person = k.left = true; owed = true; }
    }
    if (k.person && mustGo(k)) owed = true;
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
  /** What is stored is what this tab has: as it opens, and whenever another tab wrote. All of it is taken here, the records
   *  and whatever else says what becomes of them, so that no tab goes by an older part of it. told: where only those records
   *  were read. The ids of what is new here, and of what went; none: nothing changed. */
  function have(s: Stored, told?: string[]): { news: string[]; left: string[] } | null {
    let same = !s.gone && !s.letGo;
    const older = Number.isSafeInteger(s.back) && s.back! > back;
    if (s.gone) { gone = new Gone(s.gone.list); goneRev = s.gone.rev; }
    if (s.letGo) { letGo = new LetGo(s.letGo.list); letGoRev = s.letGo.rev; }
    const l = s.rows.filter((r) => !letGo.has(r.id)), there = new Set(l.map((r) => r.id)), left = (!same || !told ? [...rows.keys()] : told).filter((id) => rows.has(id) && !there.has(id)), news = l.filter((r) => !rows.has(r.id) && check(r.rec).ok);
    drops(left);
    // (one whose time differs came to another tab too)
    for (const r of l) { const x = rows.get(r.id); if (x && (x.got !== r.got || x.since !== r.since)) { hold(r); same = false; } else if (x) rows.set(r.id, r); }
    if (older) { back = s.back!; for (const r of rows.values()) hold(r); }
    for (const r of news) hold(r);
    settle();
    return !same || older || left.length || news.length ? { news: news.map((r) => r.id), left } : null;
  }
  /** What went that is wanted again, as something new is said of the same: threads, and what went to make room. */
  type Again = { gone: WentThread[]; letGo: [string, string[]][] };
  /** Inside a turn: one that isn't stored yet, here already so that the limits count it. */
  function holdNew(r: Row, again: Again) {
    const g = gone.back(r.rec.of);
    if (g) again.gone.push(g);
    hold(r);
    for (const of of whatWent([all.get(r.id)!], about, letGo)) again.letGo.push([of, letGo.back(of)!]);
  }
  /** …stored now, all of those; or none of them is here, and what went is as it was. */
  async function store(l: Row[], again: Again) {
    try {
      const w = await o.db.put(l.map((r) => rows.get(r.id) ?? r), now(), { gone: goneRev, letGo: letGoRev, back: again.gone.map(([of]) => of), wanted: again.letGo.flatMap(([of]) => (letGo.some(of) ? [] : [of])), some: (of) => letGo.some(of), of: (of) => (about.get(of) ?? []).map((k) => rows.get(k.id)!) });
      for (const r of w.had ?? []) hold(r);
      if (w.gone) { gone = new Gone(w.gone.list); goneRev = w.gone.rev; }
      if (w.letGo) { letGo = new LetGo(w.letGo.list); letGoRev = w.letGo.rev; for (const [, ids] of w.letGo.list) drops(ids); }
    } catch (e) { notKept(l, again); throw e; }
    settle();
  }
  function notKept(l: Row[], again: Again) {
    drops(l.map((r) => r.id));
    for (const g of again.gone) gone.add(...g);
    for (const x of again.letGo) letGo.add(...x);
    // (what began to count by those doesn't any more)
    const began = counted.splice(0).filter((id) => rows.has(id));
    for (const id of began) rows.set(id, { ...rows.get(id)!, was: undefined });
    settle();
    for (const id of began) hold(rows.get(id)!);
    tell([], false);
  }
  /** New words on browsers are held (l: all that's held and not stored yet). What counted till now is kept as that before
   *  they say otherwise; where it can't be, they aren't held either: else this page would go by a word that is gone as it's
   *  opened again. What begins to count by them is kept as that before the next, or as the page is opened. */
  async function heardOf(l: Row[], again: Again) {
    try { await keepCounted(); } catch (e) { notKept(l, again); throw e; }
    settle();
  }
  /** Of what these are of, the versions that say nothing any more go from this browser, for all its tabs (one that couldn't
   *  goes with the next); of everything, once another browser is known for the person's. Their ids. */
  async function tidy(l: Iterable<{ rec: Rec }>): Promise<string[]> {
    if (turned) l = [...all.values()];
    turned = false;
    const ids = [...new Set([...l].flatMap((k) => (versioned(k.rec.kind) ? [k.rec.of] : [])))].flatMap((of) => oldVersions(about.get(of) ?? []).map((k) => k.id));
    if (!ids.length) return [];
    try { await o.db.replaced(ids); } catch (e) { turned = true; console.warn("global:", e); return []; }
    drops(ids);
    return ids;
  }
  /** Threads in which nobody has said anything for weeks go from this browser (records.ts, threadOver), once one host has all
   *  of one: the hosts' own boards keep them. Told by what is stored, for all its tabs; this one then has what is there. */
  const clear = () => turn(async () => {
    const s = await o.db.clear(now(), (stored, lived, gone1) => {
      const l = stored.map(kept), keys1 = trustedKeys([key.key], l), row = new Map(stored.map((r) => [r.id, r])), by = new Map<string, Kept[]>();
      for (const k of l) { k.person = isSigned(k.rec.by) && keys1.has(k.rec.by.key); const x = by.get(k.rec.of); if (x) x.push(k); else by.set(k.rec.of, [k]); }
      return goesNow(by, gone1, (k) => lived - (row.get(k.id)!.lived ?? lived), (_, x) => x.every((k) => row.get(k.id)!.whole));
    });
    if (over) return 0;
    const was = [goneRev, letGoRev], { news, left } = have(s)!;
    if (left.length || news.length || goneRev !== was[0] || letGoRev !== was[1]) tell(news, false);
    // (also where none of its records went, as all of them say that it ended)
    if (s.went) o.tell?.(left);
    return s.went;
  });
  /** A page from before threads were cleared out, open in another tab, wrote in one that went: a thread again, for all. */
  async function wroteOld() {
    const l = [...rows.values()].filter((r) => inThread(r.rec) && gone.over(r.rec.of) && !gone.stayed(r.rec.of, r.id)), again: Again = { gone: [], letGo: [] };
    if (!l.length) return;
    for (const r of l) { const g = gone.back(r.rec.of); if (g) again.gone.push(g); }
    await store(l, again);
    tell(l.map((r) => r.id));
  }
  /** Another tab wrote: ids, what it told of. afresh: it can't say what else. */
  const heard = (ids: string[], afresh = false) => turn(async () => {
    if (afresh) goneRev = -1;
    // (what couldn't be read now is among all that's read the next time)
    const s = await o.db.since(ids, { gone: goneRev, letGo: letGoRev }).catch((e) => { goneRev = -1; throw e; }), x = over ? null : have(s, ids);
    if (x) { await keepCounted(); tell(x.news, false); }
    if (x?.news.length) await wroteOld();
    // (two tabs may have written of the same without having heard of each other: what one of them replaced goes here)
    if (x) { const went = await tidy(x.news.flatMap((id) => all.get(id) ?? [])); if (went.length) { tell([], false); o.tell?.(went); } }
  });
  /** What there is on whose word is the person's: the account's other browsers as this one's own yes to each, made before any no. */
  const words = (): Kept[] => [...all.values(), ...(o.theirs?.() ?? []).map((of): Kept => ({ id: `account ${of}`, rec: { kind: "browser", of, by: { key: key.key }, after: [], data: { mine: true } } as unknown as Rec, person: true, since: 0 }))];
  /** Whose word is the person's, looked at again when a browser was vouched for, or no longer. */
  function settle() {
    const next = trustedKeys([key.key], words()), out = outWithAll(next, all.values());
    if (out.size !== allOut.size || [...out].some((x) => !allOut.has(x))) { allOut = out; owed = true; }
    if (next.size === keys.size && [...next].every((x) => keys.has(x))) return false;
    keys = next; turned = true;
    for (const r of rows.values()) hold(r);
    return true;
  }
  const tell = (ids: string[], elsewhere = true) => { rev++; if (elsewhere && ids.length) o.tell?.(ids); for (const f of [...listeners]) { try { f(ids); } catch (e) { console.warn("global:", e); } } };
  have(stored);
  setBack();
  await wroteOld().catch(() => {});
  await keepCounted().catch(() => {});
  await tidy([...all.values()]);

  const room1 = (r: Rec) => wordRoom(r, isSigned(r.by) && keys.has(r.by.key), r.kind === "host" || r.kind === "outside" ? everTheirs([key.key], words()) : keys, all.values());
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
    const l = shares.oldest(spent(all.values(), from, now(), (of) => gone.over(of)), share).map((x): [string, string[]] => [x.of, x.l.map((k) => k.id)]);
    if (!l.length) return false;
    letGoRev = await o.db.drop(l, letGoRev);
    for (const x of l) letGo.add(...x);
    const ids = l.flatMap((x) => x[1]);
    drops(ids);
    tell([], false); o.tell?.(ids);
    return true;
  }
  /** One thing after another; nothing more once this copy is over (signed out). */
  function turn<T>(run: () => Promise<T>): Promise<T> {
    const began = o.begin?.();
    const p = queue.then(async () => { const end = await began; try { if (over) throw new Error("signed out"); gate.ask(); setBack(); return await run(); } finally { end?.(); } });
    queue = p.catch(() => {});
    return p;
  }
  async function take(list: unknown[], from: string, ages: readonly unknown[]): Promise<Gave> {
    const got: Gave = { took: [], had: 0, refused: [] }, add: Row[] = [], again: Again = { gone: [], letGo: [] }, went: [number, unknown][] = [];
    const one = async (at: number, x: unknown, last = false): Promise<void> => {
      const c = check(x);
      if (!c.ok) { got.refused.push({ at, why: (c as { why: string }).why }); return; }
      const id = idOf(c.rec);
      if (rows.has(id)) { got.had++; return; }
      // (of a thread that went: had, unless something else in it comes along)
      if (gone.has(id)) { if (last) got.had++; else went.push([at, x]); return; }
      if (letGo.has(id)) { got.refused.push({ at, id, why: "it went from here, to make room" }); return; }
      if (isSigned(c.rec.by) && !(await verify(c.rec.by.key, c.rec.sig!, textOf(c.rec)))) { got.refused.push({ at, id, why: "its signature is wrong" }); return; }
      // (one that a later version here has replaced)
      const k1: Kept = { id, rec: c.rec, person: isSigned(c.rec.by) && keys.has(c.rec.by.key), since: 0 };
      if (oldVersions([...(about.get(c.rec.of) ?? []), k1]).includes(k1)) { got.had++; return; }
      const no = hasCredential(wordsIn(c.rec)) ? { why: "it contains what looks like a credential" } : full(c.rec);
      if (no) { got.refused.push({ at, id, ...no }); return; }
      const free = (isSigned(c.rec.by) && keys.has(c.rec.by.key)) || !!room1(c.rec), over1 = () => (free ? null : shares.no(c.rec, from, bytesOf(JSON.stringify(c.rec)), tick()));
      let no1 = over1();
      if (no1?.full && await room(from, no1.full)) no1 = over1();
      if (no1) { got.refused.push({ at, id, why: no1.why, later: true }); return; }
      const got1 = tick(), since = sinceOf(got1, ages[at]), r: Row = { id, rec: c.rec, got: got1, ...(since < got1 ? { since } : {}), from, there: true };
      // (held at once, so the limits count it; kept together, below)
      // (each as it comes: what goes for a later one of these stays gone)
      holdNew(r, again); add.push(r); got.took.push(id);
    };
    // (first what they say of other browsers: whose word the rest is hangs on that)
    const l = [...list.entries()], vouches = ([, x]: [number, unknown]) => (x as { kind?: unknown } | null)?.kind === "browser", first = l.filter(vouches);
    for (const [at, x] of first) await one(at, x);
    if (first.length) await heardOf(add, again);
    for (const [at, x] of l) if (!vouches([at, x])) await one(at, x);
    for (const [at, x] of went) await one(at, x, true);
    if (over) throw new Error("signed out");
    if (again.gone.length || again.letGo.length) got.again = true;
    // (what couldn't be kept isn't here: it's asked for again)
    if (add.length) await store(add.filter((r) => rows.has(r.id)), again);
    if (add.length) tell([...got.took, ...(await tidy(add))]);
    await takeOver();
    return got;
  }
  type Make = { kind: Rec["kind"]; of: string; data: object; by: "person" | Omit<Said, "host" | "name">; /** where it stands, if not after all there are (`takeOver`) */ place?: Pick<Rec, "n" | "after"> };
  /** Inside a turn: new records, each by the person (signed) or an agent of this page, kept together. One that can't be is
   *  given back as why; `whole`: then none of them is kept. `checked`: whether they could be, and none is kept. */
  async function makeAll(list: Make[], whole = false, checked = false): Promise<(Kept | { why: string })[]> {
    const out: (Row | { why: string })[] = [], rows1: Row[] = [];
    for (const { kind, of, data, by, place } of list) for (let all1 = false; !all1; ) {
      const person = by === "person", word = kind === "host" || kind === "outside", several = kind === "done" || word, ever = word ? everTheirs([key.key], all.values()) : undefined, with1 = whole || several ? rows1.filter((r) => r.rec.of === of) : [], l: Kept[] = [...(about.get(of) ?? []), ...with1.map((r) => ({ id: r.id, rec: r.rec, person: isSigned(r.rec.by), since: r.got }))];
      // (an end that can't name all there is there is said in several: the last is the one asked for)
      // (…and so is a yes to a host that more have said no to)
      all1 = kind === "done" ? namesAll(l) : !ever || wordIsWhole(kind, data, l, ever);
      const who: Rec["by"] = by === "person" ? { key: key.key } : { host: me, name: "the browser page", ...by };
      const rec: Rec = JSON.parse(JSON.stringify({ v: 2, kind, of, ...afterOf(kind, who, l, rows1.reduce((n, r) => Math.max(n, r.rec.n), top), ever), ...place, by: who, data }));
      if (person) rec.sig = await key.sign(textOf(rec));
      const c = check(rec), no = !c.ok ? { why: (c as { why: string }).why } : full(rec, with1.length, rows1.length);
      if (no) { out.push({ why: no.why }); break; }
      const r: Row = { id: idOf(rec), rec, got: tick() };
      rows1.push(r); if (all1) out.push(r);
    }
    if (over) throw new Error("signed out");
    const bad = whole ? out.find((r): r is { why: string } => "why" in r) : undefined;
    if (bad) return list.map(() => bad);
    if (checked) return [];
    if (rows1.length) { const again: Again = { gone: [], letGo: [] }; for (const r of rows1) holdNew(r, again); if (rows1.some((r) => r.rec.kind === "browser")) await heardOf(rows1, again); await store(rows1, again); }
    const made = out.map((r) => ("why" in r ? r : all.get(r.id)!));
    if (rows1.length) tell([...rows1.map((r) => r.id), ...(await tidy(rows1))]);
    return made;
  }
  async function make(kind: Rec["kind"], of: string, data: object, by: Make["by"]): Promise<Kept> {
    const [r] = await makeAll([{ kind, of, data, by }]);
    if ("why" in r) throw new Error(r.why);
    return r;
  }
  /** Whether that browser is the person's now. */
  const theirs = (k: string) => k === key.key || keys.has(k);
  /** Inside a turn: what counts here and is signed by a browser that was taken out is said again by this one, as it is, so
   *  that it counts where that browser wasn't known. (What stands in several versions still is made one, and said, by who
   *  writes of it next.) */
  const madeBy = (k: Kept): object => { const d = k.rec.data as { gone?: boolean; added?: string; last?: string }, by = (k.rec.by as { key: string }).key; return d.gone || k.rec.kind === "project" ? d : { ...d, added: d.added ?? by, last: d.last ?? by }; };
  /** …in the place of the one it says again (records.ts, Again): this browser may not have heard yet of one that came after that */
  const instead = (k: Kept, data: object): Make => { const d = k.rec.data as SaidAgain; return { kind: k.rec.kind, of: k.rec.of, data: { ...data, again: d.again ?? k.id, times: (d.times ?? 0) + 1 }, by: "person", place: { n: k.rec.n, after: [k.id, ...k.rec.after].slice(0, AFTER_MAX) } }; };
  /** …as many in each as one record may have */
  const inParts = (l: Item[]): Item[][] => { const out: Item[][] = [[]]; for (const x of l) { if (bytesOf(JSON.stringify([...out.at(-1)!, x])) > 44 * 1024) out.push([]); out.at(-1)!.push(x); } return out; };
  const freePart = (of: string, l: Make[]) => { const week = of.slice(0, of.lastIndexOf("-") + 1); for (let n = 1; ; n++) if (!about.has(week + n) && !l.some((x) => x.of === week + n)) return week + n; };
  async function takeOver(): Promise<void> {
    if (!owed || over) return;
    owed = false;
    const l: Make[] = [];
    for (const [of, all1] of about) {
      if (!all1.some((k) => k.left || (k.person && mustGo(k)))) continue;
      const kind = all1[0].rec.kind, own = all1.filter((k) => k.person), t = tips(own), one = latestOf(own)!;
      if (kind === "project") l.push(...t.filter((k) => k.left).map((k) => instead(k, madeBy(k))));
      else if (kind !== "seen") { if (mustGo(one)) l.push(instead(one, kind === "mark" ? { kind: (one.rec.data as { kind: string }).kind, to: "-", gone: true } : { ids: [] })); else if (one.left) l.push(instead(one, madeBy(one))); }
      else if (t.some(mustGo)) {
        // (what was removed in it stays so)
        const d = t[0].rec.data as { device: object; items: Item[] };
        for (const [i, items] of inParts(once(t.flatMap((k) => (k.rec.data.items as Item[]).filter((x) => x.kind === GONE)))).entries()) l.push({ kind, of: i ? freePart(of, l) : of, data: { device: d.device, items }, by: "person" });
      } else if (t.every((k) => k.left && JSON.stringify(k.rec.data) === JSON.stringify(t[0].rec.data))) l.push({ kind, of, data: t[0].rec.data, by: "person" });
    }
    const no = (await makeAll(l).catch((e): { why: string }[] => [{ why: String(e) }])).find((r): r is { why: string } => "why" in r);
    if (no) { owed = true; console.warn("global:", (no as { why: string }).why); }
  }
  /** Every reader of what is in memory asks first. */
  const read = <A extends unknown[], T>(f: (...a: A) => T) => (...a: A): T => { gate.askNow(); return f(...a); };
  const first = setTimeout(() => { void turn(takeOver).catch(() => {}); void clear().catch(() => {}); }, 30_000), every = setInterval(() => void clear().catch(() => {}), CLEAR_MS);
  /** Inside a turn: what counts of one is said again with something of it worked out by the page itself, in its place: so
   *  what the person did with it anywhere, before or after, counts over that. */
  const workedOut = async (of: string, change: object): Promise<void> => {
    const one = latestOf((about.get(of) ?? []).filter((k) => k.person));
    if (!one) return;
    const [r] = await makeAll([instead(one, { ...madeBy(one), ...change })]);
    if ("why" in r) throw new Error(r.why);
  };
  return {
    clear, /** whether it went from here, with its thread */ went: read((id: string) => gone.has(id)), /** whether that thread went: what stays of it says only that it ended */ over: read((thread: string) => gone.over(thread)),
    me, key: key.key, code: codeOf(key.key),
    /** (what is made of the copy, and kept, is made anew by this: so it asks for all of that) */
    get rev() { gate.askNow(); setBack(); return rev; },
    /** whether there is anything: said also while it's shut, for who tidies up */
    some: () => all.size > 0,
    /** now, as rows have it: this device's clock, but never put back */
    tick,
    /** where a note, a thread or a post ("thread post") stands among all: records.ts, placesOf */
    place: read((id: string) => { if (places?.rev !== rev) places = { rev, is: placesOf(all.values()) }; return places.is.get(id); }),
    turn, make, makeAll, workedOut,
    /** Records from a host (its id), and how long it has had each. */
    add: (list: unknown[], from: string, ages: readonly unknown[] = []) => turn(() => take(list, from, ages)),
    age: read((r: { id: string }) => { setBack(); const x = rows.get(r.id); return x ? Math.max(0, tick() - (x.since ?? x.got)) : 0; }),
    all: read(() => { setBack(); return all.values(); }), of: read((x: string): Kept[] => { setBack(); return about.get(x) ?? []; }), get: read((id: string) => all.get(id)), /** it went from here, to make room or with its thread */ gone: read((id: string) => letGo.has(id) || gone.has(id)), ids: read(() => [...all.keys()].sort()), rows: read(() => rows.values()),
    /** What this browser's agents wrote in the last hour, of those kinds, by who wrote it. From the records, so a page
     *  opened again or another tab begins no new hour. */
    lastHour: read((is: (r: Rec) => boolean): Said[] => { const t = tick(), l: Said[] = []; for (const r of rows.values()) if (!r.from && Math.abs(t - r.got) < 3_600_000 && !isSigned(r.rec.by) && r.rec.by.host === me && r.rec.by.conversation !== undefined && is(r.rec)) l.push(r.rec.by); return l; }),
    digest: read(() => hashOf([...all.keys()].sort().join("\n"))),
    /** what's marked on kept records (that a host has them) */
    mark: (ids: string[], what: "there" | "whole") => turn(async () => { const l = ids.filter((id) => rows.has(id)); await o.db.mark(l.map((id) => ({ id, [what]: true }))); for (const id of l) rows.set(id, { ...rows.get(id)!, [what]: true }); }),
    heard,
    /** Those go from this browser, for all its tabs. */
    leaveOut: (is: (r: Row) => boolean) => turn(async () => { const ids = [...rows.values()].filter(is).map((r) => r.id); if (!ids.length) return; await o.db.replaced(ids); drops(ids); tell([], false); o.tell?.(ids); }),
    theirs,
    /** The browsers this one doesn't know whose records are here, which only the person can tell. */
    strangers: read((): { key: string; code: string; count: number; last: number }[] => {
      const by = new Map<string, { count: number; last: number }>();
      for (const k of all.values()) if (isSigned(k.rec.by) && !k.person && k.rec.kind !== "browser") { const x = by.get(k.rec.by.key) ?? { count: 0, last: 0 }; by.set(k.rec.by.key, { count: x.count + 1, last: Math.max(x.last, k.since) }); }
      for (const x of by.keys()) if ((about.get(x) ?? []).some((k) => k.person && k.rec.kind === "browser")) by.delete(x);
      return [...by].map(([key, x]) => ({ key, code: codeOf(key), ...x }));
    }),
    /** The account's browsers changed. */
    known: () => { if (!over && settle()) tell([], false); },
    /** The person says whether another browser is theirs. `all`: it isn't, and what it added goes too. (Said beside the no: a
     *  host that doesn't know of that has the no all the same.) */
    vouch: (key: string, mine: boolean, all = false) => turn(async () => { let k = await make("browser", key, { mine }, "person"); if (!mine && all) k = await make("browser", key, { mine, all }, "person"); await takeOver(); return k; }),
    onChange: (f: (ids: string[]) => void) => { listeners.add(f); return () => void listeners.delete(f); },
    stop: () => { over = true; clearTimeout(first); clearInterval(every); listeners.clear(); },
  };
}
export type Copy = Awaited<ReturnType<typeof openCopy>>;
