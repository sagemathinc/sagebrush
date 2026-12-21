// A text file of a Files location (locations.ts: a Cloud volume, a paired machine, ...), opened beside an agent's chat:
// what it says, the person's edits written back with writeIfUnchanged on the version they started from, and a change
// made elsewhere meanwhile shown, never written over and never lost. No DOM: the Agents page's pane draws it
// (web/agents/page/location-file.ts); its tests drive it with a stand-in location (test-location-doc.mjs).
//
// The rules (each a row of the tests):
// - Every write is based on the sha the shown text came from. A write the location refuses because the file changed
//   ({conflict}) or went ({missing}) writes nothing: the person's text stays here, and they choose:
//     Reload theirs (their edits dropped, the file as it is now shown), Keep mine (written over the version now there,
//     based on its sha, so a third change in between is again a conflict), or, for a file that went, Save as new.
// - The person's text is never replaced by the file's unless nothing of theirs is unsaved at the moment the file's
//   text would be shown: a read that answers after they typed asks instead. A failed Keep mine or Save as new leaves
//   their text unsaved (so no later change can read over it).
// - A change elsewhere while nothing of the person's is unsaved: the file is read again and shown. While their text
//   isn't saved: asked, before they type more over it. Our own writes are never taken for someone else's: a change
//   told while one of ours is on its way, or answered from before it, is looked at again once it's done.
// - Every write (the debounced save, Keep mine, Save as new) goes in one line, in order; the newest text is written.
// - The location unreachable (a read or a write that fails, not a refusal) is "away"/"failed", never "gone": said,
//   tried again on Try again and when the location tells of a change; "gone" is only a file that isn't there or isn't
//   text. A refusal on a change's look (a permission taken away) is "away" too, said, and read again once it can be.
// - Close: the newest text written first, then what still isn't written kept as a copy beside the file (name
//   (copy).ext) where the location takes new files, all within bounded time; else handed back to the page (a
//   download), the doc kept open so a Try again can keep it.
import type { FileLocation } from "./locations";

export type DocState =
  | { kind: "loading" }
  | { kind: "gone"; why: string } // (no such file, or not text)
  | { kind: "away"; why: string } // (couldn't be read: the location unreachable; Try again, or the next change)
  | { kind: "clean" } // (what's shown is what the file has)
  | { kind: "saving" }
  | { kind: "conflict"; why: "changed" | "missing" } // (a change elsewhere and edits here: the person chooses)
  | { kind: "failed"; why: string }; // (a write that didn't go: Try again)

export type DocEvents = {
  /** the text to show, replacing what's shown: only ever when nothing of the person's is unsaved */
  text(t: string): void;
  /** the state changed: the page draws its words and buttons from state() */
  state(): void;
};

const enc = new TextEncoder();
const dec = (b: Uint8Array): string | null => { try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return null; } };
const msg = (e: unknown) => String((e as Error)?.message ?? e);
const missingErr = (e: unknown) => (e as { code?: string })?.code === "missing" || (e as { code?: string })?.code === "not_found";
/** p, or a refusal after ms: a location that never answers never holds a close or a write forever */
export function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((_, no) => { t = setTimeout(() => no(new Error(`${what}: no answer in ${Math.round(ms / 1000)} s`)), ms); })]).finally(() => clearTimeout(t));
}
const WRITE_MS = 30_000;

export class LocationDoc {
  private base: { sha: string; version: string } | null = null; // (what the shown text came from)
  private saved = ""; // (the text the file has, as far as this knows: the base's text)
  private latest = ""; // (the person's newest text)
  private st: DocState = { kind: "loading" };
  private queue: Promise<void> = Promise.resolve(); // (every write in one line)
  private readNo = 0; // (each read numbered: only the newest is applied)
  private writeNo = 0; // (each save numbered: only the newest writes)
  private done = 0; // (our writes that have answered: a notice's answer from before one of them is looked at again)
  private off: () => void = () => {};
  private alive = true;
  /** the sha a refused write saw there: Keep mine is based on it */
  private theirs: { sha: string } | null = null;
  private writing = 0; // (writes of ours on their way)
  private recheck = false;

  constructor(readonly loc: FileLocation, readonly path: string, private ev: DocEvents) {
    this.off = loc.onChange(() => void this.changedElsewhere());
    void this.read("first");
  }

  state(): DocState { return this.st; }
  writable(): boolean { return this.loc.writable() && this.st.kind !== "gone" && this.base !== null; }
  /** the person's text now */
  text(): string { return this.latest; }
  /** the sha the shown text came from (to keep unsaved text across a reload: restore) */
  baseSha(): string | null { return this.base?.sha ?? null; }
  /** whether some of the person's text isn't in the file */
  unsaved(): boolean { return this.base !== null && this.latest !== this.saved; }

  private set(s: DocState) { this.st = s; if (this.alive) this.ev.state(); }

  /** A read of the file: "first" (opening), "auto" (a change elsewhere, nothing unsaved when it was asked), "reload"
   *  (the person's Reload theirs). Applied only if it's the newest read, and (auto) only if the person hasn't typed
   *  since it was asked: else asked as a conflict, their text kept. */
  private async read(why: "first" | "auto" | "reload"): Promise<boolean> {
    const n = ++this.readNo;
    const typed = this.latest;
    let r: { bytes: Uint8Array; version: string; sha256: string };
    try { r = await this.loc.read(this.path); }
    catch (e) {
      if (n !== this.readNo || !this.alive) return false;
      if (missingErr(e)) {
        if (why !== "first" && this.unsaved()) this.set({ kind: "conflict", why: "missing" });
        else this.set({ kind: "gone", why: why === "first" ? msg(e) : "deleted or moved elsewhere" });
      } else if (why === "auto" && this.unsaved()) this.set({ kind: "conflict", why: "changed" });
      else this.set({ kind: "away", why: msg(e) });
      return false;
    }
    if (n !== this.readNo || !this.alive) return false;
    const t = dec(r.bytes);
    if (t === null) { this.set({ kind: "gone", why: "not a text file" }); return false; }
    // (the person typed while this read was on its way: their text stays, and they're asked)
    if (why === "auto" && (this.latest !== typed || this.unsaved())) {
      this.theirs = { sha: r.sha256 };
      this.set({ kind: "conflict", why: "changed" });
      return false;
    }
    this.base = { sha: r.sha256, version: r.version };
    this.saved = t;
    this.latest = t;
    this.theirs = null;
    this.ev.text(t);
    this.set({ kind: "clean" });
    return true;
  }

  /** The person typed: their text is `t`. Written after the caller's debounce, with save(). */
  edit(t: string) {
    if (!this.alive || this.st.kind === "gone" || this.st.kind === "loading" || this.base === null) return;
    this.latest = t;
  }

  /** Unsaved text kept from before a reload of the page: put back, based on `baseSha`. The same base as the file now:
   *  written as an edit; another: asked (Keep mine / Reload theirs). */
  async restore(text: string, baseSha: string | null): Promise<void> {
    for (let i = 0; i < 400 && this.alive && this.st.kind === "loading"; i++) await new Promise((r) => setTimeout(r, 25));
    if (!this.alive || this.st.kind !== "clean" || !this.base || text === this.saved) return;
    this.latest = text;
    if (baseSha && baseSha === this.base.sha) { await this.save(); return; }
    this.set({ kind: "conflict", why: "changed" });
  }

  /** Write the newest text, on the base it came from. Resolves when this write (and those before it) are done. */
  save(): Promise<void> {
    const no = ++this.writeNo;
    return this.line(() => this.writeNow(no));
  }

  /** in the one line of writes */
  private line(f: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(f, f);
    return this.queue;
  }

  /** One of our own writes: changes told while it's on its way are looked at after it answers. */
  private async ours<T>(f: () => Promise<T>): Promise<T> {
    this.writing++;
    try { return await within(f(), WRITE_MS, this.path); }
    finally { this.writing--; this.done++; }
  }
  private afterOurs() {
    if (this.writing === 0 && this.recheck) { this.recheck = false; void this.changedElsewhere(); }
  }

  private async writeNow(no: number) {
    if (!this.alive || no !== this.writeNo) return; // (a newer save will write the newer text)
    if (!this.base) return;
    // (the location can't be written now (a host gone offline): said, the text kept here; written when it's back)
    if (!this.loc.writable()) {
      if (this.latest !== this.saved && (this.st.kind === "clean" || this.st.kind === "saving" || this.st.kind === "failed")) this.set({ kind: "failed", why: "not connected: kept here, and saved when it's back" });
      return;
    }
    if (this.st.kind === "conflict" || this.st.kind === "gone" || this.st.kind === "loading" || this.st.kind === "away") return;
    const value = this.latest;
    if (value === this.saved) { if (this.st.kind !== "clean") this.set({ kind: "clean" }); return; }
    this.set({ kind: "saving" });
    this.readNo++; // (a read still on its way is older than this write: never applied over it)
    const sha = this.base.sha;
    let r;
    try { r = await this.ours(() => this.loc.writeIfUnchanged(this.path, enc.encode(value), sha)); }
    catch (e) { if (this.alive) this.set({ kind: "failed", why: msg(e) }); this.afterOurs(); return; }
    if (!this.alive) return;
    this.took(r, value);
    this.afterOurs();
  }

  /** A write's answer: written (the base moves), refused because it changed (theirs's sha kept for Keep mine), or
   *  refused because it went. */
  private took(r: Awaited<ReturnType<FileLocation["writeIfUnchanged"]>>, value: string) {
    if ("ok" in r) {
      this.base = { sha: r.sha256, version: r.version };
      this.saved = value;
      this.theirs = null;
      this.set(this.latest === value ? { kind: "clean" } : { kind: "saving" });
      if (this.latest !== value) void this.save();
    } else if ("conflict" in r) {
      this.theirs = { sha: r.current.sha256 };
      this.set({ kind: "conflict", why: "changed" });
    } else this.set({ kind: "conflict", why: "missing" });
  }

  /** Someone else changed the location (or its status): read again if nothing here is unsaved, else ask the person. */
  private async changedElsewhere() {
    if (!this.alive || this.st.kind === "gone" || this.st.kind === "loading") return;
    if (this.st.kind === "conflict") return; // (already asking)
    if (this.writing) { this.recheck = true; return; } // (maybe our own write: looked at once it answers)
    // (away: the location may be back; read again unless the person has text unsaved, then asked)
    if (this.st.kind === "away" || !this.base) { if (this.unsaved()) await this.line(() => this.recover()); else await this.read(this.base ? "auto" : "first"); return; }
    const before = this.done;
    let v;
    // (the location couldn't say: unreachable (offline), nothing changes here; refused (a permission): said, as a file
    //  that can't be read now, unless the person's text is unsaved; read again at the next change, or Try again)
    try { v = (await this.loc.versions([this.path]))[0]; }
    catch (e) {
      const code = (e as { code?: string })?.code;
      if (this.alive && code && code !== "offline" && this.st.kind === "clean" && !this.unsaved()) this.set({ kind: "away", why: msg(e) });
      return;
    }
    if (!this.alive || !this.base) return;
    // (an answer from before one of our writes answered, or while one is on its way: looked at again)
    if (this.done !== before || this.writing) { if (this.writing) this.recheck = true; else void this.changedElsewhere(); return; }
    if (!v || "missing" in v) {
      if (this.unsaved() || this.st.kind === "saving" || this.st.kind === "failed") this.set({ kind: "conflict", why: "missing" });
      else this.set({ kind: "gone", why: "deleted or moved elsewhere" });
      return;
    }
    // (unchanged there, and a save of ours that couldn't be made (offline) is still owed: made now)
    if (v.version === this.base.version) { if (this.st.kind === "failed" && this.unsaved() && this.loc.writable()) void this.save(); return; }
    if (this.unsaved() || this.st.kind === "saving" || this.st.kind === "failed") { this.set({ kind: "conflict", why: "changed" }); return; }
    await this.read("auto");
  }

  /** Away, with the person's text unsaved (the place back, or Try again): the file's version looked at, never its text
   *  read over theirs. Still the version their text came from: written; another, or gone: asked (Keep mine / Reload
   *  theirs, or Save as new); still can't be looked at: away, said. In the line of writes. */
  private async recover(): Promise<void> {
    if (!this.alive || this.st.kind !== "away" || !this.base || !this.unsaved()) return;
    let v;
    try { v = (await this.loc.versions([this.path]))[0]; }
    catch (e) { if (this.alive && this.st.kind === "away") this.set({ kind: "away", why: msg(e) }); return; }
    if (!this.alive || this.st.kind !== "away" || !this.base) return;
    if (!v || "missing" in v) { this.set({ kind: "conflict", why: "missing" }); return; }
    if (v.version !== this.base.version) { this.theirs = null; this.set({ kind: "conflict", why: "changed" }); return; }
    this.st = { kind: "saving" };
    await this.writeNow(++this.writeNo);
  }

  /** Reload theirs: the person's unsaved text dropped by their choice, the file as it is now shown. */
  async reloadTheirs(): Promise<void> {
    this.writeNo++; // (a write waiting in line is dropped)
    await this.line(async () => { await this.read("reload"); });
  }

  /** Keep mine: the person's text written over the version there now (a further change in between: asked again).
   *  A failure leaves their text unsaved and says so; nothing reads over it. */
  keepMine(): Promise<void> {
    this.writeNo++; // (the debounced save waits behind this; the newest text is written by it, after)
    return this.line(async () => {
      if (!this.alive || this.st.kind !== "conflict") return;
      if (this.st.why === "missing") return this.saveAsNewNow();
      let sha = this.theirs?.sha;
      if (!sha) {
        try { sha = (await within(this.loc.read(this.path), WRITE_MS, this.path)).sha256; }
        catch (e) { this.failedChoice = msg(e); this.set({ kind: "conflict", why: "changed" }); return; }
      }
      const value = this.latest;
      this.set({ kind: "saving" });
      let r;
      try { r = await this.ours(() => this.loc.writeIfUnchanged(this.path, enc.encode(value), sha!)); }
      catch (e) {
        // (not written: still the person's choice to make, their text unsaved; said why)
        this.failedChoice = msg(e);
        this.set({ kind: "conflict", why: "changed" });
        this.afterOurs();
        return;
      }
      this.failedChoice = null;
      this.took(r, value);
      this.afterOurs();
    });
  }

  /** Why the person's last choice (Keep mine, Save as new) didn't go, if it didn't: the page says it on the bar. */
  failedChoice: string | null = null;

  /** Save as new: the person's text as a new file at this path (it went elsewhere). */
  saveAsNew(): Promise<void> { this.writeNo++; return this.line(() => this.saveAsNewNow()); }
  private async saveAsNewNow(): Promise<void> {
    if (!this.alive) return;
    const value = this.latest;
    this.set({ kind: "saving" });
    try {
      await this.ours(() => this.loc.create(this.path, enc.encode(value)));
      const r = await within(this.loc.read(this.path), WRITE_MS, this.path);
      const now = dec(r.bytes);
      this.base = { sha: r.sha256, version: r.version };
      this.saved = now ?? "";
      this.failedChoice = null;
      this.set(now === value ? { kind: "clean" } : { kind: "conflict", why: "changed" });
    } catch (e) {
      // (taken meanwhile: theirs is there now, a change elsewhere, the person chooses again; anything else (offline,
      //  refused): said on the bar, the choice still theirs, the text unsaved)
      this.theirs = null;
      this.failedChoice = (e as { code?: string }).code === "exists" ? null : msg(e);
      this.set({ kind: "conflict", why: (e as { code?: string }).code === "exists" ? "changed" : "missing" });
    }
    this.afterOurs();
  }

  /** Try again: a failed write written; a file that couldn't be read, read. */
  retry(): Promise<void> {
    // (away with the person's text unsaved: never read over it; looked at as a change is (recover))
    if (this.st.kind === "away" && this.unsaved()) return this.line(() => this.recover());
    if (this.st.kind === "away") return this.line(async () => { await this.read(this.base ? "reload" : "first"); });
    if (this.st.kind === "failed") this.st = { kind: "saving" };
    return this.save();
  }

  /** Close: the newest text written (at most `ms`); what isn't in the file then is kept as a copy beside it where the
   *  location takes new files (bounded too). Returns what couldn't be kept (for a download), or null; the doc stays open
   *  until it's kept, so Try again can. */
  async close(ms = 3000): Promise<{ text: string; why: string } | null> {
    if (!this.alive) return null;
    if (this.unsaved() && this.st.kind !== "conflict" && this.st.kind !== "gone") await Promise.race([this.save(), new Promise((r) => setTimeout(r, ms))]);
    const value = this.latest;
    const lost = this.base !== null && value !== this.saved;
    let kept: { text: string; why: string } | null = null;
    if (lost) {
      if (this.loc.writable()) {
        try { await within(this.keepCopy(value), 10_000, "keeping a copy"); }
        catch (e) { kept = { text: value, why: msg(e) }; }
      } else kept = { text: value, why: "this place takes no new files here" };
    }
    // (kept nowhere: still open, so a Try again can keep it; else let go)
    if (!kept) { this.alive = false; this.off(); }
    return kept;
  }

  /** "name (copy).ext", "name (copy 2).ext", ...: never over another file. */
  private async keepCopy(text: string): Promise<string> {
    const m = /^(.*?)(\.[^./]*)?$/.exec(this.path)!;
    for (let i = 1; i <= 50; i++) {
      const name = `${m[1]} (copy${i > 1 ? ` ${i}` : ""})${m[2] ?? ""}`;
      try { await this.loc.create(name, enc.encode(text)); return name; }
      // (only a taken name moves to the next; anything else (offline, refused) is said)
      catch (e) { if ((e as { code?: string }).code !== "exists" || i === 50) throw e; }
    }
    throw new Error("no free name for a copy");
  }

  /** Let go without writing (the page already closed it). */
  dispose() { this.alive = false; this.off(); }
}
