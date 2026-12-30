// A history read from its end (tt-snap.ts): the versions since the last snapshot first, and those before it a step at a time,
// each step what lies between two snapshots. Whatever is asked for is right, or isn't known yet: a version is given the
// document its maker saw (its hash says so), or none. A snapshot that can't be used is passed over, and more is read.
//
// Late versions, of a browser that was offline for a month, are read with those after the last snapshot, for no snapshot has
// them. Read back as far as their place in the list, so the versions shown are consecutive. The one an edit was made on
// may be further back: its document is read as needed. The browser that sends such makes a snapshot with them at once (tt-sender.ts).
//
// Pure code, but for the history's files, which it asks for by name.
import type { Session, Document as Doc } from "patchflow";
import { endOf, newId, parseName, readLogs, TooLong, type Budget, type Line } from "./tt-logs";
import { SNAP, between, logsOf, newestFirst, readSnap, sizeOf, snapName, within, writeSnap, type Opened, type Snap } from "./tt-snap";
import { bare, historyOf, isEnv, openHistory, rootOf, valueAt } from "./tt-history";
import { docOf, recordsOf, type Codec } from "./tt-records";
import { parted, type Env } from "./tt-store";

/** What lies between two snapshots: `from` (null: the beginning) and `to` (null: the end). */
type Piece = { from: Snap | null; to: Snap | null; lines: Map<string, Line>; roots: Map<string, Env>; s: Session | null; known: Set<string>; aside: Set<string> | null;
  /** …and some of what was read of it is missing something, whatever else is read */
  gap: boolean };
export type Version = { env: Env; log: string };

const isRun = (e: Env) => !!(e.meta as { journal?: unknown } | undefined)?.journal;
const timeOf = (id: string) => (id.startsWith("e ") ? id.slice(2) : null);

export class Reader {
  /** the pieces read, the last first */
  private readonly pieces: Piece[] = [];
  private readonly who = new Map<string, string>();
  private readonly kinds = new Set<string>();
  private readonly logs = new Map<string, string>();
  private readonly tried = new Set<string>();
  private damaged = false;
  /** something is there that this app doesn't know */
  strange = false;
  /** what was asked for: files, and their (packed) bytes */
  readonly read = { files: 0, bytes: 0 };
  private readonly budget: Budget;
  private constructor(private readonly o: Opened, private readonly codec: Codec, unpacked: number) {
    this.budget = { left: unpacked, counted: new Set() };
  }

  /** The versions since the last snapshot. */
  static async open(o: Opened, codec: Codec, unpacked = Infinity): Promise<Reader> {
    const r = new Reader(o, codec, unpacked);
    r.strange = o.parts.some((p) => !parseName(p.name));
    await r.piece(await r.before(null), null);
    return r;
  }
  private async get(names: string[]) {
    const got = names.length ? await this.o.get(names) : new Map<string, Uint8Array>();
    this.read.files += got.size;
    for (const b of got.values()) this.read.bytes += b.length;
    return got;
  }
  private async readSnapshot(f: Opened["snaps"][number]) {
    try { return await readSnap(f, this.o.parts, (n) => this.get(n), this.budget); }
    catch (e) {
      // A damaged snapshot can be skipped. A changed listing or an exhausted
      // budget applies to the whole history, including the separate texts.
      if (e instanceof TooLong || (e as Error)?.name === "Changed") throw e;
      return null;
    }
  }
  /** The last snapshot that can be used before this one (null: of all), of `most` versions at most; null: none, all is to be
   *  read. */
  private async before(to: Snap | null, most = Infinity, earlierThan?: string): Promise<Snap | null> {
    for (const f of newestFirst(this.o.snaps)) {
      if (f.is.versions > most || (earlierThan && f.is.time >= earlierThan.slice(0, 11)) || this.tried.has(f.name)) continue;
      this.tried.add(f.name);
      const s = await this.readSnapshot(f);
      if (s && (!to || within(s, to)) && this.right(s)) return s;
    }
    return null;
  }
  /** Whether its documents are those of its versions. */
  private right(s: Snap): boolean {
    try {
      if (!s.heads.every((h) => isEnv(h.env))) return false;
      const roots = this.rootsOf(s);
      return historyOf([], this.codec, roots).envs.length === roots.length;
    } catch { return false; }
  }
  private rootsOf(s: Snap | null): Env[] { return (s?.heads ?? []).map((h) => rootOf(h.env as Env, docOf(h.records, this.codec), this.codec)); }
  private late = false;
  private async piece(from: Snap | null, to: Snap | null) {
    for (;;) {
      const p = await this.readPiece(from, to);
      // A version before the cut may be a resend older than recent, or an offline edit.
      // Only the logs at that time can distinguish them and give it its right position.
      const last = from?.heads[0]?.env.time;
      let first: string | undefined;
      for (const [id, l] of p.lines) {
        const t = timeOf(id);
        if (!t || !isEnv(l.at)) continue;
        if (t <= last && (!first || t < first)) first = t;
        // A whole document can be read without its parent. To compare it, we must still
        // know whether the parent is a notebook run whose preceding edit we need.
        const parent = l.at.parents?.length === 1 ? l.at.parents[0] : undefined;
        if (parent && parent <= last && !p.roots.has(parent) && !p.lines.has(`e ${parent}`) && (!first || parent < first)) first = parent;
      }
      if (!from || !first) { this.pieces.push(p); return; }
      this.late = true;
      from = await this.before(from, Infinity, first);
    }
  }
  private async readPiece(from: Snap | null, to: Snap | null): Promise<Piece> {
    const { names, cut } = between(this.o.parts, from, to), here = new Set(this.o.parts.map((p) => p.name));
    const r = await readLogs(await this.get(names), { budget: this.budget, cut, bigs: (l) => this.get(l.filter((n) => here.has(n))) });
    if (r.damaged.length) this.damaged = true;
    if (r.unread.length) this.strange = true;
    const p = parted(r), lines = p.versions.lines, had = new Set(from?.recent);
    for (const id of [...lines.keys()]) { const t = timeOf(id); if (t && had.has(t)) lines.delete(id); }
    for (const l of from?.loose ?? []) if (!lines.has(l.id)) lines.set(l.id, l);
    for (const [log, name] of [...Object.entries(from?.who ?? {}), ...p.who]) this.who.set(log, name);
    for (const k of [...(from?.kinds ?? []), ...p.kinds]) this.kinds.add(k);
    for (const [id, log] of r.from) { const was = this.logs.get(id); if (!was || log < was) this.logs.set(id, log); }
    for (const h of from?.heads ?? []) { const id = `e ${h.env.time}`, was = this.logs.get(id); if (!was || h.log < was) this.logs.set(id, h.log); }
    return { from, to, lines, roots: new Map(this.rootsOf(from).map((e) => [e.time, e])), s: null, known: new Set(), aside: null, gap: false };
  }

  // Other heads can be anywhere among the earlier versions. Only the last edit immediately precedes this piece.
  private lastEdit() {
    let last: Snap["heads"][number] | undefined;
    for (const h of this.pieces.at(-1)!.from?.heads ?? []) if (!isRun(h.env) && (!last || h.env.time > last.env.time)) last = h;
    return last;
  }
  /** How many versions there are before those in the list. */
  get earlier(): number { return Math.max(0, (this.pieces.at(-1)!.from?.versions ?? 0) - (this.lastEdit() ? 1 : 0)); }
  /** Whether any are. */
  get more(): boolean { return !!this.pieces.at(-1)!.from; }
  /** The versions before those read, back to the snapshot before, or to that of `most` versions at most, however far that is;
   *  or far enough to include earlierThan. False if there were none. */
  async back(most = Infinity, earlierThan?: string): Promise<boolean> {
    const to = this.pieces.at(-1)!.from;
    if (!to) return false;
    await this.piece(await this.before(to, most, earlierThan), to);
    return true;
  }
  /** One of a long piece, between the snapshots next to it: all of that piece needn't be gone through for one document. */
  private async near(time: string): Promise<Doc | null> {
    const l = newestFirst(this.o.snaps), i = l.findIndex((f) => f.is.time < time.slice(0, 11)), read = async (k: number) => (l[k] ? this.readSnapshot(l[k]) : null);
    if (i < 1) return null;
    const [from, to] = [await read(i), await read(i - 1)];
    if (!from || !to || !within(from, to) || !this.right(from)) return null;
    const p = await this.open(await this.readPiece(from, to)), d = p.known.has(time) ? valueAt(p.s!, [time]) : null;
    if (!d) { p.s?.close(); return null; }
    if (this.fine.push(p) > 4) this.fine.shift()!.s?.close();
    return d;
  }
  private readonly fine: Piece[] = [];
  static LONG = 2000;
  private long(p: Piece): boolean { return !p.aside && p.lines.size > Reader.LONG; }
  /** A document for matching copies, without fetching more logs. While opening
   *  the end, skip long stretches unless matching unsent copies. Once the
   *  list reaches the beginning, all copies must be matched. */
  async quick(time: string, unsent = false): Promise<Doc | null | undefined> {
    const p = this.pieces.find((x) => x.lines.has(`e ${time}`) || x.roots.has(time));
    return !p || (!unsent && this.earlier > 0 && this.long(p)) ? undefined : (await this.here(time)) ?? undefined;
  }

  // ---- documents
  private async open(p: Piece): Promise<Piece> {
    if (p.aside) return p;
    const h = historyOf(p.lines.values(), this.codec, [...p.roots.values()]);
    if (h.strange) this.strange = true;
    p.s = await openHistory(h, this.codec);
    p.known = new Set(h.envs.map((e) => e.time).filter((t) => p.lines.has(`e ${t}`) || p.roots.has(t)));
    p.aside = new Set(h.aside);
    p.gap = !h.whole;
    return p;
  }
  private envOf(time: string): { p: Piece; e: Env } | null {
    for (const p of this.pieces) { const l = p.lines.get(`e ${time}`); if (l) return { p, e: l.at as Env }; }
    return null;
  }
  /** The document at a version as it's known by what is read; null: not (yet). */
  private async here(time: string, seen = new Set<string>()): Promise<Doc | null> {
    if (seen.has(time)) return null;
    seen.add(time);
    for (const p of this.pieces) {
      if (!p.lines.has(`e ${time}`) && !p.roots.has(time)) continue;
      await this.open(p);
      if (p.known.has(time)) return valueAt(p.s!, [time]);
      // (made on some of an earlier piece: with these documents at hand it's known here)
      if (await this.based(p, time, seen)) { await this.open(p); if (p.known.has(time)) return valueAt(p.s!, [time]); }
    }
    return null;
  }
  /** The documents of other pieces that `time` was made on, and those it was made on in this one, taken into it; false: there
   *  is no other. */
  private async based(p: Piece, time: string, seen: Set<string>): Promise<boolean> {
    const todo = [time], been = new Set<string>();
    let any = false;
    while (todo.length) {
      const t = todo.pop()!;
      if (been.has(t) || p.roots.has(t)) continue;
      been.add(t);
      const l = p.lines.get(`e ${t}`);
      if (l && (t === time || p.aside?.has(t))) { todo.push(...((l.at as Env).parents ?? [])); continue; }
      if (l) continue;
      const e = this.envOf(t), d = e && (await this.here(t, new Set(seen)));
      if (!e || !d) continue;
      p.roots.set(t, rootOf(e.e, d, this.codec));
      any = true;
    }
    if (any) { p.s?.close(); p.s = null; p.aside = null; }
    return any;
  }
  /** The document at a version; what is before is read as far as that takes. Null: it can't be known. */
  async value(time: string): Promise<Doc | null> {
    const at = this.fine.find((p) => p.known.has(time)), its = this.pieces.find((p) => p.lines.has(`e ${time}`)), near = at ? valueAt(at.s!, [time]) : its && this.long(its) && !this.settled ? await this.near(time) : null;
    if (near) return near;
    for (;;) {
      const d = await this.here(time);
      if (d) return d;
      if (!(await this.back())) break;
    }
    // (all is read: as one history then, which has what merges need too)
    if (this.pieces.length === 1) return null;
    await this.join();
    return this.here(time);
  }
  /** All that is read as one piece. */
  private async join() {
    const l = this.pieces.splice(0), lines = new Map<string, Line>();
    for (const p of l) { p.s?.close(); for (const [id, x] of p.lines) if (!lines.has(id)) lines.set(id, x); }
    this.pieces.push({ from: l.at(-1)!.from, to: null, lines, roots: new Map(this.rootsOf(l.at(-1)!.from).map((e) => [e.time, e])), s: null, known: new Set(), aside: null, gap: false });
  }

  /** Where all is read: which versions have no document that can be known. (Every document is made for it: not for a long
   *  history that somebody looks through.) */
  async settle(): Promise<void> {
    if (this.more || this.settled) return;
    for (let p: Piece | undefined; (p = this.pieces.find((x) => !x.aside)); ) await this.open(p);
    // The other piece may have a missing parent, even where a whole document made the child readable.
    // Only replay together when one of the pieces was incomplete.
    if (this.pieces.length > 1 && this.pieces.some((p) => p.gap)) {
      await this.join();
      await this.open(this.pieces[0]);
    }
    this.settled = true;
  }
  private settled = false;
  /** Whether all is read, and it isn't long. */
  get short(): boolean { return !this.more && !this.pieces.some((p) => this.long(p)); }

  // ---- the list
  /** The versions read, oldest first, once each; without those that are known to be lost (settle). */
  list(): Version[] {
    const out = new Map<string, Version>(), lost = new Set(this.settled ? this.pieces.flatMap((p) => [...p.aside!].filter((t) => !this.pieces.some((x) => x.known.has(t)))) : []);
    for (const p of this.pieces) for (const [id, l] of p.lines) {
      const t = timeOf(id), e = l.at as Env;
      if (!t || !isEnv(e) || e.time !== t || isRun(e) || out.has(t) || lost.has(t)) continue;
      out.set(t, { env: e, log: this.logs.get(id) ?? "" });
    }
    // (…and the last edit covered by the snapshot)
    const h = this.lastEdit();
    if (h && !out.has(h.env.time)) out.set(h.env.time, { env: h.env, log: h.log });
    return [...out.values()].sort((a, b) => (a.env.time < b.env.time ? -1 : 1));
  }
  /** The version `time` was made on, if it's one and no run's; null: none, several, or not known. */
  base(time: string): string | null {
    // A snapshot can end in several runs. Its heads keep the id of the edit before them.
    const heads = this.pieces.at(-1)!.from?.heads;
    for (;;) {
      const head = heads?.find((h) => h.env.time === time);
      if (head?.base !== undefined) return head.base;
      const e: Env | undefined = this.envOf(time)?.e ?? head?.env;
      if (e?.parents?.length !== 1 || e.parents[0] >= time) return null;
      time = e.parents[0];
      const parent = this.envOf(time)?.e ?? heads?.find((h) => h.env.time === time)?.env;
      if (!parent || !isRun(parent)) return time;
    }
  }
  nameOf(log: string): string { return this.who.get(log) ?? ""; }
  /** Whether nothing read was lost, or is unknown to this app. */
  get whole(): boolean { return !this.damaged && !this.strange && !(this.settled && this.pieces.some((p) => p.gap || [...p.aside!].some((t) => !this.pieces.some((x) => x.known.has(t))))); }
  close() { for (const p of [...this.pieces, ...this.fine]) p.s?.close(); this.pieces.length = this.fine.length = 0; }

  // ---- a snapshot of it as it is now
  /** `need`: not until the logs are so many bytes longer than at the last one. Null: not now. That is where something is lost or unknown, for then nobody can say what a snapshot would hide; or where
   *  it would be longer than what it saves. `late`: only if some version can't be known by the last snapshot. */
  async snapshot(late = false): Promise<{ name: string; bytes: Uint8Array } | { need: number } | null> {
    const { parts, snaps } = this.o, p = this.pieces[0];
    if (this.pieces.length !== 1 || this.damaged || this.strange) return null;
    await this.open(p);
    if (this.strange || (late && !this.late && !p.aside!.size)) return null;
    const had = this.late || p.aside!.size > 0;
    for (const t of [...p.aside!]) if (!p.known.has(t)) await this.value(t);
    if (this.damaged || this.strange) return null;
    const top = this.pieces[0], from = top.from;
    await this.open(top);
    // (what another browser sent again, of before the last snapshot: it has it)
    const old = new Set(this.pieces.slice(1).flatMap((x) => [...x.lines.keys()])), its = [...top.lines.values()].filter((l) => timeOf(l.id) && !old.has(l.id)).map((l) => l.at as Env);
    const placed = its.filter((e) => top.known.has(e.time)), under = new Set(placed.flatMap((e) => e.parents ?? []));
    const heads = [...(from?.heads ?? []).map((h) => h.env as Env), ...placed].filter((e, i, l) => !under.has(e.time) && l.findIndex((x) => x.time === e.time) === i).sort((a, b) => (a.time < b.time ? 1 : -1)).slice(0, SNAP.heads);
    if (!heads.length) return null;
    // (what a notebook's runs left is no version: the last that is one goes with them)
    const seen = [...(from?.heads ?? []).map((h) => h.env as Env), ...placed].filter((e) => !isRun(e)).reduce<Env | null>((a, b) => (a && a.time > b.time ? a : b), null);
    if (seen && !heads.some((e) => e.time === seen.time)) heads.push(seen);
    const through: Snap["through"] = {};
    for (const [log, l] of logsOf(parts)) {
      const last = l.at(-1)!, was = from?.through[log];
      if (was && was.tag && was.k === last.k && was.tag === last.tag) { through[log] = was; continue; }
      const end = await endOf((await this.get([last.name])).get(last.name)!);
      if (!end) return null;
      through[log] = { n: last.k + end.n, id: end.id, k: last.k, tag: last.tag };
    }
    const there = new Set(its.map((e) => e.time)), loose = [...top.lines.values()].filter((l) => { const t = l.id.slice(2); return (l.id.startsWith("e ") && !old.has(l.id) && !top.known.has(t)) || (l.id.startsWith("v ") && !top.known.has(t) && !old.has(`e ${t}`)); });
    if (JSON.stringify(loose).length > SNAP.loose) return null;
    const docs = await Promise.all(heads.map(async (e) => ({ env: bare(e), base: this.base(e.time), log: this.logs.get(`e ${e.time}`) ?? "", records: recordsOf(this.codec, valueAt(top.s!, [e.time])!) })));
    const versions = (from?.versions ?? 0) + placed.filter((e) => !isRun(e) && there.has(e.time)).length, last = [...(from?.recent ?? []), ...placed.map((e) => e.time)];
    const s: Snap = { versions, through, heads: docs, recent: last.slice(-SNAP.recent), loose, who: Object.fromEntries(this.who), kinds: [...this.kinds] };
    const name = { ...sizeOf(parts), versions, time: heads[0].time.slice(0, 11), id: newId() }, bytes = await writeSnap(name, s, parts);
    // (longer than all there is since the one before: later, when it saves something)
    if (!bytes) return { need: SNAP.most };
    if (!late && !had && name.bytes - (newestFirst(snaps)[0]?.is.bytes ?? 0) < bytes.length) return { need: bytes.length };
    return { name: snapName(name), bytes };
  }
}
