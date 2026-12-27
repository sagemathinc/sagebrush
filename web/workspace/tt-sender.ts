// What this browser's history databases have that a file's place doesn't yet, sent there (tt-store.ts). The databases are the
// queue: a version is in them before anything else is told of it, so a page closed at any moment, or offline for weeks, loses
// none; and it counts as sent once the place has read it back, which is noted per history (tt-notes.ts Sent).
import { Anew, NotNow, versionLine, type Env, type TtFile, type TtPlace } from "./tt-store.ts";
import type { Line } from "./tt-logs.ts";
import type { Notes, Sent } from "./tt-notes.ts";

export const SENDER = {
  /** a history is looked at this long after its last version: several at once go as one */
  afterMs: 300,
  /** one that couldn't go is tried again this long after */
  againMs: 30_000,
  /** histories looked at, at the start, before the page has a turn */
  atOnce: 20,
  /** a whole document goes along after so much of steps */
  wholeAfter: 256 * 1024,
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
  /** the lines for `fresh`, of a history that is here whole (`all`), with a whole document now and then: tt-history.ts linesFor,
   *  off the page's thread (`left`: ids that don't go) */
  lines?(kind: TtFile["kind"], all: Env[], fresh: Env[], since: number | null, left: string[]): Promise<{ lines: Line[]; since: number | null }>;
  /** the longest line a place takes */
  most?: number;
};
/** the keys of one history's versions: [key, id], an id being a text (its journal's rows' are not) */
const rowsOf = (key: string, after = "") => IDBKeyRange.bound([key, after], [key, []], after !== "", true);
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
        if ((await fileOf(keys[i])) && ((never && sent?.left?.length) || !(await this.isThere(db, keys[i], sent)))) out.push(keys[i]);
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
      if (e instanceof Anew) { this.there.delete(key); await this.o.notes.drop("sent", this.o.place.id, key); return this.stopped ? false : this.send(key); }
      if (!(e instanceof NotNow)) console.warn("history:", e);
      this.due.add(key);
      this.later();
      return false;
    }
  }
  /** What `sent` says of this history, if it still holds (one put in among those that are there, as another tab's may be, or
   *  some lost here: it doesn't, and all are asked for again), and the versions after those it is of. */
  private async after(key: string): Promise<{ sent: Sent | null; envs: Env[] }> {
    const sent = await this.o.notes.get<Sent>("sent", this.o.place.id, key);
    for (const h of this.o.histories) {
      const st = (await h.open())?.transaction("history", "readonly").objectStore("history");
      if (!st) continue;
      const [upTo, any] = await Promise.all([sent ? req(st.count(IDBKeyRange.bound([key, ""], [key, sent.through]))) : 0, req(st.count(rowsOf(key)))]);
      if (!any) continue;
      const same = !!sent && upTo === sent.n, rows = await req(st.getAll(rowsOf(key, same ? sent!.through : ""))) as { env?: Env }[];
      return { sent: same ? sent! : null, envs: rows.map((r) => r.env!).filter((e) => typeof e?.time === "string") };
    }
    return { sent: null, envs: [] };
  }
  /** Done once the place was asked for all that is due, not once it's there. */
  async offered(): Promise<void> {
    const l = [...this.due];
    this.due.clear();
    await Promise.all(l.map((k) => new Promise<void>((r) => { void this.send(k, r).finally(r); })));
  }
  private async sendNow(key: string, asked: () => void): Promise<boolean> {
    const { place, notes, may = () => true, most = 16 * 1024 * 1024 } = this.o, file = await this.o.fileOf(key);
    if (!file) return true;
    const { sent, envs } = await this.after(key);
    if (!envs.length) return true;
    const left = new Set((await notes.get<Sent>("sent", place.id, key))?.left), fresh = envs.filter((e) => !left.has(e.time) && !this.there.get(key)?.has(e.time));
    const go: Env[] = [];
    for (const e of fresh) if (!may(e) || JSON.stringify(e).length > most - 100) left.add(e.time); else go.push(e);
    const made = go.length ? await this.linesOf(key, file, go, left, sent ? sent.since : 0, most) : { lines: [], since: sent?.since ?? null };
    const add = made.lines.length ? place.add(file, made.lines, { all: !sent && go.length + envs.filter((e) => left.has(e.time)).length === envs.length }) : Promise.resolve(new Set<string>());
    asked();
    const got = await add;
    const there = this.there.get(key) ?? new Set<string>();
    this.there.set(key, there);
    for (const e of go) if (got.has(`e ${e.time}`)) there.add(e.time);
    return this.note(key, left, made.since);
  }
  private async linesOf(key: string, file: TtFile, go: Env[], left: Set<string>, since: number | null, most: number): Promise<{ lines: Line[]; since: number | null }> {
    const lines = go.map(versionLine), now = (since ?? 0) + lines.reduce((n, l) => n + JSON.stringify(l.at).length, 0);
    // (made on one that can't go: without its whole document nobody else could read it, nor what is made on it)
    const cut = go.some((e) => (e.parents ?? []).some((p) => left.has(p)));
    if (!this.o.lines || (!cut && now < SENDER.wholeAfter)) return { lines, since: now };
    try {
      const all: Env[] = [];
      for (const h of this.o.histories) { const st = (await h.open())?.transaction("history", "readonly").objectStore("history"); if (st) for (const r of await req(st.getAll(rowsOf(key))) as { env?: Env }[]) if (typeof r.env?.time === "string") all.push(r.env); }
      const got = await this.o.lines(file.kind, all, go, since, [...left]);
      return { lines: got.lines.filter((l) => l.id.startsWith("e ") || JSON.stringify(l.at).length < most), since: got.since };
    } catch (e) { if (cut) throw e; console.warn("history:", e); return { lines, since: now }; }
  }
  /** Noted: how far, from the first version on, all are there. Whether that is to the last. */
  private note(key: string, left: Set<string>, since: number | null): Promise<boolean> {
    const run = (this.noting.get(key) ?? Promise.resolve()).then(async () => {
      const { place, notes } = this.o, { sent, envs } = await this.after(key), there = this.there.get(key);
      for (const t of sent?.left ?? []) left.add(t);
      let n = 0;
      while (n < envs.length && (left.has(envs[n].time) || there?.has(envs[n].time))) n++;
      if (n || left.size) await notes.put("sent", place.id, key, { through: n ? envs[n - 1].time : sent?.through ?? "", n: (sent?.n ?? 0) + n, since, ...(left.size ? { left: [...left] } : {}) });
      if (n === envs.length) this.there.delete(key);
      return n === envs.length;
    });
    this.noting.set(key, run.catch(() => {}));
    return run;
  }
  /** Once what the places have said so far is noted. */
  async noted(): Promise<void> { await new Promise((r) => setTimeout(r)); await Promise.all(this.noting.values()); }
}
