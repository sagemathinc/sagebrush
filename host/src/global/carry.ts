// Global records on their way (docs/global.md), the same code in the page and in a host, with each host it's connected to
// (verbs/global.ts), as it connects and as something new comes. A page takes what it lacks and gives what the host does, so
// it carries them between the person's hosts; a host only takes (peers/peers.ts). One exchange at a time with each. A host
// that lies, or floods, is held to the copy's limits; one too old for it is left alone until it connects again.
import { theirLine } from "../memory/read.ts";
import { isWord } from "./hostword.ts";
import { bytesOf, CALL_BYTES, CALL_MAX, COPY_MAX, inThread, isSigned, type Rec, REC_ID, WORDS_MAX } from "./records.ts";

export type Reply = { result?: any; error?: { code: number; message: string }; closed?: unknown; timeout?: unknown };
/** One record of a copy; from: the host it came from; there: some host has it; whole: one had all of its thread at once. */
type Row = { id: string; rec: Rec; from?: string; there?: true; whole?: true };
type Gave = { took: string[]; refused: { id?: string; /** it may be taken in a while */ later?: true }[]; /** what went from here is wanted again */ again?: true };
/** A copy of the records. What it has to be given (rows, the age of each, and mark: some host has these now, or all of their threads): the page's only. */
export type Carried = { key?: string; digest(): string; get(id: string): unknown; /** it had that one, and let it go */ gone?(id: string): boolean; /** ages: how long it has had each */ add(l: unknown[], from: string, ages: unknown[]): Gave | Promise<Gave>; rows?(): Iterable<Row>; age?(r: Row): number; mark?(ids: string[], what: "there" | "whole"): Promise<unknown>; onChange(f: (ids: string[]) => void): () => void };
export type Peer = { id: string; /** still: asked as it is sent, which may be a while later; not sent then */ call: (method: string, params: unknown, still?: () => boolean) => Promise<Reply> };
/** What a limit keeps out for a while is tried again so often; a try ends after so many calls in a row that brought nothing. */
const LATER_MS = 600_000, IDLE = 5;
const NAMED_MAX = COPY_MAX + 2 * WORDS_MAX;
/** What a host says of a record of a kind that its version doesn't know (records.ts check). */
const UNREAD = "not a record this version reads";
/** `told`: which hosts are behind has changed. */
export function openCarry(copy: Carried, laterMs = LATER_MS, log: (s: string) => void = (s) => console.info(s), told: () => void = () => {}) {
  type With = { peer: Peer; run: Promise<boolean>; again: boolean; old?: boolean; refused: Set<string>; /** what it was given and had, though it doesn't say so: a thread that went there */ had: Set<string>; /** what a limit here, or there, keeps out for a while: after all else, and the one that was tried longest ago first */ waits: Set<string>; held: Set<string>; /** what it said is new, where that's all there is to ask about */ news: Set<string> | null; /** when a fault of it was last logged: one a minute is */ logged: number; /** the next try */ later?: ReturnType<typeof setTimeout> };
  const peers = new Map<string, With>();
  /** The hosts whose version takes no records at all ("all"), or not of these kinds: till a later one has taken what is here. */
  const behind = new Map<string, "all" | Set<string>>();
  // A refusal counts at once, even if the very next call times out. Only this connection can speak for the host.
  function warn(w: With, kind?: string) {
    const id = w.peer.id, was = behind.get(id);
    if (peers.get(id) !== w || was === "all" || (kind && was?.has(kind))) return;
    behind.set(id, kind ? (was ?? new Set<string>()).add(kind) : "all");
    told();
  }
  // A later version may still have no room. Keep the warning for each kind until the host has all of it.
  function settled(w: With, has: (id: string) => boolean) {
    const id = w.peer.id, was = behind.get(id);
    if (peers.get(id) !== w || !was) return;
    const left = new Set<string>();
    if (copy.rows) for (const r of copy.rows()) if ((was === "all" || was.has(r.rec.kind)) && !has(r.id)) left.add(r.rec.kind);
    if (was !== "all" && left.size === was.size) return;
    if (left.size) behind.set(id, left); else behind.delete(id);
    told();
  }

  const asker = (w: With) => async (method: string, params: unknown) => { const a = await w.peer.call(method, params); if (a.error?.code === -32601) w.old = true; if (!a.result) throw new Error(theirLine(a.error?.message) || "no answer"); return a.result; };
  /** Those that wait last, in the order they've waited. */
  const inTurn = <T>(l: T[], idOf: (x: T) => string, waits: Set<string>): T[] => { const at = new Map(l.map((x) => [idOf(x), x])); return [...l.filter((x) => !waits.has(idOf(x))), ...[...waits].flatMap((id) => at.get(id) ?? [])]; };
  /** One was tried: it waits, or not any more. */
  const tried = (waits: Set<string>, id: string, still: boolean) => { waits.delete(id); if (still) waits.add(id); };
  /** Something of these is on both now: what a host let go of the same note or thread it may want again. news: these are new
   *  to one of the two, so what went there of a thread it wants again too. Whether there's any. */
  function anew(w: With, l: unknown[], news: unknown[] = l): boolean {
    const ofs = (l: unknown[]) => new Set(l.map((r) => (r as Rec | null)?.of)), of = ofs(l), of1 = ofs(news), n = w.refused.size + w.had.size;
    if (n && copy.rows) for (const r of copy.rows()) { if (of.has(r.rec.of)) w.refused.delete(r.id); if (of1.has(r.rec.of) && !news.includes(r.rec)) w.had.delete(r.id); }
    return w.refused.size + w.had.size < n;
  }
  /** Those of a host's records that aren't here. False: some come later. */
  async function take(w: With, ids: Iterable<string>): Promise<boolean> {
    const ask = asker(w), lacks = (id: string) => !copy.get(id) && !copy.gone?.(id) && !w.refused.has(id);
    const named = [...new Set(ids)];
    let want = inTurn(named.filter(lacks), (id) => id, w.waits), none = 0, some = false, more = false;
    // (it named more that it doesn't have, or that nobody takes, than any copy holds: not asked again on this connection)
    while (want.length && w.refused.size <= NAMED_MAX && none < IDLE) {
      const ids = want.slice(0, CALL_MAX), r = await ask("global.take", { ids }), l: unknown[] = Array.isArray(r.records) ? r.records.slice(0, CALL_MAX) : [];
      let got: Gave;
      // (what couldn't be stored, as where there's no room: later, not at once again)
      try { got = await copy.add(l, w.peer.id, Array.isArray(r.ages) ? r.ages : []); } catch (e) { later(w); throw e; }
      // (what a limit keeps out: later, and the others now)
      const wait = new Set(got.refused.flatMap((x) => (x.later && x.id ? [x.id] : [])));
      for (const x of got.refused) if (x.id && !x.later && !copy.gone?.(x.id)) w.refused.add(x.id);
      for (const id of ids) tried(w.waits, id, wait.has(id));
      if (wait.size) some = true;
      none = got.took.length ? 0 : none + Number(wait.size > 0);
      if (got.took.length) anew(w, l);
      // (one it said it has and didn't give, or gave as another: not asked for again on this connection)
      const left = Number.isSafeInteger(r.left) && r.left > 0 && l.length > 0 ? ids.slice(-Math.min(r.left, ids.length - 1)) : [];
      if (!got.again) for (const id of ids) if (!left.includes(id) && !wait.has(id) && !copy.get(id) && !copy.gone?.(id)) w.refused.add(id);
      want = [...left, ...want.slice(CALL_MAX)];
      // (something new in what went from here: all of that is wanted, and it may have more of it than it named)
      if (got.again) { more = true; const has = new Set(want); want = [...named.filter((id) => !has.has(id) && !wait.has(id) && !w.waits.has(id) && lacks(id)), ...want]; }
    }
    if (more && w.news) void go(w);
    if (some) later(w);
    return !want.length && !some;
  }
  async function exchange(w: With): Promise<boolean> {
    const ask = asker(w), rows = copy.rows, mark = copy.mark;
    // (what a host has: not lost with this browser's copy)
    const has = async (which: (id: string) => boolean) => { if (!rows || !mark) return; const l = [...rows()].filter((r) => !r.there && which(r.id)).map((r) => r.id); if (l.length) try { await mark(l, "there"); } catch (e) { later(w); throw e; } };
    // (…and of which threads it has all there is here: those may go from this browser one day)
    const whole = async (which: (id: string) => boolean) => {
      if (!rows || !mark) return;
      const l1 = [...rows()].filter((r) => inThread(r.rec)), not = new Set(l1.filter((r) => !which(r.id)).map((r) => r.rec.of)), l = l1.filter((r) => !r.whole && !not.has(r.rec.of)).map((r) => r.id);
      if (l.length) try { await mark(l, "whole"); } catch (e) { later(w); throw e; }
    };
    const hello = await ask("global.hello", { key: copy.key });
    if (hello.digest === copy.digest()) { await has(() => true); await whole(() => true); settled(w, () => true); return true; }
    // (first what the person says of their browsers and hosts: a limit may stop what comes after)
    const words = Array.isArray(hello.words) ? await take(w, hello.words.filter((x: unknown) => typeof x === "string" && REC_ID.test(x))) : null;
    const theirs = new Set<string>();
    for (let after = ""; ; ) {
      const r = await ask("global.have", after ? { after } : {}), l: unknown[] = Array.isArray(r.ids) ? r.ids : [];
      for (const id of l) if (typeof id === "string") theirs.add(id);
      const last = l.at(-1);
      // (a host that repeats itself, or never ends)
      if (!r.more || typeof last !== "string" || last <= after || theirs.size > NAMED_MAX) break;
      after = last;
    }
    await has((id) => theirs.has(id));
    const all = await take(w, theirs);
    if (!rows) { settled(w, () => true); return words ?? all; }
    // ---- and here that aren't there: what the person says of their browsers, hosts and agents outside, what they signed, then the rest, the
    // latest first: so an end comes before what it ends, and nothing that no longer holds stands as an instruction in between
    const rank = ({ rec }: Row) => (!isSigned(rec.by) ? 0 : isWord(rec) ? 2 : 1), give = inTurn([...rows()].filter((r) => !theirs.has(r.id) && !w.refused.has(r.id) && !w.had.has(r.id)).sort((a, b) => rank(b) - rank(a) || b.rec.n - a.rec.n), (r) => r.id, w.held);
    for (let i = 0, none = 0; i < give.length && none < IDLE; ) {
      const batch: typeof give = [];
      for (let size = 0; i < give.length && batch.length < CALL_MAX; i++) { const n = bytesOf(JSON.stringify(give[i].rec)); if (batch.length && size + n > CALL_BYTES / 2) break; size += n; batch.push(give[i]); }
      const r = await ask("global.give", { records: batch.map((x) => x.rec), ages: batch.map((x) => copy.age?.(x) ?? 0) }), said: any[] = Array.isArray(r.refused) ? r.refused : [], no = new Set<number>(said.map((x) => x?.at)), wait = new Set<number>(said.filter((x) => x?.later === true).map((x) => x.at));
      for (const [at, x] of batch.entries()) { if (no.has(at) && !wait.has(at)) { w.refused.add(x.id); if (said.some((r) => r?.at === at && r.why === UNREAD)) warn(w, x.rec.kind); } tried(w.held, x.id, wait.has(at)); }
      if (wait.size) later(w);
      none = no.size < batch.length ? 0 : none + Number(wait.size > 0);
      const given = batch.filter((_, at) => !no.has(at)), took = new Set(given.map((x) => x.id));
      await has((id) => took.has(id));
      for (const id of took) w.had.add(id);
      const news = new Set<unknown>(Array.isArray(r.took) ? r.took : []);
      if (anew(w, given.map((x) => x.rec), given.filter((x) => news.has(x.id)).map((x) => x.rec))) void go(w);
    }
    const there = (id: string) => theirs.has(id) || w.had.has(id);
    await whole(there);
    settled(w, there);
    return words ?? all;
  }
  // (not put off by what's new meanwhile: a busy host always has something)
  function later(w: With) { w.later ??= setTimeout(() => { w.later = undefined; if (peers.get(w.peer.id) === w) void go(w); }, laterMs); }
  /** ids: only these are new. Whether all that the host has of the person's words on browsers and hosts is here now. */
  function go(w: With, ids?: string[]): Promise<boolean> {
    if (w.old) return w.run;
    if (w.again) { if (!ids) w.news = null; else for (const id of ids) w.news?.add(id); return w.run; }
    w.again = true; w.news = ids ? new Set(ids) : null;
    return (w.run = w.run.then(async () => { const news = w.news; w.again = false; if (peers.get(w.peer.id) !== w) return false; try { return await (news ? take(w, news) : exchange(w)); } catch (e) { if (w.old) warn(w); if (!w.old && performance.now() - w.logged >= 60_000) { w.logged = performance.now(); log(`global: ${w.peer.id}: ${theirLine((e as Error).message)}`); } if (!w.old) later(w); return false; } }));
  }
  let soon: ReturnType<typeof setTimeout> | undefined;
  // (none by name: something went, which is nothing for a host)
  const off = copy.onChange((ids) => { if (!ids.length) return; clearTimeout(soon); soon = setTimeout(() => { for (const w of peers.values()) void go(w); }, 300); });
  return {
    /** a host connected (or again: what it refused may be taken now) */
    met(peer: Peer) { clearTimeout(peers.get(peer.id)?.later); const w: With = { peer, run: Promise.resolve(true), again: false, refused: new Set(), had: new Set(), waits: new Set(), held: new Set(), news: null, logged: -Infinity }; peers.set(peer.id, w); return go(w); },
    left(id: string) { clearTimeout(peers.get(id)?.later); peers.delete(id); },
    /** it has something new; ids: these */
    news(id: string, ids?: unknown) { const w = peers.get(id); if (w) void go(w, Array.isArray(ids) && ids.length && ids.length <= CALL_MAX && ids.every((x) => typeof x === "string" && REC_ID.test(x)) ? ids : undefined); },
    /** the hosts that need a later version before they take records of this kind (as they said when last connected) */
    behind: (kind: string): string[] => [...behind].flatMap(([id, x]) => (x === "all" || x.has(kind) ? [id] : [])),
    /** the hosts connected now */
    peers: () => [...peers.values()].map((w) => w.peer),
    /** what's here goes to them now */
    flush: () => Promise.all([...peers.values()].map((w) => go(w))),
    settled: () => Promise.all([...peers.values()].map((w) => w.run)),
    stop() { clearTimeout(soon); for (const w of peers.values()) clearTimeout(w.later); off(); peers.clear(); },
  };
}
export type Carry = ReturnType<typeof openCarry>;
