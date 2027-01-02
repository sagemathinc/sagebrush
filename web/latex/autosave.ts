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
//   - A change made elsewhere is the page's (#599): followed with nothing pending; with edits pending, its bar asks
//     (Keep mine, Use theirs) and nothing is written meanwhile ("blocked"). Settled, the page says so (settled()).
//   - A write that fails (storage full, the file gone or replaced) is the one state that keeps a prompt on leaving;
//     its edits stay in the editor and in the draft, and are written again on the next edit or flush.
//   - After dispose (the editor closed or switched), nothing of the UI changes.
// Pure logic over injected I/O, timers and draft stores: test-latex-autosave.mjs runs it with fakes.

export const DEBOUNCE_MS = 800;

export interface Draft { fid: string; writerId: string; gen: number; path: string; baseRev: number; text: string; t: number;
  /** turned down (put in an editor on opening, and undone there), or asked about and not answered yet: never put in one again
   *  without asking, whatever version it names */
  down?: 1 | boolean }

/** Where drafts are kept (drafts.ts; a fake in the tests). `put` is synchronous when it returns true (durable now),
 * else it returns the promise of the write that makes it durable (a large draft); one marked `down` never replaces a
 * newer one of its writer. `drop` removes this writer's
 * drafts whose gen is at most `upTo`, checked at the time of the removal. */
export interface DraftStore {
  put(d: Draft): true | Promise<void>;
  drop(fid: string, writerId: string, upTo: number): Promise<void>;
  all(fid: string): Promise<Draft[]>;
  /** A removal of this writer's under way that nothing but its end makes sure of: a page gone before that would leave the
   *  draft to be found; null: none is. It rejects when it failed. */
  ending?(fid: string, writerId: string): Promise<void> | null;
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

export type SaveState = { k: "saved" } | { k: "edited" } | { k: "saving" } | { k: "blocked" } | { k: "readonly" } | { k: "failed"; why: string };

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
  /** a write was refused, and the file not looked at since: whether the editor's text is in it isn't known, so nothing is
   * said to be saved and no draft goes, also when the text is put back as it was, till the page has read it (settled) */
  unread = false;
  disposed = false;
  state: SaveState = { k: "saved" };
  /** whether the last edit's draft is durable (a large one: when its transaction completes) */
  private putting: Promise<boolean> = Promise.resolve(true);
  /** a recovered draft put in this editor, until its text is in the file or turned down (`down`: the page's bar asks about
   *  it, so this writer's drafts say so too) */
  private adopted?: Draft;
  /** whether that is on record: the draft marked, or kept as a version */
  private turned: Promise<boolean> = Promise.resolve(true);

  constructor(private io: SaverIO, private drafts: DraftStore, readonly id: { fid: string; writerId: string; path: () => string },
    private ui: SaverUI, private timers: Timers, private now: () => number = Date.now) {}

  private show(s: SaveState) { this.state = s; if (!this.disposed) this.ui.state(s); }
  /** Something still to write, or being written */
  get pending(): boolean { return !!this.under() || this.ui.dirty(); }
  /** What is being written now, by the saver or by the bar's choice */
  private under() { return this.writing ?? this.ui.acting(); }
  /** A draft found on opening is asked about, and not answered yet */
  get asked(): boolean { return !!this.adopted?.down; }
  get failed(): boolean { return this.state.k === "failed"; }
  private fail(why: string) { this.show({ k: "failed", why }); }
  /** A writer's drafts of this file up to gen `upTo` removed (its own) */
  private drop(upTo: number, writer = this.id.writerId) { return this.drafts.drop(this.id.fid, writer, upTo).catch(() => {}); }
  /** the removal that Saved waits for (drafts.ending) */
  private gone: Promise<boolean> = Promise.resolve(true);
  /** Saved, said once no draft of this writer's that was given up can be found again: at once but where only the browser's
   * database can say so. */
  private said() {
    const end = this.drafts.ending?.(this.id.fid, this.id.writerId);
    if (!end) { this.show({ k: "saved" }); return; }
    this.show({ k: "saving" });
    const g = this.gen, mine = () => this.gen === g && !this.writing && this.state.k === "saving";
    this.gone = end.then(() => { if (mine()) this.show({ k: "saved" }); return true; },
      (e) => { if (mine()) this.fail("an earlier text couldn't be taken out of this browser (" + errorText(e) + ")"); return false; });
  }
  private stop() { if (this.timer !== null) this.timers.clear(this.timer); this.timer = null; }
  /** A refused write is tried again by itself, each time a little later */
  private tries = 0;
  private again() {
    this.stop();
    if (!this.disposed) this.timer = this.timers.set(() => { this.timer = null; if (this.failed) void this.flush(); }, Math.min(30_000, 1000 * 2 ** this.tries++));
  }
  private schedule() {
    this.stop();
    this.timer = this.timers.set(() => { this.timer = null; void this.flush(); }, DEBOUNCE_MS);
  }

  /** After each edit of the person's: a new gen, its draft durable now, the write scheduled. */
  edited(): void {
    if (this.disposed) return;
    const g = ++this.gen, text = this.ui.text(), down = this.adopted?.down;
    // (the draft from before that stays as it is, the next page's to recover)
    const why = this.io.shut?.();
    if (why) { this.putting = Promise.resolve(false); this.fail(why); return; }
    // (undone to the file's text: the drafts before go now, a recovered one marked, whether or not there is room for more)
    if (!this.pending && !this.unread && !this.ui.blocked()) { this.putting = Promise.resolve(true); this.stop(); this.clean(); return; }
    // (asked about, and undone here meanwhile, not answered: the draft stays)
    if (down && !this.ui.dirty()) return;
    const d: Draft = { fid: this.id.fid, writerId: this.id.writerId, gen: g, path: this.id.path(), baseRev: this.ui.rev(), text, t: this.now(), down };
    const kept = (e: unknown) => this.fail("this browser couldn't keep a copy of your edits (" + errorText(e) + ")");
    let r: true | Promise<void>;
    try { r = this.drafts.put(d); } catch (e) { kept(e); this.putting = Promise.resolve(false); return; }
    this.putting = r === true ? Promise.resolve(true) : r.then(() => true, (e) => (kept(e), false));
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
      if (!this.ui.dirty() && !this.unread) { this.clean(); return true; }
      if (this.ui.blocked() || !this.ui.dirty()) { this.show({ k: "blocked" }); return false; }
      const g = this.gen;
      this.writing = this.writeOnce(g);
      const ok = await this.writing;
      this.writing = null;
      if (!ok) return false;
      // (typed during the write: the next one scheduled, as after any edit; nothing typed: written, Saved)
      if (!this.ui.dirty()) this.clean();
      else if (!this.disposed && this.timer === null) this.schedule();
      return true;
    }
  }

  /** The text is the file's, nothing being written: what drafts of this writer are left are of texts given up (a later
   * one's put may have failed), so they go as it says Saved, else the next page would put one over the file. Not
   * while the bar asks, nor with another account in (shut): they stay. Not waited for: a switch never hangs on the
   * browser's database, and the next page's read of it comes after the removal. */
  private clean(): void {
    if (this.ui.blocked()) { if (!this.failed) this.show({ k: "blocked" }); return; }
    if (this.gen && !this.io.shut?.()) void this.drop(this.gen);
    this.said();
    this.retire(this.ui.text());
  }

  /** The recovered draft, once the file has `written` (null: not known). Its own text: it goes. Another: the person turned
   * it down, so it is marked (in its place and no longer than it was, so that full storage takes it too) and kept as a
   * version, and goes only then. Neither possible: not saved, so leaving asks. */
  private retire(written: string | null): void {
    const d = this.adopted, gone = () => this.drop(d!.gen, d!.writerId);
    if (!d || this.io.shut?.()) return;
    this.adopted = undefined;
    if (d.text === written) { void gone(); return; }
    const mark = async () => { await this.drafts.put({ ...d, t: 0, down: 1 }); };
    this.turned = Promise.any([mark(), this.io.keepVersion(d.text).then(() => { void gone(); })]).then(() => true, (e) => {
      this.adopted ??= d; this.fail("the draft found on opening couldn't be kept (" + errorText(e.errors[1]) + ")"); return false;
    });
  }

  private async writeOnce(g: number): Promise<boolean> {
    this.show({ k: "saving" });
    const text = this.ui.text();
    let r: "saved" | "blocked" | "readonly";
    try { r = await this.io.write(text); }
    catch (e: any) {
      // (refused, and the text is the file's again meanwhile: nothing is unsaved)
      if (!this.ui.dirty()) return true;
      this.fail(errorText(e)); this.again(); return false;
    }
    this.tries = 0;
    if (r !== "saved") { this.unread = r === "blocked"; this.show({ k: r }); return false; }
    this.unread = false;
    await this.drop(g);
    this.retire(text);
    return true;
  }

  /** The page's bar is asking: nothing written until it is settled. */
  held(): void {
    this.stop();
    this.show({ k: "blocked" });
  }

  /** The file read, its text the page's baseline; the editor's at gen `upTo` is that (theirs taken, Keep mine written, a
   * change followed; 0: none is, only read again): this writer's drafts up to it removed; what is still pending written next. */
  settled(upTo = this.gen): void {
    if (this.disposed || this.io.shut?.()) return;
    const dirty = this.ui.dirty();
    this.unread = false;
    void this.drop(dirty ? upTo : this.gen);
    if (dirty) { this.show({ k: "edited" }); this.schedule(); } else this.said();
    if (upTo || !dirty) this.retire(dirty ? null : this.ui.text());
  }

  /** On open: the drafts of this file that edits never reached it (any writer: another tab, a closed one). One: put
   * in the editor and written (made on an older revision, or turned down or asked about before: the page's bar asks first,
   * nothing written; not answered, it asks again at each opening, also under another name). Several: each
   * kept as a version first, none chosen; their count returned. Drafts equal to the file are dropped. The editor is
   * read-only until this is resolved (the correctness review U8-RECOVERY-1), and a draft never replaces text edited meanwhile. */
  async recover(savedText: string): Promise<{ recovered: number; kept: number }> {
    const gen0 = this.gen;
    this.ui.readOnly(true);
    try {
      const all = await this.drafts.all(this.id.fid).catch(() => [] as Draft[]);
      // (another account was in since: all of them stay as they are, for the next page)
      if (this.io.shut?.()) return { recovered: 0, kept: 0 };
      // (the file followed as they were read, another tab having written one of them: its text now)
      if (!this.ui.dirty()) savedText = this.ui.text();
      // (per writer, its highest gen)
      const best = new Map<string, Draft>();
      for (const d of all) if (d.writerId !== this.id.writerId && (!best.has(d.writerId) || best.get(d.writerId)!.gen < d.gen)) best.set(d.writerId, d);
      const live = [...best.values()].filter((d) => d.text !== savedText);
      for (const d of best.values()) if (d.text === savedText) await this.drop(d.gen, d.writerId);
      if (this.disposed || !live.length || this.io.shut?.()) return { recovered: 0, kept: 0 };
      if (live.length === 1 && this.gen === gen0 && !this.ui.blocked()) {
        const d = live[0];
        // (made on an older revision: the bar first, before anything waits, so no write can go out before the person
        //  chooses (the correctness review U8-RECOVERY-2))
        if ((d.down ||= d.baseRev !== this.ui.rev())) this.ui.stale();
        this.adopted = d;
        this.ui.adopt(d.text);
        this.edited();
        // (the text now in this writer's draft, marked if it's asked about: the other writer's dropped once that is durable,
        //  and not if it failed, nor if this was undone meanwhile: retire has seen to it)
        if (await this.putting && this.adopted === d && this.ui.dirty()) await this.drop(d.gen, d.writerId);
        return { recovered: 1, kept: 0 };
      }
      // (several, or an edit made meanwhile: each kept as a version, none chosen)
      let kept = 0;
      for (const d of live) {
        if (this.io.shut?.()) break;
        try { await this.io.keepVersion(d.text); await this.drafts.drop(d.fid, d.writerId, d.gen); kept++; } catch {}
      }
      return { recovered: 0, kept };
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
      if (!this.ui.dirty() && !this.unread) return await this.flush() && await this.gone && this.turned;
      if (!this.ui.blocked() && tried !== g) { tried = g; await this.flush(); continue; }
      const durable = await this.putting;
      if (this.gen === g && !this.under()) return durable;
    }
  }

  /** The editor is closing: settled first (written, or durable in its draft); no UI change after. */
  async dispose(): Promise<boolean> {
    try { return await this.settle(); } finally { this.disposed = true; this.stop(); }
  }
}
