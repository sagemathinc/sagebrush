// Global records on their way (docs/global.md), the same code in the page and in a host, with each host it's connected to
// (verbs/global.ts), as it connects and as something new comes. A page takes what it lacks and gives what the host does, so
// it carries them between the person's hosts; a host only takes (peers/peers.ts). One exchange at a time with each. A host
// that lies, or floods, is held to the copy's limits; one too old for it is left alone until it connects again.
import { theirLine } from "../memory/read.ts";
import { bytesOf, CALL_BYTES, CALL_MAX, COPY_MAX, isSigned, type Rec, REC_ID, WORDS_MAX } from "./records.ts";

export type Reply = { result?: any; error?: { code: number; message: string }; closed?: unknown; timeout?: unknown };
/** One record of a copy; from: the host it came from; there: some host has it. */
type Row = { id: string; rec: Rec; from?: string; there?: true };
type Gave = { took: string[]; refused: { id?: string; /** it may be taken in a while */ later?: true }[] };
/** A copy of the records. What it has to be given (rows, the age of each, and mark: some host has these now): the page's only. */
export type Carried = { key?: string; digest(): string; get(id: string): { rec: Rec } | undefined; of?(of: string): { id: string }[]; /** it had that one, and let it go */ gone?(id: string): boolean; /** ages: how long it has had each */ add(l: unknown[], from: string, ages: unknown[]): Gave | Promise<Gave>; rows?(): Iterable<Row>; /** …of those, what it has for others */ ids?(): string[]; age?(r: Row): number; mark?(l: Row[]): Promise<unknown>; onChange(f: (ids: string[]) => void): () => void };
export type Peer = { id: string; call: (method: string, params: unknown) => Promise<Reply> };
/** After an hour's limit of a host's, it's asked again so often. */
const LATER_MS = 600_000;
const NAMED_MAX = COPY_MAX + WORDS_MAX;
export function openCarry(copy: Carried, laterMs = LATER_MS, log: (s: string) => void = (s) => console.info(s)) {
  type With = { peer: Peer; run: Promise<boolean>; again: boolean; old?: boolean; refused: Set<string>; /** what it was given and had, though it doesn't say so: a thread that went there */ had: Set<string>; /** what it said is new, where that's all there is to ask about */ news: Set<string> | null; /** when a fault of it was last logged: one a minute is */ logged: number; /** the next try */ later?: ReturnType<typeof setTimeout> };
  const peers = new Map<string, With>();

  const asker = (w: With) => async (method: string, params: unknown) => { const a = await w.peer.call(method, params); if (a.error?.code === -32601) w.old = true; if (!a.result) throw new Error(theirLine(a.error?.message) || "no answer"); return a.result; };
  /** Something new in a thread, here or there: what else is here of it may be wanted there now. */
  const moved = (w: With, ids: string[]) => { for (const of of new Set(ids.map((id) => copy.get(id)?.rec.of))) if (of) for (const k of copy.of?.(of) ?? []) w.had.delete(k.id); };
  /** Those of a host's records that aren't here. False: some come later. */
  async function take(w: With, ids: Iterable<string>): Promise<boolean> {
    const ask = asker(w);
    // (looked at again after each: something new in a thread that went from here, and all of it is wanted)
    const named = [...ids], wanted = () => named.filter((id) => !copy.get(id) && !copy.gone?.(id) && !w.refused.has(id));
    let want = wanted();
    // (it named more that it doesn't have, or that nobody takes, than any copy holds: not asked again on this connection)
    while (want.length && w.refused.size <= NAMED_MAX) {
      const ids = want.slice(0, CALL_MAX), r = await ask("global.take", { ids }), l: unknown[] = Array.isArray(r.records) ? r.records.slice(0, CALL_MAX) : [];
      let got: Gave;
      // (what couldn't be stored, as where there's no room: later, not at once again)
      try { got = await copy.add(l, w.peer.id, Array.isArray(r.ages) ? r.ages : []); } catch (e) { later(w); throw e; }
      // (more later, though nothing new comes: an hour's limit)
      if (got.refused.some((x) => x.later)) { later(w); return false; }
      moved(w, got.took);
      for (const x of got.refused) if (x.id) w.refused.add(x.id);
      // (one it said it has and didn't give, or gave as another: not asked for again on this connection)
      const left = Number.isSafeInteger(r.left) && r.left > 0 && l.length > 0 ? ids.slice(-Math.min(r.left, ids.length - 1)) : [];
      for (const id of ids) if (!left.includes(id) && !copy.get(id) && !copy.gone?.(id)) w.refused.add(id);
      want = wanted();
    }
    return !want.length;
  }
  async function exchange(w: With): Promise<boolean> {
    const ask = asker(w), rows = copy.rows, mark = copy.mark;
    // (what a host has: not lost with this browser's copy)
    const has = async (which: (id: string) => boolean) => { if (!rows || !mark) return; const l = [...rows()].filter((r) => !r.there && which(r.id)).map((r) => ({ ...r, there: true as const })); if (l.length) try { await mark(l); } catch (e) { later(w); throw e; } };
    const hello = await ask("global.hello", { key: copy.key });
    if (hello.digest === copy.digest()) { await has(() => true); return true; }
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
    if (!rows) return words ?? all;
    // ---- and here that aren't there: the person's first
    const mine = copy.ids && new Set(copy.ids()), give = [...rows()].filter((r) => (!mine || mine.has(r.id)) && !theirs.has(r.id) && !w.refused.has(r.id) && !w.had.has(r.id)).sort((a, b) => Number(isSigned(b.rec.by)) - Number(isSigned(a.rec.by)) || a.rec.n - b.rec.n);
    for (let i = 0; i < give.length; ) {
      const batch: typeof give = [];
      for (let size = 0; i < give.length && batch.length < CALL_MAX; i++) { const n = bytesOf(JSON.stringify(give[i].rec)); if (batch.length && size + n > CALL_BYTES / 2) break; size += n; batch.push(give[i]); }
      const r = await ask("global.give", { records: batch.map((x) => x.rec), ages: batch.map((x) => copy.age?.(x) ?? 0) }), no = new Set<number>((Array.isArray(r.refused) ? r.refused : []).map((x: any) => x?.at));
      for (const at of no) if (batch[at]) w.refused.add(batch[at].id);
      const took = new Set(batch.filter((_, at) => !no.has(at)).map((x) => x.id));
      for (const id of took) w.had.add(id);
      moved(w, (Array.isArray(r.took) ? r.took : []).filter((id: unknown) => typeof id === "string" && took.has(id)));
      await has((id) => took.has(id));
    }
    return words ?? all;
  }
  // (not put off by what's new meanwhile: a busy host always has something)
  function later(w: With) { w.later ??= setTimeout(() => { w.later = undefined; if (peers.get(w.peer.id) === w) void go(w); }, laterMs); }
  /** ids: only these are new. Whether all that the host has of the person's words on browsers and hosts is here now. */
  function go(w: With, ids?: string[]): Promise<boolean> {
    if (w.old) return w.run;
    if (w.again) { if (!ids) w.news = null; else for (const id of ids) w.news?.add(id); return w.run; }
    w.again = true; w.news = ids ? new Set(ids) : null;
    return (w.run = w.run.then(async () => { const news = w.news; w.again = false; if (peers.get(w.peer.id) !== w) return false; try { return await (news ? take(w, news) : exchange(w)); } catch (e) { if (!w.old && performance.now() - w.logged >= 60_000) { w.logged = performance.now(); log(`global: ${w.peer.id}: ${theirLine((e as Error).message)}`); } return false; } }));
  }
  let soon: ReturnType<typeof setTimeout> | undefined;
  // (none by name: something went, which is nothing for a host)
  const off = copy.onChange((ids) => { if (!ids.length) return; clearTimeout(soon); soon = setTimeout(() => { for (const w of peers.values()) void go(w); }, 300); });
  return {
    /** a host connected (or again: what it refused may be taken now) */
    met(peer: Peer) { clearTimeout(peers.get(peer.id)?.later); const w: With = { peer, run: Promise.resolve(true), again: false, refused: new Set(), had: new Set(), news: null, logged: -Infinity }; peers.set(peer.id, w); return go(w); },
    left(id: string) { clearTimeout(peers.get(id)?.later); peers.delete(id); },
    /** it has something new; ids: these */
    news(id: string, ids?: unknown) { const w = peers.get(id); if (w) void go(w, Array.isArray(ids) && ids.length && ids.length <= CALL_MAX && ids.every((x) => typeof x === "string" && REC_ID.test(x)) ? ids : undefined); },
    /** the hosts connected now */
    peers: () => [...peers.values()].map((w) => w.peer),
    /** what's here goes to them now */
    flush: () => Promise.all([...peers.values()].map((w) => go(w))),
    settled: () => Promise.all([...peers.values()].map((w) => w.run)),
    stop() { clearTimeout(soon); for (const w of peers.values()) clearTimeout(w.later); off(); peers.clear(); },
  };
}
export type Carry = ReturnType<typeof openCarry>;
