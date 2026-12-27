// What this browser's history databases have that a file's place doesn't yet, sent there (tt-store.ts). The databases are the
// queue: a version is in them before anything else is told of it, so a page closed at any moment, or offline for weeks, loses
// none; and it counts as sent once the place has read it back, which is noted per history (tt-notes.ts Sent).
import { Anew, NotNow, versionLine, type Cut, type Env, type TtFile, type TtPlace } from "./tt-store.ts";
import type { Line } from "./tt-logs.ts";
import { isDue, newestFirst, parseSnap, sizeOf, type Opened } from "./tt-snap.ts";
import type { Back, Notes, Sent } from "./tt-notes.ts";

export const SENDER = {
  /** a history is looked at this long after its last version: several at once go as one */
  afterMs: 300,
  /** one that couldn't go is tried again this long after */
  againMs: 30_000,
  /** histories looked at, at the start, before the page has a turn */
  atOnce: 20,
  /** after so many versions sent it's looked whether a snapshot is due (tt-snap.ts), and as a page sends its first */
  look: 50,
};
/** The databases the editors keep versions in, each with a store "history" by [history, version's id]. */
export type Histories = { open(): Promise<IDBDatabase | null> }[];
export type SenderOptions = {
  place: TtPlace;
  notes: Notes;
  histories: Histories;
  /** the file whose history is kept here under `key`; null: none of this place's */
  fileOf(key: string): TtFile | null | Promise<TtFile | null>;
  /** whether this version may go there (one made while another account was signed in here may not) */
  may?(e: Env): boolean;
  /** whether this tab is the one that sends now */
  mine?(): boolean;
  /** the lines for `fresh`, of a history that is here whole (`all`), with the whole document of what was made on one that doesn't
   *  go: tt-history.ts linesFor, off the page's thread (`left`: ids that don't go; `other`: another file's) */
  lines?(kind: TtFile["kind"], all: Env[], fresh: Env[], since: number | null, left: string[], other: string[]): Promise<{ lines: Line[]; since: number | null }>;
  /** a snapshot of a history as its place has it, made off the page's thread (tt-reader.ts snapshot) */
  snapshot?(kind: TtFile["kind"], o: Opened, late: boolean): Promise<{ name: string; bytes: Uint8Array } | { need: number } | null>;
  /** the longest line a place takes */
  most?: number;
};
const MOST = 16 * 1024 * 1024;
/** the keys of one history's versions: [key, id], an id being a text (its journal's rows' are not) */
const rowsOf = (key: string, after = "") => IDBKeyRange.bound([key, after], [key, []], after !== "", true);
/** (its maker's clock, or its id's: tt-history.ts shownMs, which this file, small as it is, does without) */
const shown = (e: Env) => (typeof e.wall === "number" ? e.wall : parseInt(e.time.slice(0, 11), 36));
const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

export class TtSender {
  private readonly due = new Set<string>();
  /** the ids each history's place has read back, for this page, and its note written one at a time */
  private readonly there = new Map<string, Set<string>>();
  private readonly noting = new Map<string, Promise<unknown>>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private again: ReturnType<typeof setTimeout> | null = null;
  private ch: BroadcastChannel | null = null;
  private stopped = false;
  constructor(private readonly o: SenderOptions) {}

  /** Told of each version from now on; what is here from before is looked through first (or not: the caller sees to it). */
  start(all = true) {
    if (this.ch || this.stopped) return;
    this.ch = new BroadcastChannel("sagebrush-history");
    this.ch.onmessage = (ev) => { const m = ev.data as { id?: unknown; env?: unknown } | null; if (typeof m?.id === "string" && m.env) this.look(m.id); };
    if (all) void this.all().catch((e) => console.warn("history:", e));
  }
  stop() {
    this.stopped = true;
    this.ch?.close();
    for (const t of [this.timer, this.again]) if (t) clearTimeout(t);
    this.timer = this.again = null;
  }
  /** This history has something new, or may have. */
  look(key: string) {
    if (this.stopped) return;
    this.due.add(key);
    this.timer ??= setTimeout(() => { this.timer = null; void this.go(); }, SENDER.afterMs);
  }
  private async go() {
    if (this.stopped || !(this.o.mine?.() ?? true)) return this.later();
    const l = [...this.due];
    this.due.clear();
    for (const k of l) void this.send(k);
  }
  private later() {
    if (this.stopped) return;
    this.again ??= setTimeout(() => { this.again = null; void this.go(); }, SENDER.againMs);
  }
  /** Every history here looked at: those of this place that aren't there whole are sent. */
  async all(): Promise<void> {
    for (const k of await this.waiting()) if (!this.stopped) this.look(k);
  }

  /** The histories here with versions their place wasn't seen to have. `never`: those with some that can't go there too. */
  async waiting(never = false): Promise<string[]> {
    const out: string[] = [], { place, notes, histories, fileOf } = this.o, known = await notes.all<Sent>("sent", place.id);
    for (const h of histories) {
      const db = await h.open();
      if (!db) continue;
      const keys = await this.keys(db);
      for (let i = 0; i < keys.length; i++) {
        if (i % SENDER.atOnce === SENDER.atOnce - 1) await new Promise((r) => setTimeout(r));
        const sent = known.get(keys[i]);
        if ((await fileOf(keys[i])) && ((never && sent?.left?.some((t) => !sent.went?.includes(t))) || sent?.back?.length || !(await this.isThere(db, keys[i], sent)))) out.push(keys[i]);
      }
    }
    return out;
  }
  private async keys(db: IDBDatabase): Promise<string[]> {
    const keys: string[] = [];
    // (each history's first row, and from there to the next history's: a list, lists sorting after every text)
    await new Promise<void>((ok, no) => {
      const r = db.transaction("history", "readonly").objectStore("history").openKeyCursor();
      r.onsuccess = () => { const c = r.result; if (!c) return ok(); const [k, id] = c.key as [string, unknown]; if (typeof id === "number" || id instanceof Date) return c.continue([k, ""]); if (typeof id === "string" && id !== "") keys.push(k); c.continue([k, [[]]]); };
      r.onerror = () => no(r.error);
    });
    return keys;
  }
  /** The versions here that may not go (`may`) noted as such, before what tells them from others is forgotten. */
  async leave(of: (key: string) => boolean): Promise<void> {
    const { histories, may = () => true } = this.o;
    for (const h of histories) {
      const db = await h.open();
      for (const k of db ? await this.keys(db) : []) if (of(k)) {
        const { sent, envs } = await this.after(k), l = envs.filter((e) => !may(e)).map((e) => e.time);
        if (l.length) await this.note(k, new Set(l), sent?.since ?? null);
      }
    }
  }
  private async isThere(db: IDBDatabase, key: string, sent: Sent | undefined): Promise<boolean> {
    if (!sent) return false;
    const st = db.transaction("history", "readonly").objectStore("history");
    const [all, upTo] = await Promise.all([req(st.count(rowsOf(key))), req(st.count(IDBKeyRange.bound([key, ""], [key, sent.through])))]);
    return all === upTo && upTo === sent.n;
  }

  /** Sends what isn't there of one history: whether all of it was read back there. (Versions made while another part of it is
   *  on its way are asked for beside it: the place leaves out what it has.) */
  async send(key: string, asked = () => {}): Promise<boolean> {
    try { return await this.sendNow(key, asked); } catch (e) {
      if (e instanceof Anew) { this.there.delete(key); await this.next(key, () => this.anew(key, e.cuts)); return this.stopped ? false : this.send(key); }
      if (!(e instanceof NotNow)) console.warn("history:", e);
      this.due.add(key);
      this.later();
      return false;
    }
  }
  /** All that is here is to go again; but for what is another file's, which this document was up to one of `cuts`: what was
   *  sent is in that one's history, and what wasn't goes there too (backs), or stays here where it isn't known which that is. */
  private async anew(key: string, cuts: readonly Cut[]): Promise<void> {
    const { notes, place, may = () => true, most = MOST } = this.o, was = await notes.get<Sent>("sent", place.id, key), { sent, envs } = await this.after(key);
    if (cuts.length) {
      const left = new Set(was?.left), back: Back[] = [...(was?.back ?? [])], through = sent?.through ?? "";
      for (const e of envs) {
        const c = left.has(e.time) ? undefined : cuts.find((x) => shown(e) < x.ms);
        if (!c) continue;
        left.add(e.time);
        if (!c.h || !may(e) || JSON.stringify(e).length > most - 100) continue;
        let b = back.find((x) => x.h === c.h && x.upTo === was?.cut);
        if (!b) back.push((b = { h: c.h, ids: [], ...(was?.cut !== undefined ? { upTo: was.cut } : {}) }));
        b.ids.push(e.time);
      }
      await notes.put("sent", place.id, key, { through, n: sent?.n ?? 0, since: null, cut: through, told: cuts.at(-1)!.ms, ...(left.size ? { left: [...left] } : {}), ...(back.length ? { back } : {}), ...(was?.went ? { went: was.went } : {}) });
    } else if (was?.cut !== undefined) await notes.put("sent", place.id, key, { ...was, through: was.cut, n: await this.upTo(key, was.cut), since: null });
    else if (was?.told !== undefined) await notes.put("sent", place.id, key, { through: "", n: 0, since: null, told: was.told });
    else await notes.drop("sent", place.id, key);
  }
  /** How many versions are here up to this one. */
  private async upTo(key: string, id: string): Promise<number> {
    let n = 0;
    for (const h of id ? this.o.histories : []) { const st = (await h.open())?.transaction("history", "readonly").objectStore("history"); if (st) n += await req(st.count(IDBKeyRange.bound([key, ""], [key, id]))); }
    return n;
  }
  /** What is here of a file that this document was, given to that one's history; done once the place was asked to take it. */
  private async backs(key: string, file: TtFile): Promise<void> {
    const { place, notes, most = MOST } = this.o, sent = await notes.get<Sent>("sent", place.id, key);
    if (!sent?.back?.length || this.backing.has(key)) return;
    this.backing.add(key);
    const went: Promise<unknown>[] = [];
    try {
      const all = await this.envs(key);
      for (const b of sent.back) {
        const ids = new Set(b.ids), go = all.filter((e) => ids.has(e.time)), { lines } = go.length ? await this.linesOf(key, file, go, new Set(sent.left?.filter((t) => !ids.has(t))), 0, most, b.upTo) : { lines: [] };
        const { doc: _, ...its } = file;
        went.push((lines.length ? place.add({ ...its, h: b.h }, lines) : Promise.resolve()).then(() => this.change(key, (s) => {
          const back = s.back?.filter((x) => !(x.h === b.h && x.upTo === b.upTo));
          return { ...s, went: [...new Set([...(s.went ?? []), ...b.ids])], back: back?.length ? back : undefined };
        })));
      }
    } finally {
      void Promise.all(went).catch((e) => { if (!(e instanceof NotNow)) console.warn("history:", e); this.due.add(key); this.later(); }).finally(() => { this.backing.delete(key); });
    }
  }
  private readonly backing = new Set<string>();
  private async envs(key: string): Promise<Env[]> {
    const all: Env[] = [];
    for (const h of this.o.histories) { const st = (await h.open())?.transaction("history", "readonly").objectStore("history"); if (st) for (const r of await req(st.getAll(rowsOf(key))) as { env?: Env }[]) if (typeof r.env?.time === "string") all.push(r.env); }
    return all;
  }
  /** What `sent` says of this history, if it still holds (one put in among those that are there, as another tab's may be, or
   *  some lost here: it doesn't, and all are asked for again), and the versions after those it is of. */
  private async after(key: string): Promise<{ sent: Sent | null; envs: Env[]; /** the file they are of, where that's known */ h?: string }> {
    let sent = await this.o.notes.get<Sent>("sent", this.o.place.id, key);
    // (what is up to the cut is another file's whatever became of the rest)
    if (sent?.cut !== undefined && !(await this.holds(key, sent))) sent = { ...sent, through: sent.cut, n: await this.upTo(key, sent.cut), since: null };
    for (const h of this.o.histories) {
      const st = (await h.open())?.transaction("history", "readonly").objectStore("history");
      if (!st) continue;
      const [upTo, any, is] = await Promise.all([sent ? req(st.count(IDBKeyRange.bound([key, ""], [key, sent.through]))) : 0, req(st.count(rowsOf(key))), sent?.n ? req(st.count([key, sent.through])) : 1]);
      if (!any) continue;
      const same = !!sent && !!is && upTo === sent.n, of = is ? sent?.h : undefined, rows = await req(st.getAll(rowsOf(key, same ? sent!.through : ""))) as { env?: Env }[];
      return { ...(of ? { h: of } : {}), sent: same ? sent! : null, envs: rows.map((r) => r.env!).filter((e) => typeof e?.time === "string") };
    }
    return { sent: null, envs: [], ...(sent?.h && !sent.n ? { h: sent.h } : {}) };
  }
  private async holds(key: string, s: Sent): Promise<boolean> { return (await this.upTo(key, s.through)) === s.n; }
  /** The file whose versions are kept here under `key`, by its id; `none`: there are none yet. */
  async whose(key: string): Promise<{ h?: string; none: boolean }> { const { h, envs, sent } = await this.after(key); return { ...(h ? { h } : {}), none: !envs.length && !sent?.n }; }
  /** The file at `key` is this one, and nothing of it is kept here yet. */
  async is(key: string, h: string): Promise<void> { await this.o.notes.put("sent", this.o.place.id, key, { through: "", n: 0, since: 0, h }); }
  /** Done once the place was asked for all that is due, not once it's there. */
  async offered(): Promise<void> {
    const l = [...this.due];
    this.due.clear();
    await Promise.all(l.map((k) => new Promise<void>((r) => { void this.send(k, r).finally(r); })));
  }
  private async sendNow(key: string, asked: () => void): Promise<boolean> {
    const { place, notes, may = () => true, most = MOST } = this.o, file = await this.o.fileOf(key);
    if (!file) return true;
    await this.backs(key, file);
    const { sent, envs, h } = await this.after(key);
    if (!envs.length) return true;
    let is = h;
    const had = await notes.get<Sent>("sent", place.id, key), left = new Set(had?.left), fresh = envs.filter((e) => !left.has(e.time) && !this.there.get(key)?.has(e.time));
    const go: Env[] = [];
    for (const e of fresh) if (!may(e) || JSON.stringify(e).length > most - 100) left.add(e.time); else go.push(e);
    const first = !sent?.n || sent.through === sent.cut;
    const made = go.length ? await this.linesOf(key, file, go, left, sent ? sent.since : 0, most, sent?.cut) : { lines: [], since: sent?.since ?? null };
    const add = made.lines.length ? place.add(h ? { ...file, h } : file, made.lines, { is: (x) => { is = x; }, cut: had?.told ?? 0, all: first && go.length + envs.filter((e) => left.has(e.time)).length === envs.length }) : Promise.resolve(new Set<string>());
    asked();
    const got = await add;
    const there = this.there.get(key) ?? new Set<string>();
    this.there.set(key, there);
    for (const e of go) if (got.has(`e ${e.time}`)) there.add(e.time);
    if (got.size) void this.snapped(key, file, go).catch((e) => { if (!(e instanceof NotNow) && (e as Error)?.name !== "Changed") console.warn("history:", e); });
    return this.note(key, left, made.since, is);
  }
  /** A snapshot of its history made if one is due (tt-snap.ts isDue), or if some of `sent` was made on a version so old that
   *  no snapshot since has it: this browser was away. */
  private async snapped(key: string, file: TtFile, sent: Env[], tries = 3): Promise<void> {
    const { place, snapshot } = this.o, was = this.snaps.get(key) ?? { n: SENDER.look, last: "", need: 0 }, ids = new Set(sent.map((e) => e.time));
    const old = (last: string) => sent.some((e) => (e.parents ?? []).some((p) => !ids.has(p) && p.slice(0, 11) < last));
    this.snaps.set(key, { ...was, n: was.n + sent.length });
    if (!place.open || !place.snap || !snapshot || (was.n + sent.length < SENDER.look && !old(was.last)) || this.snapping.has(key)) return;
    this.snapping.add(key);
    try {
      const o = await place.open(file), last = o && newestFirst(o.snaps)[0], bytes = o ? sizeOf(o.parts).bytes - (last?.is.bytes ?? 0) : 0, now = { n: 0, last: last?.is.time ?? "", need: was.last === (last?.is.time ?? "") ? was.need : 0 };
      this.snaps.set(key, now);
      if (!o) return;
      const due = isDue(o.parts, o.snaps) && bytes >= now.need;
      if (!due && !old(now.last)) return;
      const got = await snapshot(file.kind, o, !due);
      if (!got) return;
      if ("need" in got) now.need = got.need;
      else if (await place.snap(file, got.name, got.bytes, o)) now.last = parseSnap(got.name)!.time;
    } catch (e) {
      // (what was sent meanwhile made its files others, or it couldn't be read now: once more in a while, or with the next version)
      const s = this.snaps.get(key);
      if (s) s.n = SENDER.look;
      if (tries > 1 && !this.stopped) setTimeout(() => { if (!this.stopped) void this.snapped(key, file, sent, tries - 1).catch(() => {}); }, SENDER.againMs);
      throw e;
    } finally { this.snapping.delete(key); }
  }
  /** of each history: versions sent since its snapshots were looked at; up to when the last one is; how many bytes of logs
   *  the next one needs at least */
  private readonly snaps = new Map<string, { n: number; last: string; need: number }>();
  private readonly snapping = new Set<string>();
  private async linesOf(key: string, file: TtFile, go: Env[], left: Set<string>, since: number | null, most: number, upTo = ""): Promise<{ lines: Line[]; since: number | null }> {
    const lines = go.map(versionLine), now = (since ?? 0) + lines.reduce((n, l) => n + JSON.stringify(l.at).length, 0);
    // (the whole document now and then is in the snapshots: tt-snap.ts)
    // (made on one that can't go: without its whole document nobody else could read it, nor what is made on it)
    // (…nor one made on another file's: it is this one's first)
    const other = new Set(go.flatMap((e) => (e.parents ?? []).filter((p) => p <= upTo))), cut = !!other.size || go.some((e) => (e.parents ?? []).some((p) => left.has(p)));
    if (!this.o.lines || !cut) return { lines, since: now };
    const got = await this.o.lines(file.kind, await this.envs(key), go, 0, [...left], [...other]);
    return { lines: got.lines.filter((l) => l.id.startsWith("e ") || JSON.stringify(l.at).length < most), since: got.since };
  }
  /** Noted: how far, from the first version on, all are there. Whether that is to the last. */
  private note(key: string, left: Set<string>, since: number | null, h?: string): Promise<boolean> {
    const run = this.next(key, async () => {
      const { place, notes } = this.o, had = await notes.get<Sent>("sent", place.id, key), { sent, envs, h: was } = await this.after(key), is = h ?? was, there = this.there.get(key);
      for (const t of had?.left ?? []) left.add(t);
      let n = 0;
      while (n < envs.length && (left.has(envs[n].time) || there?.has(envs[n].time))) n++;
      if (n || left.size) await notes.put("sent", place.id, key, { through: n ? envs[n - 1].time : sent?.through ?? "", n: (sent?.n ?? 0) + n, since, ...(is ? { h: is } : {}), ...(sent?.cut !== undefined ? { cut: sent.cut } : {}), ...(left.size ? { left: [...left] } : {}), ...(had?.back ? { back: had.back } : {}), ...(had?.went ? { went: had.went } : {}), ...(had?.told !== undefined ? { told: had.told } : {}) });
      if (n === envs.length) this.there.delete(key);
      return n === envs.length;
    });
    return run;
  }
  /** The notes of one history are written one after another. */
  private next<T>(key: string, f: () => Promise<T>): Promise<T> {
    const run = (this.noting.get(key) ?? Promise.resolve()).then(f);
    this.noting.set(key, run.catch(() => {}));
    return run;
  }
  private change(key: string, f: (s: Sent) => Sent): Promise<unknown> {
    const { notes, place } = this.o;
    return this.next(key, async () => { const s = await notes.get<Sent>("sent", place.id, key); if (s) await notes.put("sent", place.id, key, f(s)); });
  }
  /** Once what the places have said so far is noted. */
  async noted(): Promise<void> { await new Promise((r) => setTimeout(r)); await Promise.all(this.noting.values()); }
}
