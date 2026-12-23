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
// `theirs` (the stored copy) is the merge's spine: its order, its objects where the two copies are as far on, its key
// order. So a merge that brings nothing new from `mine` gives `theirs` exactly (the same JSON), and two tabs whose
// copies differ only in what can't be ranked (each its own clock's times) stop writing after one round, never taking
// turns overwriting each other.
import type { Artifact, Part, Thread, Turn, UserEntry } from "./events";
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

const partKey = (p: Part, i: number) => {
  const x = p as { kind: string; id?: string; call?: string };
  return x.kind + ":" + (x.id ?? x.call ?? "#" + i);
};
/** How far on a copy of a turn is: finished, then its messages' revisions (a revision starts a message over, often
 *  shorter: "OK" after "long answer" is further on), then the number of its parts, then how much it holds. */
function turnRank(t: Turn): number[] {
  const rev = new Map<string, number>();
  for (const p of t.parts) if (p.kind === "message") rev.set(p.id, Math.max(rev.get(p.id) ?? 0, p.revision || 0));
  let revs = 0;
  for (const r of rev.values()) revs += r;
  return [t.outcome ? 1 : 0, revs, t.parts.length, JSON.stringify(t).length];
}
function furtherTurn(m: Turn, t: Turn): Turn {
  if (m === t) return m;
  const a = turnRank(m), b = turnRank(t);
  // (as far on: theirs)
  let win = t, lose = m;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { if (a[i] > b[i]) { win = m; lose = t; } break; }
  // (a tool call or a card only the other copy has: kept, never dropped with that copy (a copy recovered from only
  //  what changed may lack the calls that didn't))
  const extra = (k: "tools" | "attention") => {
    const w = (win[k] ?? {}) as Record<string, unknown>, l = (lose[k] ?? {}) as Record<string, unknown>;
    const more = Object.entries(l).filter(([id]) => !Object.hasOwn(w, id));
    return more.length ? Object.fromEntries([...Object.entries(w), ...more]) : null;
  };
  const tools = extra("tools"), attention = extra("attention");
  const out = tools || attention ? { ...win, ...(tools ? { tools: tools as Turn["tools"] } : {}), ...(attention ? { attention: attention as Turn["attention"] } : {}) } : win;
  // (a steer drawn inside the turn in one copy only: kept there, where it went in)
  if (!lose.parts.some((p) => p.kind === "steer" && !win.parts.some((q) => q.kind === "steer" && q.id === p.id))) return out;
  const keyed = (ps: Part[]) => ps.map((p, i) => [p, partKey(p, i)] as const);
  const parts = mergeSeq(keyed(win.parts), keyed(lose.parts), (x) => x[1], (w) => w, (x) => x[0].kind === "steer", true).map((x) => x[0]);
  return { ...out, parts };
}
function furtherEntry(m: Entry, t: Entry): Entry {
  if (m.kind === "turn" && t.kind === "turn") return furtherTurn(m, t);
  if (m.kind === "user" && t.kind === "user") return userRank(m) > userRank(t) ? m : t;
  return t;
}

/** The entries of both copies: every message and turn once, in theirs' order with mine's own put in, each copy of one
 *  the further on (as far on: theirs). */
export function mergeEntries(mine: Entry[], theirs: Entry[]): Entry[] {
  return mergeSeq(theirs, mine, entryKey, (t, m) => furtherEntry(m, t));
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** A list merged three ways by key: an item one side took out since `base` is out; one either side put in is in; of an
 *  item both have, mine if it changed since `base`, else theirs. Without a base, the union. Theirs' order. */
export function mergeList3<T>(base: T[] | undefined, mine: T[], theirs: T[], key: (x: T) => string): T[] {
  const b = base ? new Map(base.map((x) => [key(x), x])) : null;
  const m = new Set(mine.map(key)), t = new Set(theirs.map(key));
  const pick = (y: T, x: T) => { const bx = b?.get(key(x)); return bx !== undefined && !same(x, bx) ? x : y; };
  const kept = theirs.filter((y) => !(b?.has(key(y)) && !m.has(key(y))));
  return mergeSeq(kept, mine, key, pick, (x) => !(b?.has(key(x)) && !t.has(key(x))));
}

// (merged by their own rules below; every other field of a chat three ways, as a whole)
const OWN = new Set(["id", "entries", "artifacts", "closed", "applied_seq", "agent_seq", "agent_instance", "agent", "reader"]);
// (an open model's working folder (web/agents/om/folder.ts): its name, the clear it was named at, the folders before it
//  and the files of theirs opened again say one thing together, so they come from one copy; the folders the other copy
//  named are put with the ones before it, and the files opened again there since the same clear (backOf))
const FOLDER = ["omFolder", "omFolderAt", "omOld", "omBack"];

/** The copy whose working folder a merged chat has: the only one that changed it since the base; of two that did, the one
 *  named at the later clear, then (named at the same one) mine, as any other field; without a base, theirs if it has one. */
function folderSide(M: Record<string, unknown>, T: Record<string, unknown>, B: Record<string, unknown> | undefined, entries: Entry[]): Record<string, unknown> {
  const changed = (x: Record<string, unknown>) => FOLDER.some((k) => !same(x[k], B?.[k]));
  if (!changed(M)) return T;
  if (!changed(T)) return M;
  const at = (x: Record<string, unknown>) => (x.omFolderAt ? entries.findIndex((e) => e.kind === "user" && e.id === x.omFolderAt) : -1);
  const m = at(M), t = at(T);
  return m !== t ? (m > t ? M : T) : B ? M : T;
}
type Back = { at: string; paths: string[] };
/** The files of older folders the person opened again since the chat's last clear, in either copy (a file is only ever
 *  added there); undefined when neither has any: then what `folderSide` chose. */
function backOf(m: unknown, t: unknown, at: string): Back | undefined {
  const of = (x: unknown) => { const b = x as Back | undefined; return b && b.at === at && Array.isArray(b.paths) ? b : null; };
  const a = of(t), b = of(m);
  return a && b ? { at, paths: [...new Set([...a.paths, ...b.paths])].slice(-200) } : a ?? b ?? undefined;
}

/** One chat from two copies of it: `mine` (this tab's), `theirs` (the store's, or another tab's), and `base`, the copy
 *  this tab last read or wrote (undefined: none). A new object; the inputs are unchanged, but the result shares their
 *  parts. */
export function mergeThread(base: Thread | undefined, mine: Thread, theirs: Thread): Thread {
  const out: Record<string, unknown> = { id: mine.id };
  const M = mine as unknown as Record<string, unknown>, T = theirs as unknown as Record<string, unknown>, B = base as unknown as Record<string, unknown> | undefined;
  const keys = [...new Set([...Object.keys(T), ...Object.keys(M), ...(B ? Object.keys(B) : [])])];
  const entries = mergeEntries(mine.entries, theirs.entries);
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
    // (changed here since the base: mine; else theirs (without a base, theirs if it has it))
    const m = field(M, k), t = field(T, k), v = B ? (!same(m, field(B, k)) ? m : t) : t !== undefined ? t : m;
    if (v !== undefined) out[k] = v;
  }
  out.entries = entries;
  const folder = folderSide(M, T, B, out.entries as Entry[]);
  for (const k of FOLDER) if (folder[k] !== undefined) out[k] = folder[k];
  // (every folder either copy has named, but the one it has now: each is one the agent isn't told of after a clear)
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []), named = (v: unknown) => (typeof v === "string" ? [v] : []);
  const old = [...new Set([...strs(T.omOld), ...strs(M.omOld), ...named(T.omFolder), ...named(M.omFolder)])].filter((x) => x !== out.omFolder);
  if (old.length) out.omOld = old;
  const back = backOf(M.omBack, T.omBack, cleared?.id ?? "");
  if (back) out.omBack = back;
  out.artifacts = mergeList3<Artifact>(base?.artifacts, mine.artifacts ?? [], theirs.artifacts ?? [], (a) => a.id);
  if (mine.closed || theirs.closed) out.closed = mergeList3<string>(base?.closed, mine.closed ?? [], theirs.closed ?? [], (x) => x);
  out.applied_seq = Math.max(mine.applied_seq || 0, theirs.applied_seq || 0);
  // (the agent's log cursor: of one run, the further; of two runs, the one this side moved to since the base, else theirs)
  const run = mine.agent_instance === theirs.agent_instance ? mine
    : !theirs.agent_instance ? mine : !mine.agent_instance ? theirs
    : base && mine.agent_instance !== base.agent_instance ? mine : theirs;
  if (run.agent_instance !== undefined) out.agent_instance = run.agent_instance;
  const seq = mine.agent_instance === theirs.agent_instance ? Math.max(mine.agent_seq ?? 0, theirs.agent_seq ?? 0) : run.agent_seq;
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
