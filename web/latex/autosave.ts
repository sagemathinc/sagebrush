// The LaTeX editor saves as you type (William, Nov 2, U8: "a user should never see 'Leave this file without saving
// your changes?', have to explicitly find and click a 'Save' button"; plan U8 r6, on top of #599).
//
//   - Every edit is durable at once: a draft of the editor's text, bound to the file (fid) and to this editor
//     (writerId, a fresh random id per editor instance, so two tabs never share or replace a draft), written before
//     anything asynchronous (drafts.ts: localStorage, synchronously; a draft too large for it goes to IndexedDB, durable
//     when its transaction completes; William: "Never prompt; accept that tiny risk for >2 MB files").
//   - The file is written 800 ms after the last edit, and at once on flush (blur, hidden, pagehide, a switch, Ctrl+S):
//     one write at a time, by the page's own save (page.ts, #599: compare-and-swap on the revision its saved text came
//     from), of the text as it is when the write starts. Its acknowledgement removes this writer's drafts up to that
//     write's gen only: edits made since stay pending and get the next write.
//   - A draft goes for one of two reasons only (retire()): its text was written (the last text of this editor's own;
//     exactly its text, of one recovered from another editor), or the person undid it, back to the file's text. "Saved" is
//     said only where the file has what is shown and no such draft is left (clean(), show()); with one left: "left".
//   - A change made elsewhere is the page's (#599): followed with nothing pending; with edits pending, its bar asks
//     (Keep mine, Use theirs) and nothing is written meanwhile ("blocked"). Settled, the page says so (settled()).
//   - A write that fails (storage full, the file gone or replaced) is the one state that keeps a prompt on leaving;
//     its edits stay in the editor and in the draft, and are written again on the next edit or flush.
//   - After dispose (the editor closed or switched), nothing of the UI changes.
// Pure logic over injected I/O, timers and draft stores: test-latex-autosave.mjs runs it with fakes.

export const DEBOUNCE_MS = 800;

export interface Draft { fid: string; writerId: string; gen: number; path: string; baseRev: number; text: string; t: number;
  /** turned down: put in an editor on opening, and undone there. Never put in one again without asking */
  down?: 1 }

/** Where drafts are kept (drafts.ts; a fake in the tests). `put` is synchronous when it returns true (durable now),
 * else it returns the promise of the write that makes it durable (a large draft). `drop` removes this writer's
 * drafts whose gen is at most `upTo`, checked at the time of the removal. */
export interface DraftStore {
  put(d: Draft): true | Promise<void>;
  drop(fid: string, writerId: string, upTo: number): Promise<void>;
  all(fid: string): Promise<Draft[]>;
}

export interface SaverIO {
  /** The page's save of exactly this text: "saved"; "blocked" (a change made elsewhere is being asked about, or a
   * choice in its bar is under way: nothing written); "readonly" (this file can't be saved here, the banner says why:
   * nothing written, no prompt); throws for a refusal, its message the reason. */
  write(text: string): Promise<"saved" | "blocked" | "readonly">;
  /** Keep `text` as a version of this file, without writing the file (fid-checked). */
  keepVersion(text: string): Promise<void>;
  /** Why nothing typed now may be kept for this file, not even a draft (another account was signed in here since it was
   * opened); null: it may. */
  shut?(): string | null;
}

export type SaveState = { k: "saved" } | { k: "edited" } | { k: "saving" } | { k: "blocked" } | { k: "readonly" } | { k: "left" } | { k: "failed"; why: string };

export interface SaverUI {
  text(): string;
  /** Edits not written: the editor's text isn't the one last saved or read (the page's own baseline) */
  dirty(): boolean;
  /** The revision the page's baseline is of */
  rev(): number;
  /** A change made elsewhere being asked about, or a choice in its bar under way */
  blocked(): boolean;
  /** The bar's choice under way (it may write the file itself): done when it is over; null when none is */
  acting(): Promise<unknown> | null;
  /** A recovered draft put in the editor, as an edit of the person's (not saved) */
  adopt(text: string): void;
  /** A recovered draft made on an older revision than the file's: the page's bar asks, as for a change elsewhere */
  stale(): void;
  readOnly(on: boolean): void;
  state(s: SaveState): void;
}

export interface Timers { set(f: () => void, ms: number): unknown; clear(h: unknown): void }

/** What an error says, for the save line */
export const errorText = (e: any): string => String(e?.message ?? e).slice(0, 200);

export class AutoSaver {
  gen = 0;
  private writing: Promise<boolean> | null = null;
  private timer: unknown = null;
  disposed = false;
  state: SaveState = { k: "saved" };
  /** whether the last edit's draft is durable (a large one: when its transaction completes) */
  private putting: Promise<boolean> = Promise.resolve(true);

  private draftError?: string;
  // An undo can match the old baseline while an earlier save or Keep mine is
  // replacing it. Only an acknowledged save makes that edit safe to forget.
  private savedGen = 0;
  /** another writer's draft put in the editor, until the file has its text or it's turned down; `undo`: the file is still the
   * one it was put over, so going back to that text undoes it; `copied`: this writer's own has it, its first one is gone */
  private adopted?: Draft;
  private undo = false;
  private copied = false;
  /** whether a draft turned down is on record: marked, or kept as a version */
  private turned: Promise<boolean> = Promise.resolve(true);
  /** the gen of this writer's own draft, 0: none is kept */
  private own = 0;
  /** drafts found on open that are in this browser still */
  private others = 0;

  constructor(private io: SaverIO, private drafts: DraftStore, readonly id: { fid: string; writerId: string; path: () => string },
    private ui: SaverUI, private timers: Timers, private now: () => number = Date.now) {}

  private show(s: SaveState) {
    // A conflict stops the file write. If the browser couldn't keep a copy either, the
    // leave warning is still needed until the file or the next draft is durable.
    if (s.k === "saved") { this.savedGen = this.gen; this.draftError = undefined; if (this.own || this.adopted || this.others) s = { k: "left" }; }
    if (this.draftError && (s.k === "blocked" || s.k === "readonly" || s.k === "edited")) s = { k: "failed", why: this.draftError };
    this.state = s; if (!this.disposed) this.ui.state(s);
  }
  /** Leaving must also wait when an undo matches a baseline that is about to change. */
  get pending(): boolean { return !!this.writing || this.gen !== this.savedGen || this.ui.dirty(); }
  /** What is being written now, by the saver or by the bar's choice */
  private under() { return this.writing ?? this.ui.acting(); }
  get failed(): boolean { return this.state.k === "failed" || !!this.draftError; }
  private fail(why: string) { this.show({ k: "failed", why }); }
  /** A writer's drafts of this file up to gen `upTo` removed (its own) */
  private drop(upTo: number, writer = this.id.writerId) { return this.drafts.drop(this.id.fid, writer, upTo).catch(() => {}); }
  private stop() { if (this.timer !== null) this.timers.clear(this.timer); this.timer = null; }
  private schedule() {
    this.stop();
    this.timer = this.timers.set(() => { this.timer = null; void this.flush(); }, DEBOUNCE_MS);
  }

  /** After each edit of the person's: a new gen, its draft durable now, the write scheduled. */
  edited(): void {
    if (this.disposed) return;
    const g = ++this.gen, text = this.ui.text();
    // (the draft from before that stays as it is, the next page's to recover)
    const why = this.io.shut?.();
    if (why) { this.putting = Promise.resolve(false); this.fail(why); return; }
    this.draftError = undefined;
    // An undo to the saved text retires the previous draft even if storage is full. A write
    // or conflict choice in progress may change that baseline, so keep drafting through it.
    if (!this.writing && !this.ui.blocked() && !this.ui.dirty()) { this.clean(); return; }
    const d: Draft = { fid: this.id.fid, writerId: this.id.writerId, gen: g, path: this.id.path(), baseRev: this.ui.rev(), text, t: this.now() };
    const kept = (e: unknown) => {
      if (g !== this.gen || g === this.savedGen) return;
      this.draftError = "this browser couldn't keep a copy of your edits (" + errorText(e) + ")";
      this.fail(this.draftError);
    };
    try {
      const r = this.drafts.put(d);
      this.own = g;
      this.putting = r === true ? Promise.resolve(true) : r.then(() => true, (e) => (kept(e), false));
    } catch (e) {
      // A full localStorage needn't prevent the file write.
      kept(e); this.putting = Promise.resolve(false);
    }
    if (this.ui.blocked()) { this.show({ k: "blocked" }); return; }
    if (!this.failed) this.show({ k: "edited" });
    this.schedule();
  }

  /** Write what is pending now (Ctrl+S, blur, hidden, pagehide, a switch, the debounce): true once the editor's text
   * as of this call is written (or nothing was pending), false if a write failed or the page's bar is asking. */
  async flush(): Promise<boolean> {
    this.stop();
    for (;;) {
      if (this.writing) { await this.writing; continue; }
      if (this.ui.blocked()) { this.show({ k: "blocked" }); return false; }
      if (!this.ui.dirty()) { this.clean(); return true; }
      this.writing = this.writeOnce();
      const ok = await this.writing;
      this.writing = null;
      if (!ok) return ok;
      // (typed during the write: the next one scheduled, as after any edit; nothing typed: written, Saved)
      if (!this.ui.dirty()) this.clean();
      else if (!this.disposed && this.timer === null) this.schedule();
      return true;
    }
  }

  private async writeOnce(): Promise<boolean> {
    const g = this.gen, text = this.ui.text();
    this.show({ k: "saving" });
    let r: "saved" | "blocked" | "readonly";
    try { r = await this.io.write(text); }
    catch (e: any) {
      // (refused, and the text is the file's again meanwhile: nothing is unsaved)
      if (!this.ui.dirty()) return true;
      this.fail(errorText(e)); return false;
    }
    if (r !== "saved") { this.show({ k: r }); return false; }
    await this.retire(g, text);
    return true;
  }

  /** The drafts done with go: this writer's up to `upTo`, and the recovered one if `text`, just written, is its very text, or
   * was typed on from it. Without `text`, the file's own text is shown again: if it was put over that one, it's turned down. (One
   * its own tab has written since is newer, and stays.) */
  private async retire(upTo: number, text?: string): Promise<void> {
    const d = this.adopted, own = this.drop(upTo);
    if (upTo >= this.own) this.own = 0;
    if (d && text === undefined) { if (this.undo) this.turnDown(d); }
    else if (d && (text === d.text || this.copied)) { this.adopted = undefined; await this.drop(d.gen, d.writerId); }
    else this.undo = false;
    await own;
  }
  /** A recovered draft the person undid isn't put back by itself again, nor deleted: it's marked, and kept as a version, and
   * goes only then. Neither possible: not saved, so leaving asks. */
  private turnDown(d: Draft): void {
    if (this.io.shut?.()) return;
    this.adopted = undefined;
    const mark = async () => { await this.drafts.put({ ...d, t: this.now(), down: 1 }); };
    this.turned = Promise.any([mark(), this.io.keepVersion(d.text).then(() => { void this.drop(d.gen, d.writerId); })]).then(() => true, (e) => {
      this.adopted ??= d; this.fail("the draft found on opening couldn't be kept (" + errorText(e.errors[1]) + ")"); return false;
    });
  }

  /** The editor shows the file's text, nothing being written: no draft of it is left, also of a text typed and undone
   * while a write was under way (the later one's put may have failed), else the next page would put it over the file; then
   * Saved. With another account in (shut) they stay. Not waited for: a switch never hangs on the browser's database, and
   * the next page's read of it comes after the removal. */
  private clean(): void {
    if (this.gen && !this.io.shut?.()) void this.retire(this.gen);
    this.show({ k: "saved" });
  }

  /** The page's bar is asking: nothing written until it is settled. */
  held(): void {
    this.stop();
    this.show({ k: "blocked" });
  }

  /** The page's baseline moved to the editor's text at gen `upTo` (theirs taken, Keep mine written, a change
   * followed), `text` written by the page (in the file, or in the copy beside it): the drafts done with go; what is
   * still pending is written next. */
  settled(upTo = this.gen, text?: string): void {
    if (this.disposed || this.io.shut?.()) return;
    void this.retire(upTo, text);
    if (this.ui.dirty()) { this.show({ k: "edited" }); this.schedule(); } else this.clean();
  }

  /** On open: the drafts of this file that edits never reached it (any writer: another tab, a closed one). One: put
   * in the editor and written (made on an older revision: the page's bar asks first, nothing written). Several: each
   * kept as a version first, none chosen; their count returned. Drafts equal to the file are dropped. The editor is
   * read-only until this is resolved (the correctness review U8-RECOVERY-1), and a draft never replaces text edited meanwhile. */
  async recover(savedText: string): Promise<{ recovered: number; kept: number }> {
    const gen0 = this.gen, none = { recovered: 0, kept: 0 };
    this.ui.readOnly(true);
    try {
      const all = await this.drafts.all(this.id.fid).catch(() => [] as Draft[]);
      // (another account was in since: all of them stay as they are, for the next page)
      if (this.io.shut?.()) return none;
      // (per writer, its highest gen)
      const best = new Map<string, Draft>();
      for (const d of all) if (d.writerId !== this.id.writerId && !(best.get(d.writerId)!?.gen >= d.gen)) best.set(d.writerId, d);
      const live = [...best.values()].filter((d) => d.text !== savedText);
      for (const d of best.values()) if (d.text === savedText) await this.drop(d.gen, d.writerId);
      if (this.disposed || !live.length || this.io.shut?.()) return none;
      if (live.length === 1 && this.gen === gen0 && !this.ui.blocked()) {
        const d = live[0];
        // (made on an older revision: the bar first, before anything waits, so no write can go out before the person
        //  chooses (the correctness review U8-RECOVERY-2))
        if (d.down || d.baseRev !== this.ui.rev()) this.ui.stale();
        this.ui.adopt(d.text);
        this.adopted = d; this.undo = true; this.copied = false;
        this.edited();
        // (the text now in this writer's draft: the other writer's dropped once that is durable. No room for it: written
        //  to the file now, as it is, before anything is typed over it. One turned down before stays, marked, until the
        //  bar is answered)
        if (!(await this.putting)) void this.flush();
        else if (this.adopted === d) { this.copied = true; if (!d.down) await this.drop(d.gen, d.writerId); }
        return { ...none, recovered: 1 };
      }
      // (several, or an edit made meanwhile: each kept as a version, none chosen)
      let kept = 0;
      for (const d of live) {
        if (this.io.shut?.()) break;
        try { await this.io.keepVersion(d.text); await this.drop(d.gen, d.writerId); kept++; } catch {}
      }
      if (!this.io.shut?.() && (this.others = live.length - kept)) void this.flush();
      return { ...none, kept };
    } finally { if (!this.disposed) this.ui.readOnly(false); }
  }

  /** Before a controlled close or switch is released (the correctness review U8-DURABLE-CLOSE-1): the latest edit either written (an
   * acknowledged save, nothing pending) or durable as a draft of the current gen, the latest put waited for (a large
   * draft's IndexedDB write). A newer edit made meanwhile is settled too. False when neither: the write didn't happen
   * (blocked, read-only, refused) and the draft's put failed, so the edit lives only in the editor. */
  async settle(): Promise<boolean> {
    // (whatever is being written ends first, by whoever began it: a write, its retry, the bar's choice; an edit's text is
    //  tried once)
    for (let tried = -1; ;) {
      const g = this.gen, on = this.under();
      if (on) { await on; continue; }
      if ((this.pending || this.failed) && !this.ui.blocked() && tried !== g) { tried = g; await this.flush(); continue; }
      const safe = await (this.pending ? this.putting : this.turned);
      if (this.gen === g && !this.under()) return safe;
    }
  }

  /** The editor is closing: settled first (written, or durable in its draft); no UI change after. */
  async dispose(): Promise<boolean> {
    try { return await this.settle(); } finally { this.disposed = true; this.stop(); }
  }
}
