// A text file's history: its versions as patches of one record {type: "text", text} (web/notebook/patch-history.js, the
// notebooks' and the boards'), the text patched character by character. Or a whiteboard's, whose file is open beside a chat:
// the records of the board page's own history (board-form.ts); or a space's (space-form.ts).
import { mergeText, resolveText } from "../workspace/review/merge3";
import type { By } from "./text-history";

export type Doc = { get(w: object): any[]; getOne(w: object): any; set(r: object): Doc; withRecords?(l: object[]): Doc };
export type Version = { time: string; ms: number; index: number; by: By };
type Patches = {
  init(): Promise<unknown>; on(f: () => void): () => void; committed(): Doc | null; commit(d: Doc, meta?: object): unknown; metaOf(t: string): unknown;
  versions(): { time: string; ms: number; index: number }[]; valueAt(t: string): Doc; earlier(): number; back(n: number): Promise<void>; clear(): Promise<void>; close(): void;
  store: { appending?: Promise<unknown> };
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
  /** `form`: none, a text */
  constructor(mod: HistoryModule, private store: unknown, private form: Form = TEXT) {
    // (from its end: a text of a hundred thousand versions has a first edit too)
    this.h = new mod.PatchHistory(store, mod.createImmerDbCodec(form.schema), { recent: true });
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
  private put(text: string, by?: By) {
    const c = this.h.committed(), was = c && this.form.textOf(c);
    // (no text yet, and an empty one: a version all the same)
    if (!c || (was !== null && this.same(was, text))) return;
    const d = this.form.put(c, text);
    if (d) this.h.commit(d, by && Object.keys(by).length ? by : undefined);
  }
  /** What the file had as this page opened it, a version if it isn't one: changed since the last one, or the first. */
  begin(text: string, by: By | null) {
    if (!this.fresh) return;
    this.fresh = false;
    const head = this.head();
    if (head !== null && this.same(head, text)) return;
    // (one of the versions, not the last: another tab has it open, and went on from there)
    if (head !== null && this.h.versions().slice(-BACK).some((v) => this.same(this.textAt(v.time), text))) return;
    this.put(text, head === null ? by ?? undefined : by ?? { elsewhere: true });
  }
  /** What the person made of `base`: put together with what another tab kept meanwhile. */
  typed(text: string, base: string) {
    const c = this.h.committed(), head = this.head();
    if (c && head !== null && !this.same(head, base) && !this.same(head, text)) {
      const m = this.form.merged(c, text, base);
      if (m) return void this.h.commit(m);
    }
    this.put(text);
  }
  /** The file's text as it is now, whoever changed it. */
  came(text: string, by: By) { this.put(text, by); }
  /** Every version forgotten but the text as it is now. */
  async clear(text: string) { await this.h.clear(); this.fresh = false; this.put(text); }
  async close() { await this.h.store.appending; this.h.close(); }
}
