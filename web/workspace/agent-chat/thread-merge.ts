// Two copies of one chat, made one (thread-store.ts: every tab of this browser keeps its own copy of the chats in
// memory, and each writes its copy to the one store; William, Dec 20: a tab that showed another chat, holding an older
// copy of his host chat, wrote it over the copy of the tab he typed in, and his messages were gone). Nothing here
// touches storage or the DOM.
//
// The merge never drops a message or a turn: the entries are the union of both copies (the person's messages by id,
// the agent's turns by turn id, each in the order the copies have them), and of a turn both have, the one further on
// (finished, or with more of the agent's events), keeping a steer the other copy drew inside it. The chat's other fields
// (its title, its pin, its open tabs) are merged three ways against `base`, the copy this tab last read or wrote: the
// side that changed a field since then wins it; one neither changed stays. Deleting a whole chat is the store's (a
// tombstone), never a merge's.
//
// A chat of an agent that keeps a log has a place in it (agent_seq, and agent_gap: what of the log before that is still
// missing). Of one run, the merge has what either copy has, so its gap is what neither has, and says of each turn what
// the copy kept of it holds: the log is then asked for just that, and nothing of it is put in twice. What a tab's
// session has under way as it merges (Here) stays its own.
//
// `theirs` (the stored copy) is the merge's spine: its order, its objects where the two copies are as far on, its key
// order. So a merge that brings nothing new from `mine` gives `theirs` exactly (the same JSON), and two tabs whose
// copies differ only in what can't be ranked (each its own clock's times) stop writing after one round, never taking
// turns overwriting each other.
import type { Artifact, Gap, Part, Thread, Turn, UserEntry } from "./events";
import { mergeReader } from "./reader-model";

type Entry = UserEntry | Turn;
export const entryKey = (e: Entry) => (e.kind === "turn" ? "t:" + e.turn_id : "u:" + e.id);

/** `first` with what only `second` has put in: every item of both, once; `pick` chooses between the two copies of an
 *  item both have; `only`, which of second's may go in. Each goes just before the item that follows it in `second`
 *  (at the end if none: a message new in one copy comes after what the other has), or with `after`, just after the
 *  item it follows there (at the start if none: a steer, after the words it went in after). */
export function mergeSeq<T>(first: T[], second: T[], key: (x: T) => string, pick: (f: T, s: T) => T = (f) => f, only?: (x: T) => boolean, after = false): T[] {
  const out = first.slice();
  const secondBy = new Map(second.map((x) => [key(x), x]));
  for (let i = 0; i < out.length; i++) { const s = secondBy.get(key(out[i])); if (s !== undefined && s !== out[i]) out[i] = pick(out[i], s); }
  // (each new item grouped by the item of `first` it goes next to, then all laid out once: linear, however many there
  //  are (an index of thousands of chats this tab lacks))
  const pos = new Map(out.map((x, i) => [key(x), i]));
  const groups = new Map<number, T[]>();
  const add = (at: number, x: T) => { const g = groups.get(at); if (g) g.push(x); else groups.set(at, [x]); };
  if (after) {
    let at = -1;
    for (const x of second) {
      const p = pos.get(key(x));
      if (p !== undefined) { at = p; continue; }
      if (only && !only(x)) continue;
      add(at, x);
    }
    const res: T[] = [...(groups.get(-1) ?? [])];
    for (let i = 0; i < out.length; i++) { res.push(out[i]); const g = groups.get(i); if (g) res.push(...g); }
    return res;
  }
  let at = out.length;
  for (let i = second.length - 1; i >= 0; i--) {
    const x = second[i], p = pos.get(key(x));
    if (p !== undefined) { at = p; continue; }
    if (only && !only(x)) continue;
    add(at, x);
  }
  const res: T[] = [];
  for (let i = 0; i <= out.length; i++) { const g = groups.get(i); if (g) for (let k = g.length - 1; k >= 0; k--) res.push(g[k]); if (i < out.length) res.push(out[i]); }
  return res;
}

const RECEIPT: Record<string, number> = { steering: 1, queued: 2, delivered: 3, rejected: 3 };
/** How far on a copy of the person's message is: its receipt (final ones last), sent after queued, settled. */
const userRank = (u: UserEntry) => (RECEIPT[u.receipt ?? ""] ?? 0) * 4 + (u.mode === "queued" ? 0 : 2) + (u.settled ? 1 : 0);

/** What a tab's session has under way in a chat, as its copy is merged with another's. */
export interface Here {
  /** it is connected to the run of the agent this copy follows: of two runs, that one is kept */
  follows?: boolean;
  /** the turns running in it (ids): this copy of each is kept, but for one the agent's log is further on with there */
  turns?: ReadonlySet<string>;
}
/** The last number of the agent's log a copy has without a gap before it, and the last it has at all. */
const whole = (t: Thread) => t.agent_gap?.after ?? t.agent_seq ?? 0;
const top = (t: Thread) => Math.max(t.agent_seq ?? 0, whole(t));
const sameRun = (a: Thread, b: Thread) => a.agent_instance !== undefined && a.agent_instance === b.agent_instance;
/** The last number a copy has of one turn. */
const turnAt = (t: Thread, id: string) => Math.max(whole(t), t.agent_gap?.turns.find((g) => g.id === id)?.last ?? 0);

const partKey = (p: Part, i: number) => {
  const x = p as { kind: string; id?: string; call?: string };
  return x.kind + ":" + (x.id ?? x.call ?? "#" + i);
};
/** Whether a turn has ended as its agent, or its log, says: not only by a page that found it left running (`left`). */
const ended = (t: Turn) => !!t.outcome && !t.left;
/** How far on a copy of a turn is: finished (as its agent said, before "interrupted", which may be a page's own word for
 *  a turn it lost; one a page only found left running says nothing), then its messages' revisions (a revision starts a message over, often
 *  shorter: "OK" after "long answer" is further on), then the number of its parts, then how much it holds (what the page itself noted of it aside). */
function turnRank(t: Turn): number[] {
  const rev = new Map<string, number>();
  for (const p of t.parts) if (p.kind === "message") rev.set(p.id, Math.max(rev.get(p.id) ?? 0, p.revision || 0));
  let revs = 0;
  for (const r of rev.values()) revs += r;
  return [ended(t) ? (t.outcome === "interrupted" ? 1 : 2) : 0, revs, t.parts.length, JSON.stringify({ ...t, state: undefined, outcome: undefined, away: undefined, left: undefined, started: undefined, finished: undefined }).length];
}
/** Whether mine is further on by rank (as far on: theirs). */
function rankedMine(m: Turn, t: Turn): boolean {
  const a = turnRank(m), b = turnRank(t);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
/** Which copy of a turn is kept (true: mine): of one running in this tab, this tab's, unless the other is further on in
 *  the agent's log; of one running in both, the one further on in that log; where one side alone changed it since the
 *  base, that side's; else by rank. */
function keepsMine(m: Turn, t: Turn, mine: Thread, theirs: Thread, b: Turn | undefined, here: Here): boolean {
  const own = !!here.turns?.has(m.turn_id), logged = !m.here && !t.here && sameRun(mine, theirs);
  const at = logged ? turnAt(mine, m.turn_id) - turnAt(theirs, m.turn_id) : 0;
  if (own) return at >= 0;
  if (at && !ended(m) && !ended(t) && !same(m, t)) return at > 0;
  if (b && !same(m, t)) { if (same(t, b)) return true; if (same(m, b)) return false; }
  return rankedMine(m, t);
}
function furtherTurn(m: Turn, t: Turn, mine = rankedMine(m, t), runs = false): Turn {
  if (m === t) return m;
  const win = mine ? m : t, lose = mine ? t : m;
  // (a tool call or a card only the other copy has: kept, never dropped with that copy (a copy recovered from only
  //  what changed may lack the calls that didn't))
  const extra = (k: "tools" | "attention") => {
    const w = (win[k] ?? {}) as Record<string, unknown>, l = (lose[k] ?? {}) as Record<string, unknown>;
    // (nor is a card settled in one copy open again)
    const shut = (x: unknown) => k === "attention" && (x as { state?: unknown } | undefined)?.state !== "open";
    const more = Object.entries(l).filter(([id, x]) => !Object.hasOwn(w, id) || (k === "attention" && shut(x) && !shut(w[id])));
    return more.length ? Object.fromEntries([...Object.entries(w), ...more]) : null;
  };
  const tools = extra("tools"), attention = extra("attention");
  // (left running, by a page's word, in the copy that isn't as far on: so it is, but where it runs, `runs`)
  const over = lose.left && lose.outcome && !win.outcome && !(mine && runs) ? { state: lose.state, outcome: lose.outcome, left: lose.left, ...(lose.finished !== undefined ? { finished: lose.finished } : {}) } : {};
  // (tried again, or the message it answers known, in one copy: so it is)
  const more = { ...over, ...(lose.retried && !win.retried ? { retried: true as const } : {}), ...(lose.answers !== undefined && win.answers === undefined ? { answers: lose.answers } : {}) };
  const out = tools || attention || Object.keys(more).length ? { ...win, ...more, ...(tools ? { tools: tools as Turn["tools"] } : {}), ...(attention ? { attention: attention as Turn["attention"] } : {}) } : win;
  // (a steer drawn inside the turn in one copy only: kept there, where it went in)
  if (!lose.parts.some((p) => p.kind === "steer" && !win.parts.some((q) => q.kind === "steer" && q.id === p.id))) return out;
  const keyed = (ps: Part[]) => ps.map((p, i) => [p, partKey(p, i)] as const);
  const parts = mergeSeq(keyed(win.parts), keyed(lose.parts), (x) => x[1], (w) => w, (x) => x[0].kind === "steer", true).map((x) => x[0]);
  return { ...out, parts };
}
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** The person's message: sent in one copy, it is sent. One that hasn't gone, waiting in one copy and marked not sent in
 *  the other: as the side that changed it since the base has it, else not sent (its Send button is the person's). */
function furtherUser(m: UserEntry, t: UserEntry, b: UserEntry | undefined): UserEntry {
  if (m.mode !== "queued" || t.mode !== "queued" || !m.unsent === !t.unsent) return userRank(m) > userRank(t) ? m : t;
  return b && same(t, b) ? m : b && same(m, b) ? t : m.unsent ? m : t;
}

/** The entries of both copies: every message and turn once, in theirs' order with mine's own put in, each copy of one
 *  the further on (as far on: theirs). `keep`: which copy of a turn (true: mine), else by rank; `base`: the entries both
 *  began from; `here`: what this tab has under way. */
export function mergeEntries(mine: Entry[], theirs: Entry[], keep?: (m: Turn, t: Turn) => boolean, base?: Entry[], here?: Here): Entry[] {
  const users = new Map((base ?? []).flatMap((e) => (e.kind === "user" ? [[e.id, e] as const] : [])));
  return mergeSeq(theirs, mine, entryKey, (t, m) =>
    m.kind === "turn" && t.kind === "turn" ? furtherTurn(m, t, keep?.(m, t), here?.turns?.has(m.turn_id)) : m.kind === "user" && t.kind === "user" ? furtherUser(m, t, users.get(m.id)) : t);
}

/** What the merged copy of a chat still lacks of the agent's log, both of one run: undefined, nothing. `out`: the merge;
 *  `kept`: whether mine's copy of a turn both have was kept (absent: the two are one object, theirs). */
function mergeGap(mine: Thread, theirs: Thread, out: { entries: Entry[]; artifacts: Artifact[] }, kept: Map<string, boolean>): Gap | undefined {
  const after = Math.max(whole(mine), whole(theirs)), last = Math.max(top(mine), top(theirs));
  if (after >= last) return undefined;
  const turns = new Map<string, Gap["turns"][number]>(), items = new Map<string, number>();
  for (const [side, isMine] of [[theirs, false], [mine, true]] as const) {
    for (const g of side.agent_gap?.turns ?? []) {
      // (as the copy kept has it: the log gives what that lacks)
      const other = (isMine ? theirs : mine).entries.some((e) => e.kind === "turn" && e.turn_id === g.id);
      if (g.last > after && (!other || (kept.get(g.id) ?? false) === isMine)) turns.set(g.id, g);
    }
    for (const i of side.agent_gap?.items ?? []) {
      // (an artifact, a card or a receipt: only while the merge has it as this copy does; the log's changes of it go in
      //  again otherwise, in their order)
      const [id, turn, receipt] = JSON.parse(i.key) as [string, string?, string?];
      const of = (x: { entries: Entry[]; artifacts: Artifact[] }) => (receipt ? x.entries.find((e) => e.kind === "user" && e.id === id) as UserEntry | undefined : undefined)?.receipt
        ?? (turn ? (x.entries.find((e) => e.kind === "turn" && e.turn_id === turn) as Turn | undefined)?.attention?.[id]?.state : receipt ? undefined : x.artifacts.find((a) => a.id === id)?.body);
      if (i.last > after && of(side) !== undefined && of(side) === of(out)) items.set(i.key, Math.max(items.get(i.key) ?? 0, i.last));
    }
  }
  return { after, turns: [...turns.values()], ...(items.size ? { items: [...items].map(([key, n]) => ({ key, last: n })) } : {}) };
}

/** A list merged three ways by key: an item one side took out since `base` is out; one either side put in is in; of an
 *  item both have, mine if it changed since `base`, else theirs; one that both changed, or that came in both since, as
 *  `both` says (true: mine), if it does. Without a base, the union. Theirs' order. */
export function mergeList3<T>(base: T[] | undefined, mine: T[], theirs: T[], key: (x: T) => string, both?: (x: T, y: T) => boolean | undefined): T[] {
  const b = base ? new Map(base.map((x) => [key(x), x])) : null;
  const m = new Set(mine.map(key)), t = new Set(theirs.map(key));
  const pick = (y: T, x: T) => { const bx = b?.get(key(x)); if (both && !same(x, y) && !(bx !== undefined && (same(x, bx) || same(y, bx)))) { const k = both(x, y); if (k !== undefined) return k ? x : y; } return bx !== undefined && !same(x, bx) ? x : y; };
  const kept = theirs.filter((y) => !(b?.has(key(y)) && !m.has(key(y))));
  return mergeSeq(kept, mine, key, pick, (x) => !(b?.has(key(x)) && !t.has(key(x))));
}

// (merged by their own rules below; every other field of a chat three ways, as a whole)
const OWN = new Set(["id", "entries", "artifacts", "closed", "applied_seq", "agent_seq", "agent_instance", "agent_since", "agent_gap", "agent", "queue", "reader"]);

/** One chat from two copies of it: `mine` (this tab's), `theirs` (the store's, or another tab's), and `base`, the copy
 *  this tab last read or wrote (undefined: none); `here`, what this tab's session has under way there. A new object; the
 *  inputs are unchanged, but the result shares their parts. */
export function mergeThread(base: Thread | undefined, mine: Thread, theirs: Thread, here: Here = {}): Thread {
  const out: Record<string, unknown> = { id: mine.id };
  const M = mine as unknown as Record<string, unknown>, T = theirs as unknown as Record<string, unknown>, B = base as unknown as Record<string, unknown> | undefined;
  const keys = [...new Set([...Object.keys(T), ...Object.keys(M), ...(B ? Object.keys(B) : [])])];
  for (const k of keys) {
    if (OWN.has(k)) continue;
    // (changed here since the base: mine; else theirs (without a base, theirs if it has it))
    const v = B ? (!same(M[k], B[k]) ? M[k] : T[k]) : T[k] !== undefined ? T[k] : M[k];
    if (v !== undefined) out[k] = v;
  }
  const kept = new Map<string, boolean>(), turnsWere = new Map((base?.entries ?? []).flatMap((e) => (e.kind === "turn" ? [[e.turn_id, e] as const] : [])));
  const entries = mergeEntries(mine.entries, theirs.entries, (m, t) => {
    const k = keepsMine(m, t, mine, theirs, turnsWere.get(m.turn_id), here);
    kept.set(m.turn_id, k);
    return k;
  }, base?.entries, here);
  out.entries = entries;
  // (the agent's log cursor: of one run, the further; of two runs, the one this tab's agent is in now, else the one begun
  //  later, else the one this side moved to since the base, else theirs)
  const since = (mine.agent_since ?? 0) - (theirs.agent_since ?? 0);
  const run = mine.agent_instance === theirs.agent_instance ? (since < 0 ? mine : theirs)
    : !theirs.agent_instance ? mine : !mine.agent_instance ? theirs : here.follows || since > 0 ? mine : since < 0 ? theirs
    : base && mine.agent_instance !== base.agent_instance ? mine : theirs;
  out.artifacts = mergeList3<Artifact>(base?.artifacts, mine.artifacts ?? [], theirs.artifacts ?? [], (a) => a.id, (x, y) => {
    // (the paired agent's: as the copy further on in its log has it, or the one in its later run)
    if (!entries.some((e) => e.kind === "turn" && !e.here && (e.turn_id === x.turn_id || e.turn_id === y.turn_id))) return undefined;
    if (!sameRun(mine, theirs)) return run === mine;
    const at = (t: Thread) => Math.max(whole(t), t.agent_gap?.items?.find((i) => i.key === JSON.stringify([x.id]))?.last ?? 0);
    return at(mine) === at(theirs) ? undefined : at(mine) > at(theirs);
  });
  if (mine.closed || theirs.closed) out.closed = mergeList3<string>(base?.closed, mine.closed ?? [], theirs.closed ?? [], (x) => x);
  out.applied_seq = Math.max(mine.applied_seq || 0, theirs.applied_seq || 0);
  if (run.agent_instance !== undefined) out.agent_instance = run.agent_instance;
  if (run.agent_since !== undefined) out.agent_since = run.agent_since;
  const seq = mine.agent_instance === theirs.agent_instance ? Math.max(mine.agent_seq ?? 0, theirs.agent_seq ?? 0) : run.agent_seq;
  const gap = mine.agent_instance !== theirs.agent_instance ? run.agent_gap : mergeGap(mine, theirs, { entries, artifacts: out.artifacts as Artifact[] }, kept);
  if (gap) out.agent_gap = gap;
  // (the messages waiting: those either copy has waiting that the merge has neither sent nor marked not sent)
  const waits = new Set(entries.flatMap((e) => (e.kind === "user" && e.mode === "queued" && !e.unsent ? [e.id] : [])));
  const queue = mergeSeq(theirs.queue ?? [], mine.queue ?? [], (x) => x).filter((x) => waits.has(x));
  if (queue.length) out.queue = queue;
  if (seq !== undefined && (seq > 0 || mine.agent_seq !== undefined || theirs.agent_seq !== undefined)) out.agent_seq = seq;
  // (a real agent was in it: never unsaid)
  if ((M.agent as boolean | undefined) || (T.agent as boolean | undefined)) out.agent = true;
  // (the Turns view's state (reader-model.ts): the newest watermark; opened, unread marks and stars by item, three ways,
  //  so a read mark made in either copy is never lost)
  const reader = mergeReader(base?.reader, mine.reader, theirs.reader);
  if (reader) out.reader = reader;
  // (in theirs' key order, then mine's: the same JSON as theirs when nothing came from mine)
  const ordered: Record<string, unknown> = {};
  for (const k of keys) if (out[k] !== undefined) ordered[k] = out[k];
  for (const k of Object.keys(out)) if (!(k in ordered)) ordered[k] = out[k];
  return ordered as unknown as Thread;
}
