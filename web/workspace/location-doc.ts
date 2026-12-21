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
// - A change elsewhere while nothing of the person's is unsaved: the file is read again and shown (Updated). While
//   their text isn't saved: the same choice, before they type more over it.
// - Writes go one at a time, in order; the newest text is what's written; a read that answers after a newer one
//   (or after a write) is dropped, never shown over it.
// - A failed write (the location unreachable, an error) is said; the text stays; Try again writes it.
// - Close: the newest text written first (bounded); what still couldn't be written is kept as a copy beside the file
//   (name (copy).ext) where the location takes new files, else handed back to the page, never dropped.
import type { FileLocation } from "./locations";

export type DocState =
  | { kind: "loading" }
  | { kind: "gone"; why: string } // (couldn't be read: no such file, not text, the location away)
  | { kind: "clean" } // (what's shown is what the file has)
  | { kind: "saving" }
  | { kind: "conflict"; why: "changed" | "missing" } // (a change elsewhere and edits here: the person chooses)
  | { kind: "failed"; why: string }; // (a write that didn't go: Try again)

export type DocEvents = {
  /** the text to show, replacing what's shown (a first read, Reload theirs, an update from elsewhere) */
  text(t: string): void;
  /** the state changed: the page draws its words and buttons from state() */
  state(): void;
};

const enc = new TextEncoder();
const dec = (b: Uint8Array): string | null => { try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return null; } };

export class LocationDoc {
  private base: { sha: string; version: string } | null = null; // (what the shown text came from)
  private saved: string | null = null; // (the text the file has, as far as this knows)
  private latest = ""; // (the person's newest text)
  private st: DocState = { kind: "loading" };
  private queue: Promise<void> = Promise.resolve();
  private readNo = 0; // (each read numbered: only the newest is shown)
  private writeNo = 0;
  private off: () => void = () => {};
  private alive = true;
  /** the newest `current` a conflict reported: Keep mine is based on it */
  private theirs: { sha: string } | null = null;
  /** a write of ours on its way: a change told meanwhile may be our own, so it's looked at once the write answers */
  private writing = 0;
  private recheck = false;

  constructor(readonly loc: FileLocation, readonly path: string, private ev: DocEvents) {
    this.off = loc.onChange(() => void this.changedElsewhere());
    void this.read(true);
  }

  state(): DocState { return this.st; }
  writable(): boolean { return this.loc.writable() && this.st.kind !== "gone"; }
  /** the person's text now */
  text(): string { return this.latest; }
  /** whether some of the person's text isn't in the file */
  unsaved(): boolean { return this.saved !== null && this.latest !== this.saved; }

  private set(s: DocState) { this.st = s; if (this.alive) this.ev.state(); }

  private async read(first = false): Promise<boolean> {
    const n = ++this.readNo;
    let r: { bytes: Uint8Array; version: string; sha256: string };
    try { r = await this.loc.read(this.path); }
    catch (e) {
      if (n !== this.readNo || !this.alive) return false;
      if (first) this.set({ kind: "gone", why: String((e as Error)?.message ?? e) });
      return false;
    }
    if (n !== this.readNo || !this.alive) return false;
    const t = dec(r.bytes);
    if (t === null) { this.set({ kind: "gone", why: "not a text file" }); return false; }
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
    if (!this.alive || this.st.kind === "gone" || this.st.kind === "loading") return;
    this.latest = t;
  }

  /** Write the newest text, on the base it came from. Resolves when this write (and those before it) are done. */
  save(): Promise<void> {
    const no = ++this.writeNo;
    this.queue = this.queue.then(() => this.writeNow(no));
    return this.queue;
  }

  private async writeNow(no: number) {
    if (!this.alive || no !== this.writeNo) return; // (a newer save will write the newer text)
    if (!this.loc.writable() || !this.base) return;
    if (this.st.kind === "conflict" || this.st.kind === "gone" || this.st.kind === "loading") return;
    const value = this.latest;
    if (value === this.saved) { if (this.st.kind !== "clean") this.set({ kind: "clean" }); return; }
    this.set({ kind: "saving" });
    this.readNo++; // (a read still on its way is older than this write: never shown over it)
    let r;
    try { r = await this.ours(() => this.loc.writeIfUnchanged(this.path, enc.encode(value), this.base!.sha)); }
    catch (e) { if (this.alive) this.set({ kind: "failed", why: String((e as Error)?.message ?? e) }); this.afterOurs(); return; }
    if (!this.alive) return;
    if ("ok" in r) {
      this.base = { sha: r.sha256, version: r.version };
      this.saved = value;
      this.set(this.latest === value ? { kind: "clean" } : { kind: "saving" });
      if (this.latest !== value) void this.save();
    } else if ("conflict" in r) {
      this.theirs = { sha: r.current.sha256 };
      this.set({ kind: "conflict", why: "changed" });
    } else this.set({ kind: "conflict", why: "missing" });
    this.afterOurs();
  }

  /** Run one of our own writes: changes told while it's on its way are looked at after it answers. */
  private async ours<T>(f: () => Promise<T>): Promise<T> {
    this.writing++;
    try { return await f(); } finally { this.writing--; }
  }
  private afterOurs() {
    if (this.writing === 0 && this.recheck) { this.recheck = false; void this.changedElsewhere(); }
  }

  /** Someone else changed the location: read again if nothing here is unsaved, else ask the person. */
  private async changedElsewhere() {
    if (!this.alive || !this.base || this.st.kind === "gone" || this.st.kind === "loading") return;
    if (this.st.kind === "conflict") return; // (already asking)
    if (this.writing) { this.recheck = true; return; } // (maybe our own write: looked at once it answers)
    let v;
    try { v = (await this.loc.versions([this.path]))[0]; } catch { return; }
    if (!this.alive || !this.base) return;
    if (!v || "missing" in v) { if (this.unsaved() || this.st.kind === "saving") this.set({ kind: "conflict", why: "missing" }); else this.set({ kind: "gone", why: "deleted or moved elsewhere" }); return; }
    if (v.version === this.base.version) return;
    if (this.unsaved() || this.st.kind === "saving") { this.set({ kind: "conflict", why: "changed" }); return; }
    await this.read();
  }

  /** Reload theirs: the person's unsaved text dropped, the file as it is now shown. */
  async reloadTheirs(): Promise<void> {
    this.writeNo++; // (a write waiting in line is dropped)
    if (!(await this.read())) {
      // (the file went: said so; the person's text is still theirs to copy until they close)
      if (this.alive && this.st.kind !== "gone") this.set({ kind: "gone", why: "deleted or moved elsewhere" });
    }
  }

  /** Keep mine: the person's text written over the version there now (a further change in between: asked again). */
  async keepMine(): Promise<void> {
    if (!this.alive || this.st.kind !== "conflict") return;
    if (this.st.why === "missing") return this.saveAsNew();
    let sha = this.theirs?.sha;
    if (!sha) {
      try { sha = (await this.loc.read(this.path)).sha256; }
      catch (e) { this.set({ kind: "failed", why: String((e as Error)?.message ?? e) }); return; }
    }
    this.base = { sha, version: this.base?.version ?? "" };
    this.saved = null; // (unknown until written: whatever is shown is unsaved)
    this.set({ kind: "saving" });
    const value = this.latest;
    let r;
    try { r = await this.ours(() => this.loc.writeIfUnchanged(this.path, enc.encode(value), sha!)); }
    catch (e) { this.set({ kind: "failed", why: String((e as Error)?.message ?? e) }); this.afterOurs(); return; }
    if ("ok" in r) { this.base = { sha: r.sha256, version: r.version }; this.saved = value; this.theirs = null; this.set({ kind: "clean" }); if (this.latest !== value) void this.save(); }
    else if ("conflict" in r) { this.theirs = { sha: r.current.sha256 }; this.set({ kind: "conflict", why: "changed" }); }
    else this.set({ kind: "conflict", why: "missing" });
    this.afterOurs();
  }

  /** Save as new: the person's text as a new file at this path (it went elsewhere). */
  async saveAsNew(): Promise<void> {
    if (!this.alive) return;
    const value = this.latest;
    this.set({ kind: "saving" });
    try {
      await this.ours(() => this.loc.create(this.path, enc.encode(value)));
      const r = await this.loc.read(this.path);
      this.base = { sha: r.sha256, version: r.version };
      this.saved = r.sha256 && dec(r.bytes) === value ? value : dec(r.bytes);
      this.set(this.saved === value ? { kind: "clean" } : { kind: "conflict", why: "changed" });
    } catch (e) {
      // (taken meanwhile: theirs is there now, so it's a change elsewhere and the person chooses again; anything
      //  else (offline, refused) is said, the text kept)
      if ((e as { code?: string }).code === "exists") { this.theirs = null; this.set({ kind: "conflict", why: "changed" }); }
      else this.set({ kind: "failed", why: String((e as Error)?.message ?? e) });
    }
    this.afterOurs();
  }

  /** Try again after a failed write. */
  retry(): Promise<void> {
    if (this.st.kind === "failed") this.st = { kind: "saving" };
    return this.save();
  }

  /** Close: the newest text written (at most `ms`); what isn't in the file then is kept as a copy beside it where the
   *  location takes new files. Returns what couldn't be kept (for a download), or null. */
  async close(ms = 3000): Promise<{ text: string; why: string } | null> {
    if (!this.alive) return null;
    if (this.unsaved() && this.st.kind !== "conflict" && this.st.kind !== "gone") await Promise.race([this.save(), new Promise((r) => setTimeout(r, ms))]);
    const value = this.latest;
    const lost = this.saved === null ? value !== "" && this.st.kind !== "gone" : value !== this.saved;
    let kept: { text: string; why: string } | null = null;
    if (lost) {
      if (this.loc.writable()) {
        try { await this.keepCopy(value); }
        catch (e) { kept = { text: value, why: String((e as Error)?.message ?? e) }; }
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
