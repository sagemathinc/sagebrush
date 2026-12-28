// A history's versions from its logs (tt-logs.ts, design/timetravel-logs.md): patchflow's envelopes, given to it so that every
// browser shows the same versions; the step for a file changed outside; and two edits at once merged. Pure code: the
// document's codec is the caller's (notebook/history.js notebookCodec, tt-board.ts boardCodec). What it says of merging texts
// isn't used: every history here is merged by lines (tt-records.ts byLines), whichever codec is given.
//
// Order is patchflow's own: a version names those it was made on, and its id is later than each it has seen. No clock is
// compared with another's; the time shown is `wall`, the clock of the browser that made it.
//
// Lines: "e <id>" an envelope; "v <id>" the whole document at that version, now and then, so that what is lost before it
// costs only what is lost; "f <sha256> <versions>" the file with these bytes is the document at these versions. A line that is
// none of these, another app's or one that can't be read, may say anything: the history is shown without it, and isn't whole.
//
// A version has the hash of its document. One whose document comes out otherwise is as good as lost: it isn't shown, nor what
// was made on it, until the whole document is written down, and nothing is merged by such a history.
import { Session, MemoryPatchStore, PatchGraph, sameHashFormat, decodePatchId, type PatchEnvelope as Env, type Document as Doc } from "patchflow";
import { canon, sha256, type Line, type Read } from "./tt-logs";
import { mergeLines } from "./tt-lines";
import { byLines, byKey, docOf, recordsOf, textsOf, KEYS, type Codec } from "./tt-records";

export type Mark = { sha: string; at: string[] };
type Value = { time: string; records: object[] };

// (an autosave's version is named by the save: its id has dots, web/notebook/history.js classicEnvelope)
const PATCH_ID = /^[0-9a-z]{11}_[A-Za-z0-9._-]{1,128}$/;
// (the last time a date can have)
const LAST_MS = 8.64e15, LAST = LAST_MS.toString(36).padStart(11, "0");
const isTime = (t: unknown): t is string => typeof t === "string" && PATCH_ID.test(t) && t.slice(0, 11) <= LAST;
const isIds = (x: unknown): x is string[] => Array.isArray(x) && x.every(isTime);
export const envLine = (e: Env): Line => ({ id: `e ${e.time}`, at: JSON.parse(JSON.stringify(e)) });
export const markLine = (m: Mark): Line => ({ id: `f ${m.sha} ${[...m.at].sort().join(" ")}`, at: { sha: m.sha, at: [...m.at].sort() } });
const valueLine = (v: Value): Line => ({ id: `v ${v.time}`, at: v });

/** What a document's records say, whatever their order and their keys'. */
const saying = (codec: Codec, d: Doc) => JSON.stringify(recordsOf(codec, d).map(canon).sort());

export type History = {
  /** what patchflow is given, in order: every version whose document is known */
  envs: Env[];
  marks: Mark[];
  /** versions whose document can't be known: they, or one they were made on, are lost or changed */
  aside: string[];
  /** false: something is missing (`aside`, or a version whose own steps before it are lost), or something is there that this
   *  app can't read or doesn't know. What is shown is right; but edits are never merged by such a history */
  whole: boolean;
  /** something is there that this app doesn't know: a newer app's. A file that isn't what this history says may be explained
   *  by it, so no step from outside is made either */
  strange: boolean;
};
/** The documents of versions given in order, as their makers made them, and whether each is what its maker saw. */
class Values {
  private graph: PatchGraph;
  private waiting: Env[] = [];
  private known = new Map<string, Doc>();
  private form?: string;
  constructor(private readonly codec: Codec) {
    // (without a rule for merging: each version on one other still has its document)
    this.graph = new PatchGraph({ codec: codec.merge3 ? byLines(codec) : { ...codec, merge3() { throw new Error("no rule for merging"); } } });
  }
  /** (the last ones are at hand: one after another needs no graph) */
  private of(at: string[]): Doc | undefined {
    if (!at.length) return this.codec.fromString("");
    const d = at.length === 1 ? this.known.get(at[0]) : undefined;
    if (d) return d;
    this.graph.add(this.waiting.splice(0));
    return this.graph.exactValueOf(at);
  }
  add(e: Env, d: Doc | undefined) {
    this.waiting.push(e);
    if (d) this.known.set(e.time, d);
    if (this.known.size > 32) this.known.delete(this.known.keys().next().value!);
  }
  /** `e`'s document on those before it; null if it isn't the one its maker saw, or can't be made. */
  value(e: Env, part = false): { doc?: Doc } | null {
    const parents = e.parents ?? [];
    // (several merged, by how they came apart, which isn't here: only a hash says that it came out the same)
    if (part && parents.length > 1 && !e.mergeParent && !e.isSnapshot && (!e.hash || !this.knows(e))) return null;
    // (merged by an old patchflow, which said nothing of what came out)
    if (parents.length > 1 && !e.mergeParent && !e.hash && !e.inexact && !e.isSnapshot) return {};
    try {
      let doc: Doc | undefined;
      if (e.isSnapshot && e.snapshot != null) doc = this.codec.fromString(e.snapshot);
      else {
        const one = e.mergeParent && e.mergePatch != null ? this.of([e.mergeParent]) : undefined;
        doc = one ? this.codec.applyPatch(one, e.mergePatch) : this.of(parents);
        if (doc && e.patch != null) doc = this.codec.applyPatch(doc, e.patch);
      }
      return doc && this.fits(e, doc) ? { doc } : null;
    } catch { return null; }
  }
  /** Whether `doc` can be what `e`'s maker saw: false if the hash says otherwise. */
  fits(e: Env, doc: Doc): boolean {
    return !e.hash || !this.knows(e) || e.hash === this.graph.hashOf(doc);
  }
  /** Whether its hash, if it has one, is of a kind this app knows. */
  knows(e: Env): boolean {
    return !e.hash || sameHashFormat(e.hash, (this.form ??= this.graph.hashOf(this.codec.fromString(""))));
  }
}
export const isEnv = (x: any): x is Env => isTime(x?.time) && isIds(x.parents ?? []) && (x.hash == null || typeof x.hash === "string") && (x.mergeParent == null || (x.parents ?? []).includes(x.mergeParent));
/** A history from its logs' lines: the same from the same lines, whatever their order. `from`: the logs as they were read
 *  (what couldn't be read of them counts), or the lines this browser keeps. */
/** …`roots`: versions with their whole documents (rootOf), for the rest was made on them and what is before them isn't here:
 *  this is a part of a history then. They're among `envs`. */
export function historyOf(from: Iterable<Line> | Pick<Read, "lines" | "damaged" | "unread">, codec: Codec, roots: readonly Env[] = []): History {
  const all = new Map<string, Env>(), values = new Map<string, Value>(), marks: Mark[] = [], logs = "damaged" in from ? from : null;
  let gap = !!logs?.damaged.length, strange = !!logs?.unread.length;
  for (const { id, at } of logs ? logs.lines.values() : (from as Iterable<Line>)) {
    const x = at as any;
    if (isEnv(x) && id === "e " + x.time) all.set(x.time, x);
    else if (Array.isArray(x?.records) && isTime(x.time) && id === "v " + x.time) values.set(x.time, x);
    else if (typeof x?.sha === "string" && isIds(x.at) && x.at.length && id === markLine(x).id) marks.push({ sha: x.sha, at: [...x.at].sort() });
    else strange = true;
  }
  const envs: Env[] = [], aside: string[] = [], known = new Set<string>(), heads = new Set<string>(), docs = new Values(codec);
  // (by their ids, which are later than those they were made on)
  const given = new Set(roots.map((e) => e.time));
  for (const e of roots) all.set(e.time, e);
  for (const time of [...all.keys()].sort()) {
    const e = all.get(time)!, parents = e.parents ?? [];
    // (whether its document is known or not)
    if (!docs.knows(e)) strange = true;
    let use: Env = { ...e, parents }, is = parents.every((p) => known.has(p)) ? docs.value(use, given.size > 0) : null;
    if (!is) {
      const v = values.get(time);
      let doc: Doc | undefined;
      try { doc = v && docOf(v.records, codec); } catch {}
      if (!doc || !docs.fits(e, doc)) { aside.push(time); continue; }
      // (its document is written down: a version by itself, after every one known before it. One of those may have been made
      //  at the same time, not before it: it is in the list all the same, and nothing is merged by such a history)
      const { patch: _p, mergeParent: _m, mergePatch: _q, ...rest } = e;
      use = { ...rest, parents: [...heads].sort(), isSnapshot: true, snapshot: codec.toString(doc) };
      is = { doc };
      gap = true;
    }
    docs.add(use, is.doc);
    envs.push(use);
    known.add(time);
    for (const p of use.parents!) heads.delete(p);
    heads.add(time);
  }
  // (something is said of a version that isn't here)
  if ([...values.keys(), ...marks.flatMap((m) => m.at)].some((t) => !known.has(t))) gap = true;
  marks.sort((a, b) => (canon(a) < canon(b) ? -1 : 1));
  return { envs, marks, aside, whole: !gap && !strange && !aside.length, strange };
}

/** A version as one that others are made on: with its whole document, and none before it. */
export function rootOf(e: Env, doc: Doc, codec: Codec): Env {
  return { ...bare(e), parents: [], isSnapshot: true, snapshot: codec.toString(doc) };
}
/** …without its steps: what is known of it but for its document. */
export function bare(e: Env): Env { const { patch: _p, mergeParent: _m, mergePatch: _q, isSnapshot: _i, snapshot: _s, ...rest } = e; return rest as Env; }

/** A history open in patchflow. */
export async function openHistory(h: Pick<History, "envs">, codec: Codec, o: { clientId?: string; clock?: () => number } = {}): Promise<Session> {
  const s = new Session({ codec: byLines(codec), patchStore: new MemoryPatchStore(h.envs.map((e) => ({ ...e }))), ...o });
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

/** The versions the file with these bytes is, if a browser said so: the latest of them. (Said of one version, and then of it
 *  and another made at the same time: both.) */
export function versionsOf(h: History, sha: string): string[] | null {
  const l = h.marks.filter((m) => m.sha === sha && m.at.every((t) => h.envs.some((e) => e.time === t))).map((m) => m.at);
  const cmp = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);
  return l.sort((a, b) => cmp(a.at(-1)!, b.at(-1)!) || b.length - a.length || cmp(a.join(" "), b.join(" ")))[0] ?? null;
}
/** The step that takes a history to `next`, or null if that is what it says already: a file's first version, what another
 *  program made of it (`outside`), or two edits made one (`merged`). `h` is the history as it is in the drive, without what
 *  only this browser has, and the step's id is that of what it says: every browser that sees the same file after the same
 *  versions makes the same step, and it's in the history once. `wall`: the file's own time. Null too for a history with
 *  something this app doesn't know: that may be the step. */
export async function stepTo(h: Pick<History, "envs"> & { strange?: boolean }, next: Doc, codec: Codec, wall: number, meta: { outside: true } | { merged: true }): Promise<Env | null> {
  if (h.strange) return null;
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

/** A file of a history: the versions it is, and the document it says. */
export type Side = { at: string[]; doc: Doc };
/** Two edits at once, merged from the versions both were made on: `h` has both files, `mine` and `theirs`; `base`, the
 *  versions they were before. Records (cells) that one side changed are that side's, by the document's rule. A text both
 *  changed is merged by its lines, where the changes are apart (tt-lines.ts).
 *  `steps`: the versions that say so, to be kept with the others: each side one version first, where it is several; then the
 *  two, one. None where one file has all of the other's versions already. `both`: the records each changed, and not to the same,
 *  and those that are neither side's now, for the person to be told of.
 *  Null: both files are kept. One of them isn't what its versions say; the history doesn't have all of it, or not the versions
 *  both were made from; both changed one text in one place; or this kind of document has no rule for merging, or one that
 *  can't merge these. */
export async function mergeEdits(h: History, base: string[], mine: Side, theirs: Side, codec: Codec): Promise<{ doc: Doc; both: object[]; steps: Env[] } | null> {
  if (!codec.merge3 || !h.whole || !base.length || !mine.at.length || !theirs.at.length) return null;
  const here = new Set(h.envs.map((e) => e.time));
  if (![...base, ...mine.at, ...theirs.at].every((t) => here.has(t))) return null;
  const s = await openHistory(h, codec);
  try {
    const sides = [mine, theirs].map((x) => ({ doc: x.doc, at: headsOf(s, x.at), all: under(s, x.at) })), [m, t] = sides;
    if (!sides.every((x) => valueAt(s, x.at)?.isEqual(x.doc))) return null;
    // (one of them was made from the other's versions, or both are the same: nothing to merge, nor to say)
    if (m.at.every((v) => t.all.has(v))) return { doc: theirs.doc, both: [], steps: [] };
    if (t.at.every((v) => m.all.has(v))) return { doc: mine.doc, both: [], steps: [] };
    // (both made from it: two histories put together may share nothing, and merged they'd have everything twice)
    if (!base.every((v) => m.all.has(v) && t.all.has(v))) return null;
    const from = valueAt(s, headsOf(s, [...m.all].filter((v) => t.all.has(v))));
    if (!from || codec.refuses?.(from, m.doc, t.doc)) return null;
    // (each side one version, so that what is merged is what the two files say; and in one order, whoever merges)
    const steps: Env[] = [], one: { doc: Doc; at: string }[] = [], ms = (at: string[]) => Math.max(...at.map((v) => shownMs(s.getPatch(v))));
    for (const x of sides) {
      const e = x.at.length > 1 ? await stepTo({ envs: h.envs.filter((e) => x.all.has(e.time)) }, x.doc, codec, ms(x.at), { merged: true }) : null;
      if (e) steps.push(e);
      one.push({ doc: x.doc, at: e?.time ?? x.at[0] });
    }
    one.sort((x, y) => (x.at < y.at ? -1 : 1));
    const got = together(codec, from, one[0].doc, one[1].doc);
    if (!got) return null;
    const all = [...h.envs.filter((e) => m.all.has(e.time) || t.all.has(e.time)), ...steps];
    const e = await stepTo({ envs: all }, got.doc, codec, ms([...m.at, ...t.at]), { merged: true });
    return e && { ...got, steps: [...steps, e] };
  } finally { s.close(); }
}
/** `a` and `b`, both made from `from`, one document; null if both changed one text in one place. */
function together(codec: Codec, from: Doc, a: Doc, b: Doc): { doc: Doc; both: object[] } | null {
  const by = (d: Doc) => byKey(recordsOf(codec, d));
  const [B, M, T] = [from, a, b].map(by), both: object[] = [];
  // (the fields that are text, as the document's kind says; one that doesn't say can't be merged safely)
  const texts = textsOf(from);
  if (!texts) return null;
  // (a text both changed is settled first, and then the same on both sides: nothing is there twice)
  const [M1, T1] = [new Map(M), new Map(T)];
  for (const [k, x] of M) {
    const was = B.get(k), y = T.get(k);
    // (two edges added between the same notes: both will be there, each as it was made)
    if (y && (was || x.type !== "edge")) for (const f of texts) {
      if (typeof x[f] !== "string" || typeof y[f] !== "string" || x[f] === y[f] || x[f] === was?.[f] || y[f] === was?.[f]) continue;
      const text = mergeLines(was?.[f] ?? "", x[f], y[f]);
      if (text === null) return null;
      for (const side of [M1, T1]) side.set(k, { ...side.get(k), [f]: text });
    }
  }
  const [a1, b1] = [M1, T1].map((m) => docOf([...m.values()], codec)), doc = byLines(codec).merge3!(from, a1, b1), D = by(doc);
  // (a record's place among others doesn't count: a note added moves those after it)
  const but = (r: any) => (r ? canon({ ...r, pos: 0 }) : "");
  for (const [k, r] of new Map([...D, ...M, ...T, ...B])) {
    const was = B.get(k), x = M.get(k), y = T.get(k), d = D.get(k);
    const [p, q, z] = [was, x, y].map(but), one = p === q ? z : p === z || q === z ? q : null;
    if (one !== but(d)) both.push(Object.fromEntries(KEYS.filter((f) => r[f] !== undefined).map((f) => [f, r[f]])));
  }
  return { doc, both };
}
/** Of these versions, those no other of them was made on, once each. */
export function headsOf(s: Session, at: string[]): string[] {
  const below = under(s, at.flatMap((t) => s.getPatch(t).parents ?? []));
  return [...new Set(at)].filter((t) => !below.has(t)).sort();
}
/** The history as it was at these versions: them, and all they were made on. */
export function upTo(h: History, at: string[]): History {
  const envs = new Map(h.envs.map((e) => [e.time, e])), u = under({ getPatch: (t) => envs.get(t) }, at);
  return { ...h, envs: h.envs.filter((e) => u.has(e.time)) };
}
/** These versions and all they were made on. */
function under(s: { getPatch(t: string): Env | undefined }, at: string[]): Set<string> {
  const seen = new Set<string>(), todo = [...at];
  while (todo.length) { const t = todo.pop()!; if (!seen.has(t)) { seen.add(t); todo.push(...(s.getPatch(t)?.parents ?? [])); } }
  return seen;
}

export const VALUES = { every: 256 * 1024, times: 4 };
/** The lines `envs` are sent as. Now and then the whole document at one goes with it: with the log's first, and whenever
 *  the steps since are both `every` long and `times` the document, so that these are never more than a quarter of the steps
 *  (`since`: how long they are already). `left`: the ids of those that don't go: what was made on one of them always has its
 *  whole document, without which nobody else could read it. `other`: those of another file, whose
 *  place this one took: what was made on one is a first version. */
export async function linesFor(h: History, envs: Env[], codec: Codec, since: number | null, left: ReadonlySet<string> = new Set(), other: ReadonlySet<string> = new Set()): Promise<{ lines: Line[]; since: number | null }> {
  const lines: Line[] = [];
  let s: Session | null = null, least = VALUES.every;
  try {
    for (const e of [...envs].sort((a, b) => (a.time < b.time ? -1 : 1))) {
      if (e.parents?.some((p) => other.has(p))) {
        s ??= await openHistory(h, codec);
        const v = valueAt(s, [e.time]);
        if (v) {
          const { patch: _p, mergeParent: _m, mergePatch: _q, ...rest } = e;
          lines.push(envLine({ ...rest, parents: e.parents.filter((p) => !other.has(p) && !left.has(p)), isSnapshot: true, snapshot: codec.toString(v) }));
          since = 0; least = VALUES.every;
          continue;
        }
      }
      const l = envLine(e);
      lines.push(l);
      since = since === null ? null : since + JSON.stringify(l.at).length;
      // (a first version says the whole document itself)
      if (!(e.parents ?? []).length) { since = 0; continue; }
      const cut = e.parents!.some((p) => left.has(p));
      if (!cut && since !== null && since < least) continue;
      s ??= await openHistory(h, codec);
      const v = valueAt(s, [e.time]);
      if (!v) continue;
      const records = recordsOf(codec, v), size = JSON.stringify(records).length;
      if (!cut && since !== null && since < size * VALUES.times) { least = size * VALUES.times; continue; }
      lines.push(valueLine({ time: e.time, records }));
      since = 0; least = VALUES.every;
    }
  } finally { s?.close(); }
  return { lines, since };
}
/** The time to show for a version: its maker's clock, if that is a date, or else its id's. */
export const shownMs = (e: Env): number => (typeof e.wall === "number" && e.wall > 0 && e.wall <= LAST_MS ? e.wall : Math.min(decodePatchId(e.time).timeMs, LAST_MS));
