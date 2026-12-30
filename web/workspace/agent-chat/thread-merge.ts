// Two copies of one chat, made one (thread-store.ts: every tab of this browser keeps its own copy of the chats in
// memory, and each writes its copy to the one store; William, Dec 20: a tab that showed another chat, holding an older
// copy of his host chat, wrote it over the copy of the tab he typed in, and his messages were gone). Nothing here
// touches storage or the DOM.
//
// Two tabs merge the same two copies at about the same time, each with its own as `mine`, and each writes what it got: so
// the merge gives both the same answer, or they would write over each other for ever. It is a join: of each thing the two
// copies have, the further on by a fixed order, whoever asks, in whatever order copies are merged, and merging what is in
// already changes nothing. What a tab is connected to, or runs, is that tab's own (session.ts), never a reason here.
//
// - Entries: the union of both (the person's messages by id, turns by turn id), in the order of their places (`placed`).
// - A message: sent wins over waiting; of two that haven't gone, the one changed last (`v`).
// - A turn: its words from the copy further on in its agent's log (`seq`), its end from whichever has it, its tool calls,
//   cards and steers from both. Whether it is away or was left running, as last said (`v`).
// - The agents' logs: the place in each run's log the further one, with what neither copy has of it (agent_gap).
// - The chat's other fields (its title, its pin, its open tabs), which only a person changes, are merged three ways
//   against `base`, the copy this tab last read or wrote: the side that changed a field since then wins it; changed in both,
//   or without a base, the same one of the two for both tabs. A title the person gave wins over one the page made.
//
// Nothing is dropped but a message the person removed before it went (`removed`). Deleting a whole chat is the store's (a
// tombstone), never a merge's. A merge that brings nothing new from `mine` gives `theirs` exactly (the same JSON).
import type { Artifact, Gap, Part, RunPlace, Thread, ToolCall, Turn, UserEntry } from "./events";
import { chatAgent, withoutWithheld } from "./events";
import { mergeReader } from "./reader-model";
import { messageKey } from "./preface";
import { isNamed, titled, titleOf } from "./title";

type Entry = UserEntry | Turn;
export const entryKey = (e: Entry) => (e.kind === "turn" ? "t:" + e.turn_id : "u:" + messageKey(e.id));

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

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** As JSON, whatever order an object's keys are in: what two copies are compared by where nothing else ranks them. */
const canon = (x: unknown): string => JSON.stringify(x, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as object).sort(([a], [b]) => (a < b ? -1 : 1))) : v)) ?? "";
/** The first difference of two ranks: above 0, a is further on. */
const cmp = (a: (number | string)[], b: (number | string)[]) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1; return 0; };
/** The further of two by rank; as far on, by their JSON. `theirs` if they say the same. */
function further<T extends object>(m: T, t: T, rank: (x: T) => (number | string)[]): T {
  if (same(m, t)) return t;
  // (an entry's place is merged by itself)
  const by = (x: T) => canon({ ...x, pos: undefined });
  return (cmp(rank(m), rank(t)) || cmp([by(m)], [by(t)])) > 0 ? m : t;
}
const minOf = (a: number | undefined, b: number | undefined) => (a === undefined ? b : b === undefined ? a : Math.min(a, b));

// ---- the order of the entries

const timeOf = (e: Entry) => (e.kind === "turn" ? e.started : e.time);
/** The place of each entry of a copy, rising: the one kept with it, else its time, put between its neighbours' where it
 *  doesn't fit. Two copies have an entry at the same place, as they were made by one clock; at two, the earlier counts. */
export function places(entries: Entry[]): number[] {
  const out: (number | undefined)[] = [];
  let top = -Infinity, last = "";
  // (one that isn't after those before it was moved since: its neighbours say. Two at one place are in their keys' order)
  for (const e of entries) {
    const p = typeof e.pos === "number" && (e.pos > top || (e.pos === top && entryKey(e) > last)) ? e.pos : undefined;
    if (p !== undefined) { top = p; last = entryKey(e); }
    out.push(p);
  }
  for (let i = 0; i < out.length; ) {
    if (out[i] !== undefined) { i++; continue; }
    let j = i;
    while (j < out.length && out[j] === undefined) j++;
    const hi = j < out.length ? (out[j] as number) : Infinity;
    let lo = i ? (out[i - 1] as number) : -Infinity;
    for (let k = i; k < j; k++) {
      const at = timeOf(entries[k]) || 0;
      const p = at > lo && at < hi ? at : lo === -Infinity ? (hi === Infinity ? 0 : hi - (j - k)) : hi === Infinity ? lo + 0.001 : lo + (hi - lo) / (j - k + 1);
      out[k] = lo = p;
    }
    i = j;
  }
  return out as number[];
}

// ---- the person's messages

const RECEIPT: Record<string, number> = { steering: 1, queued: 2, delivered: 3, rejected: 3 };
/** How far on a copy of the person's message is: gone, its receipt (final ones last), settled; else what was last said of
 *  one that waits, and as last said, marked not sent before waiting (its Send button is the person's). Of two that have
 *  gone, first the one with the id it went out under (preface.ts), which the agent's receipts, turns and log name. */
const userRank = (u: UserEntry) => [u.mode === "queued" ? 0 : 1, RECEIPT[u.receipt ?? ""] ?? 0, u.settled ? 1 : 0, u.mode !== "queued" && messageKey(u.id) !== u.id ? 1 : 0, u.v ?? 0, u.unsent ? 1 : 0];
const furtherUser = (m: UserEntry, t: UserEntry) => further(m, t, userRank);

// ---- turns

const isSteer = (p: Part) => p.kind === "steer";
/** Whether a turn has ended as its agent, or its log, says: not only by a page that found it left running (`left`). */
const ended = (t: Turn) => !!t.outcome && !t.left;
/** What a turn holds, apart from what is merged by its own rule below. */
const content = (t: Turn) => ({ parts: t.parts.filter((p) => !isSteer(p)), info: t.info, meta: t.meta, prep_ms: t.prep_ms, error: t.error, usage: t.usage, models: t.models, paid: t.paid });
/** How far on a copy of a turn's words is: by its agent's numbers, where both have one; its messages' revisions (a
 *  revision starts a message over, often shorter: "OK" after "long answer" is further on), then the number of its parts,
 *  then how much it holds. */
function wordsRank(t: Turn, numbered: boolean): (number | string)[] {
  const rev = new Map<string, number>();
  for (const p of t.parts) if (p.kind === "message") rev.set(p.id, Math.max(rev.get(p.id) ?? 0, p.revision || 0));
  let revs = 0;
  for (const r of rev.values()) revs += r;
  const c = canon(content(t));
  return [numbered ? t.seq! : 0, revs, t.parts.filter((p) => !isSteer(p)).length, c.length, c];
}
/** How a turn ended: "interrupted" may be a page's own word for a turn it lost, so any other comes before it. */
const endRank = (t: Turn) => [ended(t) ? (t.outcome === "interrupted" ? 1 : 2) : 0, -(t.finished ?? 0), canon([t.state, t.outcome, t.error, t.usage])];
/** Whether it is away, or was left running, as last said. */
const stateRank = (t: Turn) => [t.v ?? 0, t.left ? 2 : t.away ? 1 : 0, -(t.finished ?? 0), canon([t.state, t.outcome])];
const TOOL: Record<string, number> = { running: 0, unknown: 1 };
const toolRank = (x: ToolCall) => [TOOL[x.status] ?? 2, x.output?.length ?? 0];

/** What two copies' tool calls or cards have, each once. */
function both<T extends object>(m: Record<string, T>, t: Record<string, T>, rank: (x: T) => (number | string)[]): Record<string, T> {
  const out: Record<string, T> = { ...t };
  for (const [k, x] of Object.entries(m)) out[k] = Object.hasOwn(t, k) ? further(x, t[k], rank) : x;
  return out;
}
/** A turn's parts with the steers of both copies, each after as many of the turn's own parts as where it went in first; of
 *  two there, the one written first (`when`). */
function withSteers(parts: Part[], m: Turn, t: Turn, when: (id: string) => number): Part[] {
  const at = new Map<string, number>();
  for (const x of [t, m]) { let n = 0; for (const p of x.parts) if (p.kind === "steer") at.set(p.id, Math.min(at.get(p.id) ?? Infinity, n)); else n++; }
  if (!at.size) return parts;
  const own = parts.filter((p) => !isSteer(p)), steers = [...at].sort(([a, i], [b, j]) => i - j || when(a) - when(b) || (a < b ? -1 : 1));
  const out: Part[] = [];
  for (let n = 0; n <= own.length; n++) {
    while (steers.length && (steers[0][1] <= n || n === own.length)) out.push({ kind: "steer", id: steers.shift()![0] });
    if (n < own.length) out.push(own[n]);
  }
  return out;
}
function furtherTurn(m: Turn, t: Turn, when: (id: string) => number): Turn {
  if (same(m, t)) return t;
  const numbered = m.seq !== undefined && t.seq !== undefined;
  const words = cmp(wordsRank(m, numbered), wordsRank(t, numbered)) > 0 ? m : t;
  const over = ended(m) || ended(t), end = over ? (cmp(endRank(m), endRank(t)) > 0 ? m : t) : cmp(stateRank(m), stateRank(t)) > 0 ? m : t;
  const out: Record<string, unknown> = { ...words };
  const put = (k: keyof Turn, v: unknown) => { if (v === undefined || v === false) delete out[k]; else out[k] = v; };
  for (const k of ["state", "outcome", "finished", "error", "usage"] as const) put(k, end[k] ?? (over && (k === "error" || k === "usage") ? words[k] : undefined));
  put("away", over ? undefined : end.away);
  put("left", over ? undefined : end.left);
  put("cutOff", over ? undefined : end.cutOff);
  if (over || end.outcome) delete out.live;
  put("v", Math.max(m.v ?? 0, t.v ?? 0) || undefined);
  put("seq", m.seq === undefined ? t.seq : t.seq === undefined ? m.seq : Math.max(m.seq, t.seq));
  put("started", minOf(m.started, t.started));
  // (tried again, or whose it is, known in one copy: so it is)
  put("retried", m.retried || t.retried);
  put("here", m.here || t.here);
  put("agent", m.agent === undefined ? t.agent : t.agent === undefined ? m.agent : m.agent < t.agent ? m.agent : t.agent);
  // (the message it answers, as its agent said last: one that an earlier page guessed is put right by the agent's word)
  const says = (x: Turn) => [x.seq ?? -1, x.answers === undefined ? 0 : 1, x.answers ?? ""];
  put("answers", (cmp(says(m), says(t)) > 0 ? m : t).answers);
  out.parts = withSteers(words.parts, m, t, when);
  out.tools = both(m.tools ?? {}, t.tools ?? {}, toolRank);
  // (a card settled in one copy is never open again)
  out.attention = both(m.attention ?? {}, t.attention ?? {}, (x) => [x.state === "open" ? 0 : 1]);
  // (the same as one of them, but for the order of its keys: that one)
  const c = canon(out);
  return c === canon(t) ? t : c === canon(m) ? m : (out as unknown as Turn);
}

const merge1 = (m: Entry, t: Entry, when: (id: string) => number): Entry => (m.kind === "turn" && t.kind === "turn" ? furtherTurn(m, t, when) : m.kind === "user" && t.kind === "user" ? furtherUser(m, t) : t);

/** The entries of both copies: every message and turn once, each at its place; but those `gone`. */
export function mergeEntries(mine: Entry[], theirs: Entry[], gone?: (e: Entry) => boolean): Entry[] {
  const but = (xs: Entry[]) => (gone && xs.some(gone) ? xs.filter((e) => !gone(e)) : xs);
  let times: Map<string, number> | undefined;
  const when = (id: string) => {
    if (!times) { times = new Map(); for (const e of [...mine, ...theirs]) if (e.kind === "user") times.set(e.id, Math.min(times.get(e.id) ?? Infinity, e.time || 0)); }
    return times.get(id) ?? 0;
  };
  // (the same ones in the same order at the same places, nearly always: no place is said)
  if (mine.length === theirs.length && mine.every((e, i) => { const t = theirs[i]; return e === t || (entryKey(e) === entryKey(t) && e.pos === t.pos && timeOf(e) === timeOf(t)); })) return but(theirs.map((t, i) => (mine[i] === t ? t : merge1(mine[i], t, when))));
  const at = new Map<string, number>(), pm = places(mine), pt = places(theirs), M = new Map(mine.map((e) => [entryKey(e), e]));
  theirs.forEach((e, i) => at.set(entryKey(e), pt[i]));
  mine.forEach((e, i) => at.set(entryKey(e), Math.min(at.get(entryKey(e)) ?? Infinity, pm[i])));
  const out = theirs.map((t) => { const k = entryKey(t), m = M.get(k); M.delete(k); return m && m !== t ? merge1(m, t, when) : t; });
  out.push(...M.values());
  const all = but(out).map((e) => [e, entryKey(e)] as const).sort(([, a], [, b]) => at.get(a)! - at.get(b)! || (a < b ? -1 : a > b ? 1 : 0));
  // (said only where their times don't say them already: an older copy merged into the one that has it all changes nothing)
  const bare = all.map(([e]) => placed(e, undefined)), said = places(bare);
  return all.every(([, k], i) => said[i] === at.get(k)) ? bare : all.map(([e, k]) => placed(e, at.get(k)));
}
const placed = <T extends Entry>(e: T, pos: number | undefined): T => {
  if (e.pos === pos) return e;
  const { pos: _was, ...out } = e;
  return (pos === undefined ? out : { ...out, pos }) as T;
};

// ---- the agents' logs

/** Each run of an agent the copy has followed, with its place in that run's log: the one it follows last, and those before
 *  it. */
export function runsOf(t: Thread): Map<string, RunPlace> {
  const out = new Map<string, RunPlace>(Object.entries(t.agent_runs ?? {}));
  if (t.agent_instance !== undefined) {
    const name = t.agent_name ?? (t.agent_runs ? undefined : chatAgent(t));
    out.set(t.agent_instance, { ...(t.agent_seq !== undefined ? { agent_seq: t.agent_seq } : {}), ...(t.agent_since !== undefined ? { agent_since: t.agent_since } : {}), ...(name !== undefined ? { agent_name: name } : {}), ...(t.agent_gap ? { agent_gap: t.agent_gap } : {}) });
  }
  return out;
}
/** The last number of the agent's log a copy has without a gap before it, and the last it has at all. */
const whole = (t: RunPlace) => t.agent_gap?.after ?? t.agent_seq ?? 0;
const top = (t: RunPlace) => Math.max(t.agent_seq ?? 0, whole(t));

/** What the merge of two copies still lacks of a run's log: undefined, nothing. Of a turn, an artifact or a card both
 *  have, the merge has the copy with the higher number, so that number is what it has. */
function mergeGap(m: RunPlace, t: RunPlace): Gap | undefined {
  const after = Math.max(whole(m), whole(t)), last = Math.max(top(m), top(t));
  if (after >= last) return undefined;
  const turns = new Map<string, Gap["turns"][number]>(), items = new Map<string, number>();
  for (const x of [t, m]) {
    for (const g of x.agent_gap?.turns ?? []) if (g.last > after) { const h = turns.get(g.id); if (!h || cmp([g.last, -(g.from ?? 0)], [h.last, -(h.from ?? 0)]) > 0) turns.set(g.id, g); }
    for (const i of x.agent_gap?.items ?? []) if (i.last > after) items.set(i.key, Math.max(items.get(i.key) ?? 0, i.last));
  }
  const by = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return { after, turns: [...turns.values()].sort((a, b) => by(a.id, b.id)), ...(items.size ? { items: [...items].sort(([a], [b]) => by(a, b)).map(([key, n]) => ({ key, last: n })) } : {}), top: last };
}
function mergeRun(m: RunPlace, t: RunPlace): RunPlace {
  if (same(m, t)) return t;
  const out: RunPlace = {}, seq = Math.max(top(m), top(t)), since = minOf(m.agent_since, t.agent_since), gap = mergeGap(m, t);
  const name = m.agent_name === undefined ? t.agent_name : t.agent_name === undefined || m.agent_name < t.agent_name ? m.agent_name : t.agent_name;
  if (m.agent_seq !== undefined || t.agent_seq !== undefined) out.agent_seq = seq;
  if (since !== undefined) out.agent_since = since;
  if (name !== undefined) out.agent_name = name;
  if (gap) out.agent_gap = gap;
  return canon(out) === canon(t) ? t : out;
}
/** How many runs before the last a chat keeps its place in the log of. */
const RUNS = 8;
/** The runs put in a chat's fields: the one followed last in its own, those before it in agent_runs. */
export function putRuns(out: Record<string, unknown>, runs: Map<string, RunPlace>) {
  for (const k of ["agent_instance", "agent_seq", "agent_since", "agent_name", "agent_gap", "agent_runs"]) delete out[k];
  const [first, ...rest] = [...runs].sort(([a, x], [b, y]) => cmp([y.agent_since ?? 0, b], [x.agent_since ?? 0, a]));
  if (!first) return;
  out.agent_instance = first[0];
  Object.assign(out, first[1]);
  if (rest.length) out.agent_runs = Object.fromEntries(rest.slice(0, RUNS).sort(([a], [b]) => (a < b ? -1 : 1)));
}

// ---- the fields a person changes

/** Which of two values both tabs take where nothing says: the same one, whoever asks. */
const either = <T>(m: T, t: T): T => (same(m, t) ? t : t === undefined ? m : m === undefined ? t : canon(m) > canon(t) ? m : t);

/** A list merged three ways by key: an item one side took out since `base` is out; one either side put in is in; of an
 *  item both have, the one changed since `base`; changed in both, or in both since, as `both` says (above 0: mine), if it
 *  does, else the same one for both tabs. Without a base, the union. In the order of the side that changed it. `old`: what
 *  can't be told is theirs'. */
export function mergeList3<T>(base: T[] | undefined, mine: T[], theirs: T[], key: (x: T) => string, bothOf?: (x: T, y: T) => number, old = false): T[] {
  if (same(mine, theirs)) return theirs;
  const b = base ? new Map(base.map((x) => [key(x), x])) : null;
  const m = new Set(mine.map(key)), t = new Set(theirs.map(key));
  const pick = (y: T, x: T) => {
    if (same(x, y)) return y;
    const bx = b?.get(key(x));
    if (bx !== undefined && same(x, bx)) return y;
    if (bx !== undefined && same(y, bx)) return x;
    const k = bothOf?.(x, y) ?? 0;
    return k ? (k > 0 ? x : y) : old ? (bx !== undefined ? x : y) : either(x, y);
  };
  const kept = theirs.filter((y) => !(b?.has(key(y)) && !m.has(key(y)))), added = mine.filter((x) => !(b?.has(key(x)) && !t.has(key(x))));
  const order = (xs: T[]) => { const ks = new Set(xs.map(key)); return !!base && !same(xs.map(key).filter((k) => b!.has(k)), base.map(key).filter((k) => ks.has(k))); };
  const moved = [order(mine), order(theirs)], km = JSON.stringify(added.map(key)), kt = JSON.stringify(kept.map(key));
  const flip = !old && (moved[0] !== moved[1] ? moved[0] : cmp([added.length, km], [kept.length, kt]) > 0);
  return flip ? mergeSeq(added, kept, key, (x, y) => pick(y, x)) : mergeSeq(kept, added, key, pick);
}

// (merged by their own rules below, the same in any order, so none needs the time it changed at (thread-store.ts's pieces);
//  every other field of a chat three ways, as a whole. `queue` follows from the messages themselves, each with its last
//  word (`v`); `removed` only ever grows; the runs' places (agent_seq, agent_since, agent_name, agent_gap, agent_runs, and
//  agent_instance, the latest run) go by the agent's own numbers; the folders before the one now (omOld), and omBack's
//  files till a later clear, are only ever added)
export const OWN = new Set(["omWriters", "omBack", "omOld", "id", "named", "made", "entries", "artifacts", "closed", "applied_seq", "agent_seq", "agent_instance", "agent_since", "agent_name", "agent_gap", "agent_runs", "agent", "queue", "removed", "reader"]);

// (an open model's working folder (web/agents/om/folder.ts): its name and the clear it was named at say one thing
//  together, so they come from one copy; the folders before it (omOld, with the other copy's own) and the files of older
//  ones opened again (omBack) are both copies')
export const FOLDER = ["omFolder", "omFolderAt"];
/** When a clear ("Context cleared") was, by its own time, the same in every copy (its place among the entries may not be);
 *  -1: before any. */
const clearAt = (entries: Entry[], id: unknown) => (id ? (entries.find((e): e is UserEntry => e.kind === "user" && e.id === id)?.time ?? -1) : -1);

/** The copy whose working folder a merged chat has: the only one that changed it since the base; of two that did, or
 *  without a base, the one named at the later clear, then one that has a name, then the same one for both tabs (a tab that
 *  took its own would write over the other's, and that one over it, for ever). `old`: theirs, if it has one. `later`: the
 *  copy known to have been named last (thread-store.ts, byTime), named back to the base's too: it has it at one clear. */
function folderSide(M: Record<string, unknown>, T: Record<string, unknown>, B: Record<string, unknown> | undefined, entries: Entry[], old: boolean, later?: "mine" | "theirs"): Record<string, unknown> {
  const has = (x: Record<string, unknown>) => FOLDER.some((k) => x[k] !== undefined);
  const changed = (x: Record<string, unknown>) => FOLDER.some((k) => !same(x[k], B?.[k]));
  if (!changed(M) && later !== "mine") return T;
  if (!changed(T) && later !== "theirs") return M;
  if (old && !later) return B ? M : has(T) ? T : M;
  const rank = (x: Record<string, unknown>) => [clearAt(entries, x.omFolderAt), String(x.omFolderAt ?? ""), ...(later ? [] : [x.omFolder ? 1 : 0, canon(FOLDER.map((k) => x[k] ?? null))])];
  return (cmp(rank(M), rank(T)) || (later === "mine" ? 1 : -1)) > 0 ? M : T;
}
type Back = { at: string; paths: string[] };
/** The files of older folders the person opened again since a clear: of the later one, in either copy (a file is only ever
 *  added there). All of them, in an order that is the same for both tabs (a limit here would drop what the other tab then
 *  puts back; the page keeps its own to 200). */
function backOf(m: unknown, t: unknown, entries: Entry[]): Back | undefined {
  const of = (x: unknown) => { const b = x as Back | undefined; return b && typeof b.at === "string" && Array.isArray(b.paths) ? b : undefined; };
  const a = of(t), b = of(m);
  if (!a || !b) return a ?? b;
  if (a.at !== b.at) return cmp([clearAt(entries, b.at), b.at], [clearAt(entries, a.at), a.at]) > 0 ? b : a;
  const at = a.at, all = new Set([...a.paths, ...b.paths]), whole = [a, b].filter((x) => new Set(x.paths).size === all.size);
  if (whole.length) return whole.length === 2 ? either(b, a) : whole[0];
  const by = (x: string) => JSON.stringify(x);
  return { at, paths: [...all].sort((x, y) => (by(x) < by(y) ? -1 : 1)) };
}

const turnTimes = (entries: Entry[]) => new Map(entries.map((e) => (e.kind === "turn" ? [e.turn_id, e.started || 0] : ["", 0])));
/** Which of two copies of an artifact an agent wrote last, by the turns and the events that wrote them: above 0, x; 0, not
 *  known (one the person opened or changed, or from before events were numbered). A tab that reads the agent's log again
 *  writes an old one anew, so when it did says nothing. */
export function writtenLast(entries: Entry[]): (x: Artifact | undefined, y: Artifact | undefined) => number {
  let at: Map<string, number> | undefined;
  return (x, y) => {
    if (x?.seq === undefined || y?.seq === undefined) return 0;
    const a = (at ??= turnTimes(entries)).get(x.turn_id), b = at.get(y.turn_id);
    return a === undefined || b === undefined ? 0 : cmp([a, x.turn_id, x.seq], [b, y.turn_id, y.seq]);
  };
}

/** Every folder either copy has named, but the one the merged chat has now: each is one the agent isn't told of after a
 *  clear, whichever copy named it. As they are when both copies say the same; else in an order that is the same for both tabs. */
function oldOf(M: Record<string, unknown>, T: Record<string, unknown>, now: unknown): string[] | undefined {
  if (same(M.omOld, T.omOld) && M.omFolder === T.omFolder) return T.omOld as string[] | undefined;
  const all = new Set([T, M].flatMap((x) => [...(Array.isArray(x.omOld) ? x.omOld : []), x.omFolder]).filter((f): f is string => typeof f === "string" && f !== "" && f !== now));
  const by = (x: string) => JSON.stringify(x);
  return [...all].sort((x, y) => (by(x) < by(y) ? -1 : 1));
}

/** One chat from two copies of it: `mine` (this tab's), `theirs` (the store's, or another tab's), and `base`, the copy
 *  this tab last read or wrote (undefined: none). A new object; the inputs are unchanged, but the result shares their
 *  parts. `old`: `mine` is a copy from elsewhere (a page before this one, a tab gone): of a field nothing ranks, theirs.
 *  `folder`: whose working folder was named last, if that is known (folderSide). */
export function mergeThread(base: Thread | undefined, mine: Thread, theirs: Thread, old = false, folder?: "mine" | "theirs"): Thread {
  // (what a tool was given and isn't kept: a copy written by an earlier page may still have it)
  mine = withoutWithheld(mine); theirs = withoutWithheld(theirs);
  const out: Record<string, unknown> = { id: mine.id };
  const M = mine as unknown as Record<string, unknown>, T = theirs as unknown as Record<string, unknown>, B = base as unknown as Record<string, unknown> | undefined;
  const keys = [...new Set([...Object.keys(T), ...Object.keys(M), ...(B ? Object.keys(B) : [])])];
  // (a message the person removed before it went is gone from both, unless one copy says it went)
  const removed = new Set([...(theirs.removed ?? []), ...(mine.removed ?? [])]);
  const entries = mergeEntries(mine.entries, theirs.entries, removed.size ? (e) => e.kind === "user" && e.mode === "queued" && removed.has(e.id) : undefined);
  const cleared = entries.findLast((e) => e.kind === "user" && e.marker === "context-cleared") as UserEntry | undefined;
  // (a clone's summary (openModel.preamble) goes when the context is cleared: never brought back by the copy that hadn't
  //  been, nor its going taken for a change of model over the other copy's)
  const field = (x: Record<string, unknown> | undefined, k: string) => {
    const v = x?.[k];
    if (k !== "openModel" || !cleared || !v || (v as { preamble?: string }).preamble === undefined) return v;
    const { preamble: _gone, ...rest } = v as { preamble?: string };
    return rest;
  };
  for (const k of keys) {
    if (OWN.has(k) || FOLDER.includes(k)) continue;
    const m = field(M, k), t = field(T, k), b = field(B, k), mc = !B || !same(m, b), tc = !B || !same(t, b);
    const v = mc && tc ? (old ? (B ? m : t !== undefined ? t : m) : either(m, t)) : mc ? m : t;
    if (v !== undefined) out[k] = v;
  }
  // (a title the person gave wins over one the page made of the chat's messages, whichever came last; where the page made
  //  both, it's the one all the messages together give, in their order here: the same for either tab)
  const [mn, tn] = [mine, theirs].map((t) => (t.named ? 2 : isNamed(t) ? 1 : 0));
  let made: string | undefined;
  if (mn || tn) {
    if (mn !== tn) out.title = (mn > tn ? mine : theirs).title;
    if (mine.named || theirs.named) out.named = true;
    // (what an older page's name for it left of the page's own: never taken for the title's mark)
    else made = mn > tn ? mine.made : tn > mn ? theirs.made : (either(mine.made, theirs.made) as string | undefined);
    if (made === out.title) made = undefined;
  } else {
    const all: Thread = { ...theirs, entries };
    titled(all, titleOf(all));
    out.title = all.title; made = all.made;
  }
  if (made !== undefined) out.made = made;
  const side = folderSide(M, T, B, entries, old, folder);
  for (const k of FOLDER) if (side[k] !== undefined) out[k] = side[k];
  const before = oldOf(M, T, out.omFolder);
  if (before) out.omOld = before;
  const back = backOf(M.omBack, T.omBack, entries);
  if (back) out.omBack = back;
  // Messages from both tabs survive a merge, and so do the writers whose permission they need.
  if (mine.omWriters || theirs.omWriters) {
    const writers = new Set([...(mine.omWriters ?? []), ...(theirs.omWriters ?? [])]);
    // A copy from before writers were recorded can contribute messages to a newer chat.
    for (const side of [mine, theirs]) if (!side.omWriters?.length && side.entries.some((e) => e.kind === "user" && e.mode !== "note")) writers.add("?");
    // Account deletion replaces a known writer with "?". A stale tab must not restore that identity.
    for (const side of [mine.omWriters, theirs.omWriters]) if (side?.includes("?")) {
      for (const w of base?.omWriters ?? []) if (!side.includes(w)) writers.delete(w);
    }
    out.omWriters = [...writers].sort();
  }
  if (removed.size) out.removed = removed.size === theirs.removed?.length ? theirs.removed : [...removed].sort();
  out.entries = entries;
  const runs = runsOf(theirs);
  for (const [k, r] of runsOf(mine)) { const o = runs.get(k); runs.set(k, o ? mergeRun(r, o) : r); }
  putRuns(out, runs);
  // (an artifact changed in both: the one of the later turn, then of the later event of it)
  const turnAt = turnTimes(entries);
  out.artifacts = mergeList3<Artifact>(base?.artifacts, mine.artifacts ?? [], theirs.artifacts ?? [], (a) => a.id, (x, y) => cmp([turnAt.get(x.turn_id) ?? -1, x.turn_id, x.seq ?? 0], [turnAt.get(y.turn_id) ?? -1, y.turn_id, y.seq ?? 0]), old);
  if (mine.closed || theirs.closed) out.closed = mergeList3<string>(base?.closed, mine.closed ?? [], theirs.closed ?? [], (x) => x, undefined, old);
  out.applied_seq = Math.max(mine.applied_seq || 0, theirs.applied_seq || 0);
  // (the messages waiting: those either copy has waiting that the merge has neither sent nor marked not sent; one sent
  //  while a turn ran (`ahead`) before the rest, the last first)
  const waits = new Map(entries.flatMap((e, i) => (e.kind === "user" && e.mode === "queued" && !e.unsent ? [[e.id, [-(e.ahead ?? 0), i]] as const] : [])));
  const queue = [...new Set([...(theirs.queue ?? []), ...(mine.queue ?? [])])].filter((x) => waits.has(x));
  if (queue.length) out.queue = same(queue, theirs.queue) && same(mine.queue, theirs.queue) ? theirs.queue : queue.sort((a, b) => cmp(waits.get(a)!, waits.get(b)!));
  // (a real agent was in it: never unsaid)
  if ((M.agent as boolean | undefined) || (T.agent as boolean | undefined)) out.agent = true;
  // (the Turns view's state (reader-model.ts): the newest watermark; opened, unread marks and stars by item, three ways,
  //  so a read mark made in either copy is never lost)
  const reader = mergeReader(base?.reader, mine.reader, theirs.reader);
  if (reader) out.reader = old ? reader : either(mergeReader(base?.reader, theirs.reader, mine.reader), reader);
  // (in theirs' key order, then mine's: the same JSON as theirs when nothing came from mine)
  const ordered: Record<string, unknown> = {};
  for (const k of keys) if (out[k] !== undefined) ordered[k] = out[k];
  for (const k of Object.keys(out)) if (!(k in ordered) && out[k] !== undefined) ordered[k] = out[k];
  return ordered as unknown as Thread;
}
