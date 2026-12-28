// A text file's history: its versions as patches of one record {type: "text", text} (web/notebook/patch-history.js, the
// notebooks' and the boards'), the text patched character by character. Or a whiteboard's, whose file is open beside a chat:
// the records of the board page's own history (board-form.ts); or a space's (space-form.ts).
import { isJson, mergeLines } from "../workspace/merge-lines";
import type { By } from "./text-history";

export type Doc = { get(w: object): any[]; getOne(w: object): any; set(r: object): Doc; withRecords?(l: object[]): Doc };
export type Version = { time: string; ms: number; index: number; by: By };
type Patches = {
  init(): Promise<unknown>; on(f: () => void): () => void; committed(): Doc | null; commit(d: Doc, meta?: object): { time: string } | null; emit(): void; metaOf(t: string): unknown;
  /** (what has a version's patch: its `wall` is when it was made) */
  holds(t: string): { getPatch(t: string): { wall?: number; meta?: unknown } } | null;
  versions(): { time: string; ms: number; index: number }[]; valueAt(t: string): Doc; earlier(): number; back(n: number): Promise<void>; clear(check?: () => Promise<number | void>, doc?: Doc | null): Promise<void>; close(): void;
  store: { appending?: Promise<unknown>; appended?(time: string): Promise<{ kept?: true; refused?: string; cleared?: true }>; mark?: Mark; changedSince?(last?: string): Promise<boolean> };
};
/** The last Clear before the versions that are read (notebook/stores.js CLEARS): when, and the last version the workspace had
 *  kept of the file by then. Another one once there was another. */
export type Mark = { n: number; at: number; upTo?: number };
const NEVER: Mark = { n: 0, at: 0 };
export type HistoryModule = { PatchHistory: new (store: unknown, codec: unknown, opts?: { recent?: boolean }) => Patches; createImmerDbCodec(schema: object): unknown };
/** How a file's text is kept as records, and had back from them. */
export type Form = {
  schema: object;
  /** `c` with this text in it; null: the text isn't such a file's as it is now */
  put(c: Doc, text: string): Doc | null;
  /** …with what the person made of `base`, put together with what `c` has; null: it can't be */
  merged(c: Doc, text: string, base: string): Doc | null;
  /** null: there is none yet */
  textOf(c: Doc): string | null;
  /** whether what is typed on an older one than the last is put together with that one whoever wrote it (a whiteboard's always can
   *  be, as on its own page); not: only with what another tab typed, for a text that came is the file's own */
  joins?: true;
  /** whether two texts are the same file */
  same(a: string, b: string): boolean;
};
export const TEXT: Form = {
  schema: { primaryKeys: ["type"], stringCols: ["text"] },
  put: (c, text) => c.set({ type: "text", text }),
  // (by lines, where the file's own would be too: workspace/merge-both.ts joinTexts)
  merged(c, text, base) { const l = [base, text, TEXT.textOf(c) ?? ""] as const, m = l.some(isJson) ? null : mergeLines(...l); return m === null ? null : TEXT.put(c, m); },
  textOf: (c) => c.getOne({ type: "text" })?.text ?? null,
  same: (a, b) => a === b,
};
/** How far back a text is looked for as one of the versions (another tab's edits, made on it): patch-history.js always reads
 *  so many (SNAPSHOTS.least). */
const BACK = 50;

export class TextLog {
  private h: Patches;
  /** nothing was kept by this page yet: what the file had when it was opened may be newer than the last version */
  private fresh = true;
  /** when what is written now was made (`at` below: none, now), which is kept with it: it may have waited */
  private made: number | null = null;
  /** …of those written here: what the open history itself has of a version says when it was written */
  private times = new Map<string, number>();
  /** `form`: none, a text */
  constructor(mod: HistoryModule, store: object, private form: Form = TEXT) {
    // Only these histories replay a separate file log. Notebook and journal stores use their own clear protocol.
    (store as { trackClears?(): void }).trackClears?.();
    // A clear in another tab makes PatchHistory reopen the store. Queue that reload with our
    // edits so none runs while there is no document, and close waits for the reload too.
    const ordered = new Proxy(store, { get: (target, key) => {
      const value = Reflect.get(target, key);
      if (typeof value !== "function") return value;
      if (key === "append") return (env: { wall?: number }, ...more: unknown[]) => { if (this.made !== null) env.wall = this.made; return value.call(target, env, ...more); };
      if (key === "onClear") return (reload: () => Promise<void>) => value.call(target, () => this.run(reload));
      return value.bind(target);
    } });
    // (from its end: a text of a hundred thousand versions has a first edit too)
    this.h = new mod.PatchHistory(ordered, mod.createImmerDbCodec(form.schema), { recent: true });
  }
  async init() { await this.h.init(); return this; }
  on(f: () => void) { return this.h.on(f); }
  /** (`ms`: when each was made, not when it was written, nor its id's time, which is after every one before it) */
  versions(): Version[] { return this.h.versions().map((v) => { const p = this.h.holds(v.time)?.getPatch(v.time), by = (p?.meta ?? {}) as By; return { ...v, by, ms: [by.at, this.times.get(v.time), p?.wall].find((x) => Number.isFinite(x) && x! > 0) ?? v.ms }; }); }
  /** How many versions there are before those; and those too, back to number `n` (patch-history.js). */
  earlier(): number { return this.h.earlier(); }
  back(n: number): Promise<void> { return this.h.back(n); }
  byOf(time: string): By { return (this.h.metaOf(time) ?? {}) as By; }
  textAt(time: string): string { return this.form.textOf(this.h.valueAt(time)) ?? ""; }
  /** the last version's text; null: none yet */
  head(): string | null { const c = this.h.committed(); return c && this.form.textOf(c); }
  same(a: string, b: string): boolean { return a === b || this.form.same(a, b); }
  // Wait for each write's outcome before making a patch based on it. Stores with synchronous
  // appends (and no appended method) need no wait.
  private pending: Promise<void> | null = null;
  private run(f: () => void | Promise<void>) {
    const p = this.pending ? this.pending.then(f) : f();
    if (p) {
      const done = p.catch(() => {}).finally(() => { if (this.pending === done) this.pending = null; });
      this.pending = done;
    }
    return p;
  }
  /** The last Clear, as far as this log knows. */
  get mark(): Mark { return this.h.store.mark ?? NEVER; }
  /** …the one made here */
  own: Mark | null = null;
  /** (`since`: what it's made of is from after that Clear. There was another: nothing is done, and who asked for it begins again) */
  private turn(since: Mark | undefined, f: () => void | Promise<void>) { return this.run(() => { if (!since || since === this.mark) return f(); }); }
  /** The versions read again, if they were cleared elsewhere and this tab wasn't told. */
  look() { return this.run(async () => { if (await this.h.store.changedSince?.(this.h.versions().at(-1)?.time)) { await this.h.init(); this.h.emit(); } }); }
  private dated<T>(at: number | undefined, f: () => T): T { this.made = at ?? null; try { return f(); } finally { this.made = null; } }
  problem = "";
  private commit(d: Doc, by?: By) {
    const env = this.h.commit(d, by && Object.keys(by).length ? by : undefined);
    if (env && this.made !== null) this.times.set(env.time, this.made);
    if (!env || !this.h.store.appended) return;
    return this.h.store.appended(env.time).then(async (out) => {
      if (out.kept) {
        if (this.problem) { this.problem = ""; this.h.emit(); }
        return;
      }
      // A transaction can abort after append accepted it. Drop the tentative patch and
      // start the next change from the stored history, even if it edits a different line.
      // (cleared meanwhile: not a problem of the storage's)
      if (!out.cleared) this.problem = "TimeTravel couldn't keep this change in browser storage.";
      await this.h.init();
      this.h.emit();
    });
  }
  private put(text: string, by?: By) {
    const c = this.h.committed(), was = c && this.form.textOf(c);
    // (no text yet, and an empty one: a version all the same)
    if (!c || (was !== null && this.same(was, text))) return;
    const d = this.form.put(c, text);
    if (d) return this.commit(d, by);
  }
  /** the last text the file is known to have had, and the version it is */
  private its: { text: string; time: string | null; mark: Mark } | null = null;
  private get file() { return this.its?.mark === this.mark ? this.its : null; }
  private set file(f: { text: string; time: string | null } | null) { this.its = f && { ...f, mark: this.mark }; }
  /** The file had this text, after the last one it's known to have had: a version, unless one since then has it (what was typed
   *  here, and written). `at`: when; `now`: it has it now, as the last version says too. */
  had(text: string, by: By, at?: number, since?: Mark, now = at !== undefined) {
    return this.turn(since, () => this.dated(at ?? by.at, () => {
      const f = this.file, all = this.h.versions().slice(-BACK);
      if (!now) {
        if (f && this.same(f.text, text)) return;
        const since = all.slice(all.findIndex((v) => v.time === f?.time) + 1).find((v) => this.same(this.textAt(v.time), text));
        if (since) return void (this.file = { text, time: since.time });
      }
      const p = this.put(text, by), is = () => { this.file = { text, time: this.h.versions().at(-1)?.time ?? null }; };
      return p ? p.then(is) : is();
    }));
  }
  /** Whether a text is one of the last versions. */
  has(text: string): boolean { return this.h.versions().slice(-BACK).some((v) => this.same(this.textAt(v.time), text)); }
  /** What the file had as this page opened it, a version if it isn't one: changed since the last one, or the first. */
  begin(text: string, by: By | null, at?: number, since?: Mark) {
    return this.turn(since, () => this.dated(at, () => {
      if (!this.fresh) return;
      this.fresh = false;
      const head = this.head(), is = () => { this.file = { text, time: this.h.versions().slice(-BACK).findLast((v) => this.same(this.textAt(v.time), text))?.time ?? null }; };
      is();
      if (head !== null && this.same(head, text)) return;
      // (one of the versions, and the last was made since the file had it: another tab has it open, and went on from there. Had
      //  after that one was made, it was put back elsewhere, and what is typed now is made on it, not on that one)
      if (head !== null && (this.versions().at(-1)?.ms ?? 0) >= (at ?? Date.now()) && this.has(text)) return;
      const p = this.put(text, head === null ? by ?? undefined : by ?? { elsewhere: true });
      return p ? p.then(is) : is();
    }));
  }
  /** What the person made of `base`: put together with what another tab kept meanwhile. */
  typed(text: string, base: string, at?: number, since?: Mark) {
    return this.turn(since, () => this.dated(at, () => {
      const c = this.h.committed(), head = this.head();
      const theirs = () => { const v = this.h.versions().at(-1), by = v && this.byOf(v.time); return !this.form.joins && !!(by?.elsewhere || by?.author); };
      if (!this.problem && c && head !== null && !this.same(head, base) && !this.same(head, text) && !theirs()) {
        const m = this.form.merged(c, text, base);
        if (m) return this.commit(m);
      }
      return this.put(text);
    }));
  }
  /** The file's text as it is now, whoever changed it. */
  came(text: string, by: By, at?: number, since?: Mark) { return this.turn(since, () => this.dated(at, () => this.put(text, by))); }
  /** Every version forgotten but the text as it is now. (One that is shown while the file is read may be another than the file
   *  has: begin() still tells which, if it didn't before.) */
  async clear(text: string, check?: () => Promise<number | void>) {
    await this.run(async () => {
      const c = this.h.committed();
      await this.h.clear(check, c && this.form.put(c, text));
      this.own = this.mark;
      // Another edit (or Clear) may already follow the first version by the time init finishes.
      if (!this.h.versions().length) await this.put(text);
      if (this.head() === text) this.file = { text, time: this.h.versions().at(-1)?.time ?? null };
    });
  }
  async close() { await this.pending; await this.h.store.appending; this.h.close(); }
}
