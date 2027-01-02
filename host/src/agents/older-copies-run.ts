// Once a day: which older copies of the agents' records may go (older-copies.ts has the rule), worked out from what this host knows
// of its conversations. "count" only says how many and how much, in the log; "remove" removes them too, each asked about once more
// right before it goes. Every conversation that has a record is named, on each of its two programs: one that can't be told where it
// is, or that hasn't had a turn since it moved, keeps all copies of its record.
import { loadavg } from "node:os";
import type { Place as Turned, ChatMeta } from "../chats/log.ts";
import { elsewhere, olderCopies, type Place, type Record, removeOlder } from "./older-copies.ts";

type Agent = "claude" | "codex";
export type OlderRun = {
  places: () => Place[]; /** every conversation here, those put away too; null: not all could be read, and then nothing goes */ chats: () => ChatMeta[] | null; /** the subscription one is on, with that program; none: it isn't known */ on: (agent: Agent, chat: string) => string | undefined;
  running: (chat: string) => boolean; log: (s: string) => void; now?: () => number; /** the computer has much to do (tests) */ loaded?: () => boolean;
};
/** a turn from before hosts kept when it began: it has to have ended this long after the other copy was last written */
const LATER_MS = 10 * 60_000;
export const TIMES = { first: 3_600_000, every: 86_400_000, again: 600_000 };
const busyNow = () => loadavg()[0] > Math.max(1, navigator.hardwareConcurrency);

/** What its program calls a conversation's record: none, and it hasn't any. */
const named = (m: ChatMeta, agent: Agent) => (agent === "codex" ? m.thread : m.started || m.from ? m.session : undefined);
/** The conversations as the rule wants them. `moved`: no later than the end of the first turn that ended well and began after every
 *  other copy was last written: then it had moved, and has gone on where it is now. */
export function recordsOf(o: OlderRun): Record[] {
  const at = elsewhere(o.places());
  return (o.chats() ?? []).flatMap((m) => (["claude", "codex"] as const).flatMap((agent): Record[] => {
    const session = named(m, agent); if (!session) return [];
    const on = o.on(agent, m.id) ?? "", last = at(agent, session, on);
    const since = last === null ? [] : (m.places ?? []).filter((t: Turned) => t.agent === agent && t.in === session && (t.began === undefined ? t.at > last + LATER_MS : t.began > last)).map((t) => t.at);
    return [{ session, agent, on, busy: o.running(m.id), settled: since.length > 0 && m.lost === undefined && !m.from, ...(since.length ? { moved: Math.min(...since) } : {}) }];
  }));
}
const words = (n: number) => `${(n / 1e9).toFixed(2)} GB`;
export async function olderOnce(o: OlderRun, how: "count" | "remove"): Promise<{ go: number; bytes: number; gone: number; freed: number }> {
  if (!o.chats()) { o.log("[accounts] older copies of the agents' records: not every conversation here can be read, so none goes"); return { go: 0, bytes: 0, gone: 0, freed: 0 }; }
  const l = await olderCopies(o.places(), recordsOf(o), o.now?.() ?? Date.now()), bytes = l.go.reduce((n, x) => n + x.bytes, 0);
  const sum = { go: l.go.length, bytes, gone: 0, freed: 0 };
  // (who is on what, and who runs, as it is at that moment; that they've had a turn since was so a moment ago, and stays so)
  const ready = new Set(recordsOf(o).filter((c) => c.settled).map((c) => `${c.agent}/${c.session}`));
  const now = (): Record[] => (o.chats() ?? []).flatMap((m) => (["claude", "codex"] as const).flatMap((agent): Record[] => { const session = named(m, agent); return session ? [{ session, agent, on: o.on(agent, m.id) ?? "", busy: o.running(m.id), settled: o.on(agent, m.id) !== undefined && m.lost === undefined && !m.from && ready.has(`${agent}/${session}`) }] : []; }));
  if (how === "remove" && l.go.length) { const r = await removeOlder(l, now, () => true, o.log); sum.gone = r.n; sum.freed = r.bytes; }
  o.log(`[accounts] older copies of the agents' records: ${how === "count" ? `${sum.go} could go, ${words(bytes)}` : `${sum.gone} of ${sum.go} removed, ${words(sum.freed)}`}; the newest other of each stays (${l.stays.n}, ${words(l.stays.bytes)}), and so do ${l.differs.n} that differ (${words(l.differs.bytes)})`);
  return sum;
}
/** …once a day from now on, when the computer isn't busy. */
export function olderDaily(o: OlderRun, how: "count" | "remove", times = TIMES): { stop: () => void } {
  let ended = false, clock: ReturnType<typeof setTimeout>;
  const next = (ms: number) => { clock = setTimeout(go, ms); clock.unref?.(); };
  const go = async () => {
    if ((o.loaded ?? busyNow)()) return next(times.again);
    try { await olderOnce(o, how); } catch (e) { o.log(`[accounts] older copies: ${(e as Error).message}`); }
    if (!ended) next(times.every);
  };
  next(times.first);
  return { stop: () => { ended = true; clearTimeout(clock); } };
}
