// The page carries the global records between the person's hosts (host/src/verbs/global.ts): with each host it's connected
// to, what either lacks goes over, as it connects and as something new comes. One exchange at a time with each host. A
// host that lies, or floods, is held to copy.ts's limits; one too old for it is left alone until it connects again.
import { bytesOf, CALL_BYTES, CALL_MAX, COPY_MAX, inThread, isSigned, WORDS_MAX } from "../../../host/src/global/records";
import type { Copy, Row } from "./copy";

export type Reply = { result?: any; error?: { code: number; message: string }; closed?: unknown; timeout?: unknown };
export type Peer = { id: string; call: (method: string, params: unknown) => Promise<Reply> };
/** After an hour's limit of a host's, it's asked again so often. */
const LATER_MS = 600_000;
export function openCarry(copy: Copy, laterMs = LATER_MS) {
  type With = { peer: Peer; run: Promise<void>; again: boolean; old?: boolean; refused: Set<string>; /** what it was given and had, though it doesn't say so: a thread that went there */ had: Set<string>; /** the next try */ later?: ReturnType<typeof setTimeout> };
  const peers = new Map<string, With>();

  async function exchange(w: With): Promise<void> {
    const ask = async (method: string, params: unknown) => { const a = await w.peer.call(method, params); if (a.error?.code === -32601) w.old = true; if (!a.result) throw new Error(a.error?.message ?? "no answer"); return a.result; };
    // (what a host has: not lost with this browser's copy)
    const has = async (which: (id: string) => boolean) => { const l = [...copy.rows()].filter((r) => !r.there && which(r.id)).map((r) => r.id); if (l.length) try { await copy.mark(l, "there"); } catch (e) { later(w); throw e; } };
    // (…and of which threads it has all there is here: those may go from this browser one day)
    const whole = async (which: (id: string) => boolean) => {
      const l1 = [...copy.rows()].filter((r) => inThread(r.rec)), not = new Set(l1.filter((r) => !which(r.id)).map((r) => r.rec.of));
      const l = l1.filter((r) => !r.whole && !not.has(r.rec.of)).map((r) => r.id);
      if (l.length) try { await copy.mark(l, "whole"); } catch (e) { later(w); throw e; }
    };
    const hello = await ask("global.hello", { key: copy.key });
    if (hello.digest === copy.digest()) { await has(() => true); return whole(() => true); }
    const theirs = new Set<string>();
    for (let after = ""; ; ) {
      const r = await ask("global.have", after ? { after } : {}), l: unknown[] = Array.isArray(r.ids) ? r.ids : [];
      for (const id of l) if (typeof id === "string") theirs.add(id);
      const last = l.at(-1);
      // (a host that repeats itself, or never ends)
      if (!r.more || typeof last !== "string" || last <= after || theirs.size > COPY_MAX + WORDS_MAX) break;
      after = last;
    }
    await has((id) => theirs.has(id));
    // ---- theirs that aren't here
    const moved = (ids: string[]) => { for (const of of new Set(ids.map((id) => copy.get(id)?.rec.of))) if (of) for (const k of copy.of(of)) w.had.delete(k.id); };
    // (looked at again after each: something new in a thread that went from here, and all of it is wanted)
    const wanted = () => [...theirs].filter((id) => !copy.get(id) && !copy.went(id) && !w.refused.has(id));
    for (let want = wanted(); want.length; want = wanted()) {
      const ids = want.slice(0, CALL_MAX), r = await ask("global.take", { ids }), l: unknown[] = Array.isArray(r.records) ? r.records.slice(0, CALL_MAX) : [];
      let got: Awaited<ReturnType<Copy["add"]>>;
      // (what couldn't be stored, as where there's no room: later, not at once again)
      try { got = await copy.add(l, w.peer.id, Array.isArray(r.ages) ? r.ages : []); } catch (e) { later(w); throw e; }
      // (more later, though nothing new comes: an hour's limit)
      if (got.refused.some((x) => x.later)) { later(w); break; }
      moved(got.took);
      for (const x of got.refused) if (x.id) w.refused.add(x.id);
      // (one it said it has and didn't give, or gave as another: not asked for again on this connection)
      const left = Number.isSafeInteger(r.left) && r.left > 0 && l.length > 0 ? ids.slice(-Math.min(r.left, ids.length - 1)) : [];
      for (const id of ids) if (!left.includes(id) && !copy.get(id) && !copy.went(id)) w.refused.add(id);
    }
    // ---- and here that aren't there: whose word is the person's, what they signed, then the rest, the latest first: so an end
    // comes before what it ends, and nothing that no longer holds stands as an instruction in between
    const rank = (r: Row) => (r.rec.kind === "browser" ? 0 : isSigned(r.rec.by) ? 1 : 2), give = [...copy.rows()].filter((r) => !theirs.has(r.id) && !w.refused.has(r.id) && !w.had.has(r.id)).sort((a, b) => rank(a) - rank(b) || b.rec.n - a.rec.n);
    for (let i = 0; i < give.length; ) {
      const batch: typeof give = [];
      for (let size = 0; i < give.length && batch.length < CALL_MAX; i++) { const n = bytesOf(JSON.stringify(give[i].rec)); if (batch.length && size + n > CALL_BYTES / 2) break; size += n; batch.push(give[i]); }
      const r = await ask("global.give", { records: batch.map((x) => x.rec), ages: batch.map(copy.age) }), no = new Set<number>((Array.isArray(r.refused) ? r.refused : []).map((x: any) => x?.at));
      for (const at of no) if (batch[at]) w.refused.add(batch[at].id);
      const took = new Set(batch.filter((_, at) => !no.has(at)).map((x) => x.id));
      for (const id of took) w.had.add(id);
      // (new there: what else is here of that thread may be wanted now)
      moved((Array.isArray(r.took) ? r.took : []).filter((id: unknown) => typeof id === "string" && took.has(id)));
      await has((id) => took.has(id));
    }
    await whole((id) => theirs.has(id) || w.had.has(id));
  }
  function later(w: With) { clearTimeout(w.later); w.later = setTimeout(() => { if (peers.get(w.peer.id) === w) void go(w); }, laterMs); }
  function go(w: With): Promise<void> {
    if (w.old) return w.run;
    if (w.again) return w.run;
    w.again = true;
    return (w.run = w.run.then(async () => { w.again = false; if (peers.get(w.peer.id) !== w) return; try { await exchange(w); } catch (e) { if (!w.old) console.info(`global: ${w.peer.id}: ${(e as Error).message}`); } }));
  }
  let soon: ReturnType<typeof setTimeout> | undefined;
  // (none by name: something went, which is nothing for a host)
  const off = copy.onChange((ids) => { if (!ids.length) return; clearTimeout(soon); soon = setTimeout(() => { for (const w of peers.values()) void go(w); }, 300); });
  return {
    /** a host connected (or again: what it refused may be taken now) */
    met(peer: Peer) { clearTimeout(peers.get(peer.id)?.later); const w: With = { peer, run: Promise.resolve(), again: false, refused: new Set(), had: new Set() }; peers.set(peer.id, w); return go(w); },
    left(id: string) { clearTimeout(peers.get(id)?.later); peers.delete(id); },
    /** it has something new */
    news(id: string) { const w = peers.get(id); if (w) void go(w); },
    /** the hosts connected now */
    peers: () => [...peers.values()].map((w) => w.peer),
    /** what's here goes to them now */
    flush: () => Promise.all([...peers.values()].map(go)),
    settled: () => Promise.all([...peers.values()].map((w) => w.run)),
    stop() { clearTimeout(soon); for (const w of peers.values()) clearTimeout(w.later); off(); peers.clear(); },
  };
}
export type Carry = ReturnType<typeof openCarry>;
