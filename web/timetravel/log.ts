// A text file's history: its versions as patches of one record {type: "text", text} (web/notebook/patch-history.js, the
// notebooks' and the boards'), the text patched character by character. Or a whiteboard's, whose file is open beside a chat:
// the records of the board page's own history (board-form.ts); or a space's (space-form.ts).
import { mergeText, resolveText } from "../workspace/review/merge3";
import type { By } from "./text-history";

export type Doc = { get(w: object): any[]; getOne(w: object): any; set(r: object): Doc; withRecords?(l: object[]): Doc };
export type Version = { time: string; ms: number; index: number; by: By };
type Patches = {
  init(): Promise<unknown>; on(f: () => void): () => void; committed(): Doc | null; commit(d: Doc, meta?: object): { time: string } | null; emit(): void; metaOf(t: string): unknown;
  versions(): { time: string; ms: number; index: number }[]; valueAt(t: string): Doc; earlier(): number; back(n: number): Promise<void>; clear(check?: () => Promise<void>): Promise<void>; close(): void;
  store: { appending?: Promise<unknown>; appended?(time: string): Promise<{ kept?: true; refused?: string }> };
};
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
  /** whether two texts are the same file */
  same(a: string, b: string): boolean;
};
export const TEXT: Form = {
  schema: { primaryKeys: ["type"], stringCols: ["text"] },
  put: (c, text) => c.set({ type: "text", text }),
  // (by lines)
  merged(c, text, base) { const m = mergeText(base, text, TEXT.textOf(c) ?? ""); return m.conflicts ? null : TEXT.put(c, resolveText(m, {})); },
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
  /** `form`: none, a text */
  constructor(mod: HistoryModule, store: object, private form: Form = TEXT) {
    // A clear in another tab makes PatchHistory reopen the store. Queue that reload with our
    // edits so none runs while there is no document, and close waits for the reload too.
    const ordered = new Proxy(store, { get: (target, key) => {
      const value = Reflect.get(target, key);
      if (typeof value !== "function") return value;
      if (key === "append") return (env: object, ...more: unknown[]) => value.call(target, this.made === null ? env : { ...env, wall: this.made }, ...more);
      if (key === "onClear") return (reload: () => Promise<void>) => value.call(target, () => this.run(reload));
      return value.bind(target);
    } });
    // (from its end: a text of a hundred thousand versions has a first edit too)
    this.h = new mod.PatchHistory(ordered, mod.createImmerDbCodec(form.schema), { recent: true });
  }
  async init() { await this.h.init(); return this; }
  on(f: () => void) { return this.h.on(f); }
  versions(): Version[] { return this.h.versions().map((v) => { const by = (this.h.metaOf(v.time) ?? {}) as By; return { ...v, by, ms: Number.isFinite(by.at) ? by.at! : v.ms }; }); }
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
  private dated<T>(at: number | undefined, f: () => T): T { this.made = at ?? null; try { return f(); } finally { this.made = null; } }
  problem = "";
  private commit(d: Doc, by?: By) {
    const env = this.h.commit(d, by && Object.keys(by).length ? by : undefined);
    if (!env || !this.h.store.appended) return;
    return this.h.store.appended(env.time).then(async (out) => {
      if (out.kept) {
        if (this.problem) { this.problem = ""; this.h.emit(); }
        return;
      }
      // A transaction can abort after append accepted it. Drop the tentative patch and
      // start the next change from the stored history, even if it edits a different line.
      this.problem = "TimeTravel couldn't keep this change in browser storage.";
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
  /** What the file had as this page opened it, a version if it isn't one: changed since the last one, or the first. */
  begin(text: string, by: By | null, at?: number) {
    return this.run(() => this.dated(at, () => {
      if (!this.fresh) return;
      this.fresh = false;
      const head = this.head();
      if (head !== null && this.same(head, text)) return;
      // (one of the versions, not the last: another tab has it open, and went on from there)
      if (head !== null && this.h.versions().slice(-BACK).some((v) => this.same(this.textAt(v.time), text))) return;
      return this.put(text, head === null ? by ?? undefined : by ?? { elsewhere: true });
    }));
  }
  /** What the person made of `base`: put together with what another tab kept meanwhile. */
  typed(text: string, base: string, at?: number) {
    return this.run(() => this.dated(at, () => {
      const c = this.h.committed(), head = this.head();
      if (!this.problem && c && head !== null && !this.same(head, base) && !this.same(head, text)) {
        const m = this.form.merged(c, text, base);
        if (m) return this.commit(m);
      }
      return this.put(text);
    }));
  }
  /** The file's text as it is now, whoever changed it. */
  came(text: string, by: By, at?: number) { return this.run(() => this.dated(at, () => this.put(text, by))); }
  /** Every version forgotten but the text as it is now. */
  async clear(text: string, check?: () => Promise<void>) { await this.run(async () => { await this.h.clear(check); this.fresh = false; await this.put(text); }); }
  async close() { await this.pending; await this.h.store.appending; this.h.close(); }
}
