// A board's code items in several languages (William's item 16, option A):
// an item may say its own `mode`; else it is the board's.  Each language
// the board uses has an interpreter of its own (a BoardCode: code.ts), made
// when an item in it is first given to run, at most MAX_LANGUAGES of them.
// Nothing crosses languages: an item shares names, and so runs in order and
// reruns reactively, only with the items of its own language; a name
// defined in another is that language's ordinary undefined name.  To the
// board this is one engine, as BoardCode is (mount.ts): each call goes to
// the language of the items it names.

import { LANGUAGE_NAMES as NAMES, type BoardMode } from "./doc";
import { isFallbackMode } from "../notebook/fallback-kernel.js";
import { BOARD_SEED, BoardCode, type CheckOps, type CodeState } from "./code";
import { DOC_CAP, ENTRY_MAX, sizeOf, type CachedOutputs, type OutputCache } from "./outcache";
import type { Preview } from "./preview";

/** at most this many interpreters (languages) for one board */
export const MAX_LANGUAGES = 4;

type Item = { id: string; code: string; preview?: Preview; mode?: BoardMode };

export class BoardCodes {
  /** a cell's output or state changed */
  onChange: (() => void) | null = null;
  /** items that ran (after each run, of any language) */
  onRan: ((ids: string[]) => void) | null = null;
  /** why a language's interpreter could not start, or why one wasn't made */
  error: string | null = null;
  /** a language's interpreter could not start (made as its items first came:
   * after `ready`, which is only the interpreters made so far) */
  onError: ((why: string) => void) | null = null;
  /** a language's interpreter is ready (its highlighter with it: code shown
   * before it was is shown again, UI-C5A-1) */
  onReady: ((mode: BoardMode) => void) | null = null;
  /** the board's output cache, and its name for the board shown: every language's (code.ts) */
  private cacheSet: OutputCache | null = null;
  private cacheIdSet: string | null = null;
  get cache() { return this.cacheSet; }
  set cache(c: OutputCache | null) { this.cacheSet = c; for (const e of this.engines.values()) e.cache = c; }
  get cacheId() { return this.cacheIdSet; }
  set cacheId(id: string | null) { this.cacheIdSet = id; for (const e of this.engines.values()) e.cacheId = id; }
  private engines = new Map<BoardMode, BoardCode>();
  private modeOf = new Map<string, BoardMode>();
  private switched = new Set<string>();
  // (a write that waits for approval: each language's items as it has them, and whose outputs are not of them)
  private waiting = new Map<BoardMode, { id: string; code: string }[]>();
  private waitingSeed = BOARD_SEED;
  private outdated = new Set<string>();
  // (the document the last sync was of: its cache id)
  private syncedDoc: string | null | undefined = undefined;
  private pictures: unknown = null;
  private previewMsSet: number | null = null;
  private cacheMsSet: number | null = null;
  // (refused: a language past MAX_LANGUAGES; its items' state is "error", and their text says why)
  private refused = new Map<string, string>();

  /** @param make an interpreter for a language (the host's: page.ts) */
  constructor(private make: (mode: BoardMode) => BoardCode, private fallbacks = () => false, private hasChecks = () => false) {}

  /** Show the reason even if the rest of the board is waiting for approval.
   * No interpreter or runtime is started for an unavailable language. */
  refuseUnavailable(items: { id: string; mode?: BoardMode }[], mode: BoardMode) {
    this.refused.clear();
    if (this.fallbacks()) return;
    for (const it of items) {
      const m = it.mode ?? mode;
      if (isFallbackMode(m)) this.refused.set(it.id, `${NAMES[m]} can't run here. Open this board on the website to run it.`);
    }
  }

  /** the languages' engines, ready (none yet: true; false if any could not start) */
  get ready(): Promise<boolean> {
    const es = [...this.engines.values()];
    return Promise.all(es.map((e) => e.ready)).then((oks) => oks.every(Boolean));
  }
  /** Keep approved outputs while a write waits. Compare each edit with the last
   * sync, so switching back before approval also restores the original state.
   * An output of other code than the board now shows is stale. */
  hold(items: { id: string; code: string; mode: BoardMode }[], seed = BOARD_SEED) {
    const keep = new Set<BoardMode>();
    this.switched.clear();
    this.waiting.clear();
    this.waitingSeed = seed;
    for (const { id, code, mode } of items) {
      const before = this.modeOf.get(id);
      if (before === mode) keep.add(mode);
      else if (before !== undefined) this.switched.add(id);
      (this.waiting.get(mode) ?? this.waiting.set(mode, []).get(mode)!).push({ id, code });
    }
    this.retain(keep);
    this.compare();
  }
  // (again as an engine's items change: the last approved sync may still be on its way to it)
  private compare() {
    this.outdated.clear();
    if (this.waiting.size) for (const [m, e] of this.engines) for (const id of e.outdated(this.waiting.get(m) ?? [], this.waitingSeed)) this.outdated.add(id);
    for (const e of this.engines.values()) e.markOutdated(this.outdated);
  }
  private engine(mode: BoardMode, make = true): BoardCode | null {
    let e = this.engines.get(mode);
    if (e || !make) return e ?? null;
    e = this.make(mode);
    e.mode = mode;
    e.onChange = () => { this.compare(); this.onChange?.(); };
    e.onRan = (ids) => this.onRan?.(ids);
    e.onHeld = () => this.onHeld?.();
    e.allow(this.digest);
    e.cache = this.cache;
    e.cacheId = this.cacheId;
    if (this.pictures !== null) e.usePictures(this.pictures);
    if (this.previewMsSet !== null) e.previewMs = this.previewMsSet;
    if (this.cacheMsSet !== null) e.cacheMs = this.cacheMsSet;
    e.ready.then((ok) => {
      if (this.engines.get(mode) !== e) return;
      if (ok) { this.onReady?.(mode); return; }
      if (!e!.error) return;
      // (named by its language only when the board has another)
      const why = this.engines.size > 1 ? `${NAMES[mode]}: ${e!.error}` : e!.error;
      this.error ??= why;
      this.onError?.(why);
    });
    this.engines.set(mode, e);
    return e;
  }
  private of(id: string): BoardCode | null {
    const m = this.modeOf.get(id);
    return m ? this.engines.get(m) ?? null : null;
  }
  // (ids by their languages' engines, in their order)
  private split(ids: string[]): Map<BoardCode, string[]> {
    const out = new Map<BoardCode, string[]>();
    for (const id of ids) { const e = this.of(id); if (e) (out.get(e) ?? out.set(e, []).get(e)!).push(id); }
    return out;
  }

  /**
   * The board's code items, in reading order, each in its language (its
   * own, or `mode`, the board's): each language's engine is given its
   * items, in that order (one made for a language first used, past
   * MAX_LANGUAGES none: those items say so); an engine whose language
   * has no items left is closed.  Resolves to the ids run.
   */
  /** told when a language's sync was held at the gate (capability.ts): its worker unconfined, the code not approved */
  onHeld?: () => void;
  /** Whether every language's worker is the runner's sandboxed frame (none made yet: whether `planned` is). */
  confined(planned: boolean): boolean {
    const es = [...this.engines.values()];
    return es.length ? es.every((e) => e.confined()) : planned;
  }
  /** `digest` (capability.ts): what these items are, as approved or not; each language's engine checks it as it gives them. */
  // (the board's code as last given, by its digest: an engine made later, a Check's, starts with it)
  private digest: string | null = null;
  async sync(items: Item[], mode: BoardMode = "python", seed?: string, digest: string | null = null): Promise<string[]> {
    this.digest = digest;
    const parts = new Map<BoardMode, Item[]>();
    // (an item whose language changed, in the same document: its stored
    // preview is the other language's output, so it is not shown as this
    // one's, held unrun: it runs.  Another document's ids are not its own.)
    const was = this.syncedDoc === this.cacheIdSet ? new Map(this.modeOf) : new Map<string, BoardMode>();
    this.syncedDoc = this.cacheIdSet;
    this.refuseUnavailable(items, mode);
    for (const it of items) {
      if (this.refused.has(it.id)) continue;
      const m = it.mode ?? mode, before = was.get(it.id);
      const item = before !== undefined && before !== m && it.preview ? (({ preview: _, ...rest }) => rest)(it) : it;
      (parts.get(m) ?? parts.set(m, []).get(m)!).push(item);
    }
    this.modeOf.clear();
    // (what was marked while a write waited: shown as it is again, though nothing may run)
    const marked = this.switched.size + this.outdated.size > 0;
    this.switched.clear();
    this.waiting.clear();
    this.compare();
    // Checks also use the board language, even on a board of questions
    // alone. Reserve its slot, leaving creation to the first Check.
    if (!parts.has(mode) && !isFallbackMode(mode) && this.hasChecks()) parts.set(mode, []);
    const used = [...parts.keys()];
    // (the board's own language first, then in the order they come: those past the cap refused)
    used.sort((a, b) => (a === mode ? -1 : b === mode ? 1 : 0));
    const allowed = new Set(used.slice(0, MAX_LANGUAGES));
    // Free the slots before starting any new interpreters. A retired
    // language has no approval for another dispatch, even an empty sync.
    this.retain(allowed);
    const runs: Promise<string[]>[] = [];
    for (const [m, its] of parts) {
      if (!allowed.has(m)) {
        for (const it of its) this.refused.set(it.id, `${NAMES[m]} isn't run: a board runs at most ${MAX_LANGUAGES} languages`);
        continue;
      }
      if (!its.length && !this.engines.has(m)) continue;
      for (const it of its) this.modeOf.set(it.id, m);
      runs.push(this.engine(m)!.sync(its.map(({ mode: _, ...rest }) => rest), m, seed ?? BOARD_SEED, digest));
    }
    if (marked) this.onChange?.();
    return (await Promise.all(runs)).flat();
  }

  output(id: string, copy = false): HTMLElement | null {
    const r = this.refused.get(id);
    if (r) { const d = document.createElement("div"); d.className = "board-code-refused"; d.textContent = r; return d; }
    return this.of(id)?.output(id, copy) ?? null;
  }
  state(id: string): CodeState {
    if (this.refused.has(id)) return "error";
    const engine = this.of(id);
    if (engine && this.switched.has(id)) return "stale";
    const state = engine?.state(id) ?? "";
    // (one still running says so: its code may have to be stopped)
    return this.outdated.has(id) && !["queued", "running", "interrupted"].includes(state) ? "stale" : state;
  }
  text(id: string): string {
    return this.refused.get(id) ?? this.of(id)?.text(id) ?? "";
  }
  generation(id: string): number {
    return this.of(id)?.generation(id) ?? 0;
  }
  /** Tab's completions for code in `mode` (its interpreter's, if it runs: none is started for it) */
  complete(mode: BoardMode, before: string): Promise<{ matches: string[]; prefix: string } | null> {
    return this.engine(mode, false)?.complete(before) ?? Promise.resolve(null);
  }
  /** a code item's code, highlighted in its language */
  highlight(src: string, id: string): string | null {
    if (this.refused.has(id)) return null;
    const e = this.of(id) ?? [...this.engines.values()][0];
    return e?.highlight ? e.highlight(src) : null;
  }

  /** Whether its interpreters have these items as they are (a language refused has none). */
  holds(items: { id: string; code: string; mode: BoardMode }[]): boolean {
    const mine = items.filter((it) => !this.refused.has(it.id));
    return !this.waiting.size && mine.length === this.modeOf.size && mine.every((it) => this.modeOf.get(it.id) === it.mode) &&
      [...this.engines].every(([m, e]) => e.holds(mine.filter((it) => it.mode === m)));
  }
  /** Run these items, then what depends on them, each in its language. `may`: asked right before each is given (code.ts). */
  async run(ids: string[], may?: () => boolean): Promise<any> {
    const reports = await Promise.all([...this.split(ids)].map(([e, part]) => e.run(part, may)));
    return { ran: reports.flatMap((r) => (Array.isArray(r?.ran) ? r.ran : [])) };
  }
  /** Run every item: each language's, in the board's order. */
  async runAll(may?: () => boolean): Promise<any> {
    const reports = await Promise.all([...this.engines.values()].map((e) => e.runAll(may)));
    return { ran: reports.flatMap((r) => (Array.isArray(r?.ran) ? r.ran : [])) };
  }
  async idle(): Promise<void> {
    await Promise.all([...this.engines.values()].map((e) => e.idle()));
  }
  /** Its interpreters: something runs in one now, or has (they keep what it defined); "": none has started. */
  kernel(): "" | "running" | "idle" {
    for (const id of this.modeOf.keys()) if (["queued", "running"].includes(this.state(id))) return "running";
    return [...this.engines.values()].some((e) => e.live) ? "idle" : "";
  }
  interrupt() {
    for (const e of this.engines.values()) e.interrupt();
  }
  /** A board question's Check, whole, alone in its language's interpreter (BoardCode.exclusive; made if there is none yet). */
  exclusive<T>(mode: BoardMode, f: (ops: CheckOps) => Promise<T>): Promise<T | null> {
    const e = this.engine(mode);
    return e ? e.exclusive(f) : Promise.resolve(null);
  }
  /** Retire languages no longer in use without giving any engine new code. */
  private retain(allowed: Set<BoardMode>) {
    for (const [m, e] of this.engines) if (!allowed.has(m)) {
      this.engines.delete(m);
      e.close();
    }
  }
  close() {
    this.retain(new Set());
  }

  usePictures(budget: unknown) {
    this.pictures = budget;
    for (const e of this.engines.values()) e.usePictures(budget);
  }
  set previewMs(ms: number) { this.previewMsSet = ms; for (const e of this.engines.values()) e.previewMs = ms; }
  get previewMs() { return this.previewMsSet ?? [...this.engines.values()][0]?.previewMs ?? 0; }
  set cacheMs(ms: number) { this.cacheMsSet = ms; for (const e of this.engines.values()) e.cacheMs = ms; }
  get cacheMs() { return this.cacheMsSet ?? [...this.engines.values()][0]?.cacheMs ?? 0; }

  async previews(ids: string[]): Promise<Map<string, { preview: Preview | null; gen: number }>> {
    const maps = await Promise.all([...this.split(ids)].map(([e, part]) => e.previews(part)));
    return new Map(maps.flatMap((m) => [...m]));
  }
  async outputKeys(): Promise<Record<string, { key: string | null; ms: number | null; fromRoot: number; untimed: number; widget: boolean }> | null> {
    const all = await Promise.all([...this.engines.values()].map((e) => e.outputKeys()));
    if (all.every((k) => k === null) && all.length) return null;
    // (each id its own entry, __proto__ too: defined, not assigned, SEC-781-1)
    const out: Record<string, any> = {};
    for (const k of all) for (const [id, v] of Object.entries(k ?? {})) Object.defineProperty(out, id, { value: v, enumerable: true, writable: true, configurable: true });
    return out;
  }
  /** What a downloaded board carries (code.ts carry()): every language's,
   * the slowest first, at most DOC_CAP in all; with `expect`, only if each
   * language's items are as given (else null). */
  async carry(expect?: { mode: BoardMode; seed?: string; items: { id: string; code: string; mode?: BoardMode }[] }): Promise<CachedOutputs[] | null> {
    const got: (CachedOutputs[] | null)[] = [];
    for (const [m, e] of this.engines) {
      if (!expect) { got.push(await e.carry()); continue; }
      const items = expect.items.filter((it) => (it.mode ?? expect.mode) === m).map(({ id, code }) => ({ id, code }));
      got.push(await e.carry({ mode: m, seed: expect.seed, items }));
    }
    if (got.some((g) => g === null)) return null;
    const out = (got as CachedOutputs[][]).flat().sort((a, b) => b.total - a.total);
    let total = 0;
    return out.filter((e) => {
      const n = sizeOf(e.outputs);
      if (n > ENTRY_MAX || total + n > DOC_CAP) return false;
      total += n;
      return true;
    });
  }
}
