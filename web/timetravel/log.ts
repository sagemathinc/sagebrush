// A text file's history: its versions as patches of one record {type: "text", text} (web/notebook/patch-history.js, the
// notebooks' and the boards'), the text patched character by character.
import { mergeText, resolveText } from "../workspace/review/merge3";
import type { By } from "./text-history";

type Doc = { getOne(w: object): { text?: string } | undefined; set(r: object): Doc };
export type Version = { time: string; ms: number; index: number; by: By };
type Patches = {
  init(): Promise<unknown>; on(f: () => void): () => void; committed(): Doc | null; commit(d: Doc, meta?: object): unknown; metaOf(t: string): unknown;
  versions(): { time: string; ms: number; index: number }[]; valueAt(t: string): Doc; clear(): Promise<void>; close(): void;
  store: { appending?: Promise<unknown> };
};
export type HistoryModule = { PatchHistory: new (store: unknown, codec: unknown) => Patches; createImmerDbCodec(schema: object): unknown };
/** How far back a text is looked for as one of the versions (another tab's edits, made on it). */
const BACK = 50;

export class TextLog {
  private h: Patches;
  /** nothing was kept by this page yet: what the file had when it was opened may be newer than the last version */
  private fresh = true;
  constructor(mod: HistoryModule, private store: unknown) {
    this.h = new mod.PatchHistory(store, mod.createImmerDbCodec({ primaryKeys: ["type"], stringCols: ["text"] }));
  }
  async init() { await this.h.init(); return this; }
  on(f: () => void) { return this.h.on(f); }
  versions(): Version[] { return this.h.versions().map((v) => { const by = (this.h.metaOf(v.time) ?? {}) as By; return { ...v, by, ms: Number.isFinite(by.at) ? by.at! : v.ms }; }); }
  byOf(time: string): By { return (this.h.metaOf(time) ?? {}) as By; }
  textAt(time: string): string { return this.h.valueAt(time).getOne({ type: "text" })?.text ?? ""; }
  /** the last version's text; null: none yet */
  head(): string | null { return this.h.committed()?.getOne({ type: "text" })?.text ?? null; }
  private put(text: string, by?: By) {
    const c = this.h.committed();
    // (no text yet, and an empty one: a version all the same)
    if (!c || (c.getOne({ type: "text" })?.text ?? null) === text) return;
    this.h.commit(c.set({ type: "text", text }), by && Object.keys(by).length ? by : undefined);
  }
  /** What the file had as this page opened it, a version if it isn't one: changed since the last one, or the first. */
  begin(text: string, by: By | null) {
    if (!this.fresh) return;
    this.fresh = false;
    const head = this.head();
    if (head === text) return;
    // (one of the versions, not the last: another tab has it open, and went on from there)
    if (head !== null && this.h.versions().slice(-BACK).some((v) => this.textAt(v.time) === text)) return;
    this.put(text, head === null ? by ?? undefined : by ?? { elsewhere: true });
  }
  /** What the person made of `base`: put together with what another tab kept meanwhile, by lines. */
  typed(text: string, base: string) {
    const head = this.head();
    if (head !== null && head !== base && head !== text) {
      const m = mergeText(base, text, head);
      if (!m.conflicts) return this.put(resolveText(m, {}));
    }
    this.put(text);
  }
  /** The file's text as it is now, whoever changed it. */
  came(text: string, by: By) { this.put(text, by); }
  /** Every version forgotten but the text as it is now. */
  async clear(text: string) { await this.h.clear(); this.fresh = false; this.put(text); }
  async close() { await this.h.store.appending; this.h.close(); }
}
