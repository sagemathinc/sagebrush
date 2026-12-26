// A history's versions from its logs (tt-logs.ts, design/timetravel-logs.md): patchflow's envelopes, given to it so that every
// browser shows the same versions; the step for a file changed outside; and two edits at once merged. Pure code: the
// document's codec is the caller's (notebook/history.js notebookCodec: with merge3).
//
// Order is patchflow's own: a version names those it was made on, and its id is later than each it has seen. No clock is
// compared with another's; the time shown is `wall`, the clock of the browser that made it.
//
// Lines: "e <id>" an envelope; "v <id>" the whole document at that version, now and then, so that what is lost before it
// costs only what is lost; "f <sha256> <versions>" the file with these bytes is the document at these versions.
import { Session, MemoryPatchStore, decodePatchId, type PatchEnvelope as Env, type DocCodec as Codec, type Document as Doc } from "patchflow";
import { canon, sha256, type Line } from "./tt-logs";

export type Mark = { sha: string; at: string[] };
type Value = { time: string; records: object[] };

/** What names a record, in a notebook (type, id) and in a board (type, page, id). */
const KEYS = ["type", "page", "id"];
const PATCH_ID = /^[0-9a-z]{11}_[A-Za-z0-9_-]{1,64}$/;
const isIds = (x: unknown): x is string[] => Array.isArray(x) && x.every((t) => typeof t === "string" && PATCH_ID.test(t));
export const envLine = (e: Env): Line => ({ id: `e ${e.time}`, at: JSON.parse(JSON.stringify(e)) });
export const markLine = (m: Mark): Line => ({ id: `f ${m.sha} ${[...m.at].sort().join(" ")}`, at: { sha: m.sha, at: [...m.at].sort() } });
const valueLine = (v: Value): Line => ({ id: `v ${v.time}`, at: v });

const recordsOf = (codec: Codec, d: Doc): object[] => codec.toString(d).split("\n").filter((l) => l !== "").map((l) => JSON.parse(l));
const docOf = (records: object[], codec: Codec) => codec.fromString(records.map((r) => JSON.stringify(r)).join("\n"));
/** What a document's records say, whatever their order and their keys'. */
const saying = (codec: Codec, d: Doc) => JSON.stringify(recordsOf(codec, d).map(canon).sort());

export type History = {
  /** what patchflow is given, in order: every version whose document is known */
  envs: Env[];
  marks: Mark[];
  /** versions whose document can't be known: one they were made on is lost */
  aside: string[];
  /** false: something is missing (`aside`, or a version whose own steps before it are lost). What is shown is right; but
   *  edits are never merged by such a history */
  whole: boolean;
};
/** A history from its logs' lines: the same from the same lines, whatever their order. */
export function historyOf(lines: Iterable<Line>, codec: Codec): History {
  const all = new Map<string, Env>(), values = new Map<string, Value>(), marks: Mark[] = [];
  for (const { id, at } of lines) {
    const x = at as any;
    if (id.startsWith("e ")) { if (PATCH_ID.test(x?.time) && id === "e " + x.time && isIds(x.parents ?? [])) all.set(x.time, x); }
    else if (id.startsWith("v ")) { if (Array.isArray(x?.records) && id === "v " + x.time) values.set(x.time, x); }
    else if (id.startsWith("f ")) { if (typeof x?.sha === "string" && isIds(x.at)) marks.push(x); }
  }
  const envs: Env[] = [], aside: string[] = [], known = new Set<string>(), heads = new Set<string>();
  let gap = false;
  // (by their ids, which are later than those they were made on)
  for (const time of [...all.keys()].sort()) {
    const e = all.get(time)!, parents = e.parents ?? [], on = e.mergeParent ? [...parents, e.mergeParent] : parents;
    let use: Env = { ...e, parents };
    if (!on.every((p) => known.has(p))) {
      const v = values.get(time);
      if (!v) { aside.push(time); continue; }
      // (its document is written down: a version by itself, after every one known before it. One of those may have been made
      //  at the same time, not before it: it is in the list all the same, and nothing is merged by such a history)
      const { patch: _p, mergeParent: _m, mergePatch: _q, ...rest } = e;
      use = { ...rest, parents: [...heads].sort(), isSnapshot: true, snapshot: codec.toString(docOf(v.records, codec)) };
      gap = true;
    }
    envs.push(use);
    known.add(time);
    for (const p of use.parents!) heads.delete(p);
    heads.add(time);
  }
  marks.sort((a, b) => (canon(a) < canon(b) ? -1 : 1));
  return { envs, marks, aside, whole: !gap && !aside.length };
}

/** A history open in patchflow. */
export async function openHistory(h: Pick<History, "envs">, codec: Codec, o: { clientId?: string; clock?: () => number } = {}): Promise<Session> {
  const s = new Session({ codec, patchStore: new MemoryPatchStore(h.envs.map((e) => ({ ...e }))), ...o });
  await s.init();
  return s;
}
/** The document the versions `at` make together, or null if it can't be known exactly. */
export function valueAt(s: Session, at: string[]): Doc | null {
  try {
    for (const t of at) s.getPatch(t);
    return at.length ? ((s as any).graph.exactValueOfSet([...at].sort()) ?? null) : null;
  } catch { return null; }
}

/** The versions the file with these bytes is, if a browser said so: the latest of them. */
export function versionsOf(h: History, sha: string): string[] | null {
  const l = h.marks.filter((m) => m.sha === sha && m.at.every((t) => h.envs.some((e) => e.time === t)));
  return l.map((m) => m.at).sort((a, b) => ((a.at(-1) ?? "") < (b.at(-1) ?? "") ? 1 : -1))[0] ?? null;
}
/** The step that takes a history to `next`, or null if that is what it says already: a file's first version, what another
 *  program made of it (`outside`), or two edits made one (`merged`). `h` is the history as it is in the drive, without what
 *  only this browser has, and the step's id is that of what it says: every browser that sees the same file after the same
 *  versions makes the same step, and it's in the history once. `wall`: the file's own time. */
export async function stepTo(h: Pick<History, "envs">, next: Doc, codec: Codec, wall: number, meta: { outside: true } | { merged: true }): Promise<Env | null> {
  const s0 = await openHistory(h, codec), heads = [...s0.getHeads()].sort(), now = valueAt(s0, heads);
  s0.close();
  const same = now ? now.isEqual(next) : !heads.length && next.isEqual(codec.fromString(""));
  if (same && heads.length < 2) return null;
  // (two versions that together are the file: nothing to say, unless they're to be made one)
  if (same && !("merged" in meta)) return null;
  const id = await sha256(canon([heads, saying(codec, next), meta]));
  const s = await openHistory(h, codec, { clientId: "file-" + id.slice(0, 32), clock: () => 1 });
  try {
    const env = JSON.parse(JSON.stringify(s.commit(next, { meta }))) as Env;
    return { ...env, wall };
  } finally { s.close(); }
}

/** Two edits at once, merged by patchflow: `h` has both, `mine` and `theirs` the versions each file is, `base` those both
 *  were made from. `steps`: the versions that say so, to be kept with the others: each side one version first, where it is
 *  several, so that what is merged is what the two files say; then the two, one. `both`: the records each changed, and not to
 *  the same (a cell's text: both texts are in the result; another field: the later step's), for the person to be told of.
 *  Null: the history doesn't have all of it, or not the versions both were made from, so it says nothing for sure, and both
 *  files are kept. */
export async function mergeEdits(h: History, base: string[], mine: string[], theirs: string[], codec: Codec): Promise<{ doc: Doc; both: object[]; steps: Env[] } | null> {
  if (!h.whole || !base.length || !mine.length || !theirs.length) return null;
  const steps: Env[] = [], all = () => ({ ...h, envs: [...h.envs, ...steps] });
  const one = async (at: string[]): Promise<string[] | null> => {
    const part = await upTo(all(), at, codec), s = await openHistory(part, codec), heads = headsOf(s, at), doc = valueAt(s, heads);
    s.close();
    if (heads.length < 2) return doc && heads;
    const e = doc && (await stepTo(part, doc, codec, Math.max(...heads.map((t) => shownMs(part.envs.find((x) => x.time === t)!))), { merged: true }));
    if (!e) return null;
    if (!h.envs.some((x) => x.time === e.time) && !steps.some((x) => x.time === e.time)) steps.push(e);
    return [e.time];
  };
  const m1 = await one(mine), t1 = m1 && (await one(theirs)), r1 = t1 && (await one([...m1!, ...t1]));
  if (!m1 || !t1 || !r1) return null;
  const s = await openHistory(all(), codec);
  try {
    // (both made from it: two histories put together may share nothing, and merged they'd have everything twice)
    for (const side of [m1, t1]) { const u = under(s, side); if (!base.every((x) => u.has(x))) return null; }
    const [b, m, t, doc] = [headsOf(s, base), m1, t1, r1].map((x) => valueAt(s, x));
    if (!b || !m || !t || !doc) return null;
    const by = (d: Doc) => new Map(recordsOf(codec, d).map((r: any) => [canon(KEYS.map((k) => r[k] ?? null)), r]));
    const [B, M, T] = [b, m, t].map(by), both: object[] = [];
    for (const [k, r] of new Map([...M, ...T, ...B])) {
      const [x, y, z] = [B, M, T].map((q) => (q.has(k) ? canon(q.get(k)) : ""));
      if (x !== y && x !== z && y !== z) both.push(Object.fromEntries(KEYS.filter((q) => (r as any)[q] !== undefined).map((q) => [q, (r as any)[q]])));
    }
    return { doc, both, steps };
  } finally { s.close(); }
}
/** Of these versions, those no other of them was made on. */
export function headsOf(s: Session, at: string[]): string[] {
  const below = under(s, at.flatMap((t) => s.getPatch(t).parents ?? []));
  return at.filter((t) => !below.has(t)).sort();
}
/** The history as it was at these versions: them, and all they were made on. */
export async function upTo(h: History, at: string[], codec: Codec): Promise<History> {
  const s = await openHistory(h, codec), u = under(s, at);
  s.close();
  return { ...h, envs: h.envs.filter((e) => u.has(e.time)) };
}
/** These versions and all they were made on. */
function under(s: Session, at: string[]): Set<string> {
  const seen = new Set<string>(), todo = [...at];
  while (todo.length) { const t = todo.pop()!; if (seen.has(t)) continue; seen.add(t); try { todo.push(...(s.getPatch(t).parents ?? [])); } catch {} }
  return seen;
}

export const VALUES = { every: 256 * 1024, times: 4 };
/** The lines `envs` are sent as. Now and then the whole document at one goes with it: with the log's first, and whenever
 *  the steps since are `every` long and `times` the document (`since`: how long they are already). */
export async function linesFor(h: History, envs: Env[], codec: Codec, since: number | null): Promise<{ lines: Line[]; since: number | null }> {
  const lines: Line[] = [];
  let s: Session | null = null, least = VALUES.every;
  try {
    for (const e of [...envs].sort((a, b) => (a.time < b.time ? -1 : 1))) {
      const l = envLine(e);
      lines.push(l);
      since = since === null ? null : since + JSON.stringify(l.at).length;
      // (a first version says the whole document itself)
      if (!(e.parents ?? []).length) { since = 0; continue; }
      if (since !== null && since < least) continue;
      s ??= await openHistory(h, codec);
      const v = valueAt(s, [e.time]);
      if (!v) continue;
      const records = recordsOf(codec, v), size = JSON.stringify(records).length;
      if (since !== null && since < size * VALUES.times) { least = size * VALUES.times; continue; }
      lines.push(valueLine({ time: e.time, records }));
      since = 0; least = VALUES.every;
    }
  } finally { s?.close(); }
  return { lines, since };
}
/** The time to show for a version: its maker's clock. */
export const shownMs = (e: Env): number => (typeof e.wall === "number" && e.wall > 0 ? e.wall : decodePatchId(e.time).timeMs);
