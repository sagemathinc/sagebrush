// A text file of a Files location (locations.ts: a Cloud volume, a paired machine, ...), opened beside an agent's chat:
// what it says, the person's edits written back with writeIfUnchanged on the version they started from, and a change
// made elsewhere meanwhile shown, never written over and never lost. No DOM: the Agents page's pane draws it
// (web/agents/page/location-file.ts); its tests drive it with a stand-in location (test-location-doc.mjs).
//
// The rules (each a row of the tests):
// - Every write is based on the sha the shown text came from. A write the location refuses because the file changed
//   ({conflict}) or went ({missing}) writes nothing: the person's text stays here, and they choose:
//     Reload theirs (their edits dropped, the file as it is now shown), Keep mine (written over the version they were
//     asked about, and no other: a further change, told or not, is asked about again), or, for a file that went, Save
//     as new.
// - The person's text is never replaced by the file's unless nothing of theirs is unsaved at the moment the file's
//   text would be shown: a read that answers after they typed asks instead. A failed Keep mine or Save as new leaves
//   their text unsaved (so no later change can read over it).
// - A change elsewhere while nothing of the person's is unsaved: the file is read again and shown. While their text
//   isn't saved: asked, before they type more over it. Our own writes are never taken for someone else's: a change
//   told while one of ours is on its way, or answered from before it, is looked at again once it's done; so is one told
//   while the file is being opened or the person is being asked.
// - …but where the view merges texts (DocEvents.merge) and the two sides changed different places, both are kept, with
//   nothing asked: an agent that writes the file while the person types is the ordinary case. The merged text is shown,
//   and written on the version it was merged with. Asked still: the same place changed on both sides, or a base that isn't
//   known (text put back after a reload, a write that never answered: what's there may have in it what the person has
//   undone since). While an input method composes in the view, nothing is shown or merged: it's looked at after that.
// - …and where the view goes on beside the file (DocEvents.beside: this browser's own files, where there's always room for
//   one more), nothing is asked of what was typed in it: it's a copy beside the file at once, and the typing goes on there.
// - Unsaved text kept over a reload of the page (restore) keeps the version it came from until it's written or the
//   person chooses: while the place can't be reached, and over any number of reloads, it's still theirs, and never
//   written over a version they weren't asked about.
// - The text here has "\n" line endings, as a textarea gives it; a write keeps the file's own (and its byte-order mark):
//   opened and closed untouched, the file isn't written at all.
// - After a write that never answered, what the file has isn't known: it's read before anything is called saved, and a
//   version that is exactly what we sent is ours, however late it landed (never "changed elsewhere", never shown over
//   what the person has since undone or typed).
// - Every write (the debounced save, Keep mine, Save as new) goes in one line, in order; the newest text is written.
// - The location unreachable (a read or a write that fails, not a refusal) is "away"/"failed", never "gone": said, and
//   tried again on Try again (a read, also when the location tells of a change); "gone" is only a file that isn't there or isn't
//   text, until it's there again. A refusal on a change's look (a permission taken away) is "away" too, said, and read
//   again once it can be.
// - A file this browser keeps from the last time (locations.ts recent) is shown at once and asked about after: from
//   there on it's as if read then, so the place's version is looked at as after a change elsewhere (read again and shown
//   if it's another, asked if the person has typed meanwhile), and the place unreachable leaves it shown.
// - A file is said to be saved once its place has confirmed the write: with the sum of exactly the text sent (where it
//   gives sums), and, where it knows its files wherever they are by now (where()), with that version still the file's. Else
//   it's read again, over the version the person's text came from: their text stays till the file has it, or they choose.
// - Close: the newest text written first, then what still isn't written kept as a copy beside the file (name
//   (copy).ext) where the location takes new files, all within bounded time; else handed back to the page (a
//   download), the doc kept open so a Try again can keep it.
import { lf, withEnds } from "./line-ends";
import { type FileLocation, type LocationEntry, type OnItsWay, type WriteResult, isGone } from "./locations";
import { copyPath } from "./copy-name";
import { sha256Bytes } from "./sha256-bytes";

export type DocState =
  | { kind: "loading" }
  | { kind: "gone"; why: string; large?: true; goesOn?: true } // (goesOn: written in as it went, and what is typed next goes beside it)
  // (no such file, or not text; or too large for its place to give whole)
  | { kind: "away"; why: string } // (couldn't be read: the location unreachable; Try again, or the next change)
  | { kind: "clean" } // (what's shown is what the file has)
  | { kind: "saving" }
  | { kind: "conflict"; why: "changed" | "missing" } // (a change elsewhere and edits here: the person chooses)
  | { kind: "failed"; why: string }; // (a write that didn't go: Try again)

export type DocEvents = {
  /** the text to show, replacing what's shown: only ever when nothing of the person's is unsaved, or with all of it in it
   *  (merge) */
  text(t: string): void;
  /** `mine` and `theirs`, both made from `base`, as one text with all that either changed; null: they changed the same
   *  place, so the person is asked. Without it they're always asked. */
  merge?(base: string, mine: string, theirs: string): string | null;
  /** whether `text` can be shown at all. One that can't, where the file could be until now, may be half of what's being
   *  written there: read again, for HALF_MS at most, before anything is decided on it. */
  whole?(text: string): boolean;
  /** whether an input method is composing in the view, so no text can be shown in it now: lookAgain() when it's done */
  composing?(): boolean;
  /** the person's text now, where the view tells it late (a notebook's cells): asked before anything is decided on it;
   *  null: as told last */
  typed?(): string | null;
  /** The file is being read: what's to be told of the answer, its text and version, also of one that isn't shown (it changed
   *  again, or the person is asked). `since`: the version shown as it's asked; `current()`: its version now. */
  reading?(since: string | null, current: () => Promise<string | null>): (text: string, version: string) => void;
  /** `text` is about to be written over the file's version `on` ("": a new file), which waits for this: what's to be told of
   *  the answer, the file's version then, or null if it wasn't written. */
  writing?(text: string, on: string): Promise<(version: string | null) => void>;
  /** what's shown is the file as the place itself has it: while that only gives its saved copy, an older one, it stays */
  live?: true;
  /** Where the two can't be put together, or the file went, nothing is asked: what the person has is saved at once as a copy
   *  beside the file, `made`, and goes on there: from here on the location gives, and writes, that one for this path. (Asked
   *  still: about a text put back after a reload, one whose save was refused just before, and one no copy could be made of;
   *  and what is asked stays asked.) */
  beside?(made: LocationEntry, why: "changed" | "missing"): void;
  /** …and whether the person is in the view's editor: a file that goes then leaves them in it, their next key a copy beside it. */
  editing?(): boolean;
  /** a large save is under way, and got further: saving() says how far */
  moves?(): void;
  /** the state changed: the page draws its words and buttons from state() */
  state(): void;
};

const enc = new TextEncoder();
const BOM = "\uFEFF";
/** A file's text: as shown (text: "\n" endings, no byte-order mark) and as the file has it (raw, and bom). */
type Form = { text: string; raw: string; bom: boolean };
const dec = (b: Uint8Array): Form | null => {
  let t: string;
  try { t = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b); } catch { return null; }
  if (t.includes("\0")) return null; // (a data file whose bytes happen to be valid UTF-8)
  const bom = t.startsWith(BOM), raw = bom ? t.slice(1) : t;
  return { text: lf(raw), raw, bom };
};
/** `text` with the file's own line endings: what wasn't changed keeps each of its endings. */
const withEndings = (f: Form, text: string) => (f.raw === f.text ? text : withEnds(f.raw, text));
const msg = (e: unknown) => String((e as Error)?.message ?? e);
/** p, or a refusal after ms: a location that never answers never holds a close or a write forever. `till`: a
 *  later time (Date.now()) it may go on to, asked each time its own is over */
export function within<T>(p: Promise<T>, ms: number, what: string, till?: () => number): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((_, no) => {
    const over = () => { const more = (till?.() ?? 0) - Date.now(); if (more > 0) t = setTimeout(over, more); else no(new Error(`${what}: no answer in ${Math.round(ms / 1000)} s`)); };
    t = setTimeout(over, ms);
  })]).finally(() => clearTimeout(t));
}
const HALF_MS = 2000;
const WRITE_MS = 30_000; // (and what its bytes may take: FileLocation.takes)
/** the first wait before a save that got no answer is tried again, and the longest */
const AGAIN_MS = [5000, 60_000];
const READ_MS = 30_000;
/** from this size on it's said how far a save is, in bytes */
const SAID_FROM = 200_000;
/** how many saves are under way to places that say what is still to leave this browser: that is of all of them together */
let sending = 0;
/** no answer, or none that says why (a refusal has a code of its own) */
const unanswered = (e: unknown) => { const code = (e as { code?: string })?.code; return !code || code === "offline"; };
const OPEN_MS = 120_000; // (a big file, opened over a slow line)
/** A write of ours that hasn't answered: the text sent, and the sha of the version it was to replace (null: a new file). */
export type Sent = { text: string; on: string | null };
/** `over`: when its call ended, failed (it landed before that or not at all); not yet: it may land any time. */
type Flight = Sent & { over: number | null };
const CHANGED_AGAIN = "it changed again meanwhile";

export class LocationDoc {
  private base: { sha: string; version: string } | null = null; // (what the shown text came from)
  private saved = ""; // (the text the file has, as far as this knows: the base's text)
  private form: Form | null = null; // (the file's own line endings and byte-order mark, which writes keep)
  /** Text put back from before a reload of the page (it's `latest`), the version it came from, until the file has it or
   *  the person chooses. There's no base while there is one: nothing can write it over a version by mistake. */
  private draft: { base: string | null } | null = null;
  private latest = ""; // (the person's newest text)
  private st: DocState = { kind: "loading" };
  private queue: Promise<void> = Promise.resolve(); // (every write in one line)
  private readNo = 0; // (each read numbered: only the newest is applied)
  private writeNo = 0; // (each save numbered: only the newest writes)
  private done = 0; // (our writes that have answered: a notice's answer from before one of them is looked at again)
  private off: () => void = () => {};
  private alive = true;
  /** the version the person is being asked about (its sha once known): the only one Keep mine writes over */
  private theirs: { version: string; sha: string | null } | null = null;
  private writing = 0; // (writes of ours on their way)
  private recheck = false; // (a change told while it couldn't be looked at: opening, asking, or a write on its way)
  private checkNo = 0; // (each versions() asked numbered: only the newest one's answer counts)
  private goneVersion: string | null = null; // (gone as "not a text file": the version that wasn't)
  private opened: Promise<unknown>;
  private sent: Flight[] = []; // (writes of ours that may have landed, or may yet, without an answer)
  private readMs = 0; // (how long the slowest read of it took: a big file on a slow line isn't given up on)
  private unknown = false; // (one of them since the file was last looked at: what it has isn't known)
  private undone = false; // (asked about a file that may have in it a write of ours that the person has undone since: what they have is in no file, and nothing's merged)
  private disputed: string | null = null; // (the version the view can't show, asked about: the text here didn't come from it)
  private asking = false; // (the person's question isn't answered: their text is of no version till it is, whatever the file has or can't be read meanwhile)
  private choice = 0; // (each click on the question numbered: the last one counts)
  private asks = 0; // (each time the person is asked numbered)
  /** Close kept what wasn't in the file as the copy `as` beside it, `text` in words for the person; null: it made none. */
  keptSay: { as: string; text: string } | null = null;
  private closing: Promise<{ text: string; why: string } | null> | null = null;

  /** (its file is being renamed or moved: hold; `moves`: how many of those have no answer yet) */
  private moves = 0;
  private turn = 0; // (each read after one numbered: only after the newest one's is it written again)
  private reading = 0;
  private unread = false; // (a read was dropped or not made for it: made once it's known where the file is)
  private held: Promise<void> | null = null;
  private ofCopy = false; // (read last from the place's saved copy, not the place itself)
  private go: (() => void) | null = null;
  /** (…and it was: not read since) */
  private renamed = false;
  constructor(private loc: FileLocation, public path: string, private ev: DocEvents) {
    this.off = loc.onChange(() => void this.changedElsewhere(), this.path);
    this.opened = this.open();
  }
  /** The first text: what this browser keeps of the file, if it does, then what the place has now; else read. */
  private async open(): Promise<unknown> {
    const n = this.readNo;
    let k: { bytes: Uint8Array; version: string; sha256: string } | null = null;
    try { k = (await this.loc.recent?.(this.path)) ?? null; } catch {}
    const f = k && dec(k.bytes);
    if (!this.alive) return;
    // (read, or text put back, meanwhile)
    if (n !== this.readNo || this.base) return;
    if (!k || !f || this.draft) return this.read();
    this.base = { sha: k.sha256, version: k.version };
    this.form = f;
    this.saved = this.latest = f.text;
    this.ev.text(f.text);
    this.set({ kind: "clean" });
    return this.changedElsewhere();
  }

  state(): DocState { return this.refused ? { kind: "failed", why: "what you typed last is only here in the editor" } : this.copying ? { kind: "saving" } : this.st; }
  writable(): boolean { return this.loc.writable() && (this.st.kind !== "gone" || !!this.st.goesOn) && (this.base !== null || this.draft !== null); }
  /** whether an edit made now is kept here (the version it's made over is known): else a view takes none */
  holds(): boolean { return this.base !== null || this.draft !== null; }
  /** whether what's shown was read from the place's saved copy */
  copied(): boolean { return this.ofCopy; }
  /** whether it can't be written only for now: its place isn't connected; what's typed meanwhile is kept, and saved then */
  waits(): boolean { return this.st.kind !== "gone" && (this.base !== null || this.draft !== null) && !this.loc.writable() && this.loc.status() !== "online"; }
  /** the person's text now */
  text(): string { return this.latest; }
  /** the person's text now, as the file would have it (its line endings and byte-order mark): for a download */
  fileText(): string { return this.form ? (this.form.bom ? BOM : "") + withEndings(this.form, this.latest) : this.latest; }
  /** the sha the person's text came from (to keep unsaved text across a reload: restore); null: not known, or they're asked: only their answer writes it */
  baseSha(): string | null { return this.asking ? null : this.draft ? this.draft.base : this.base && this.base.sha !== this.disputed ? this.base.sha : null; }
  /** whether some of the person's text isn't in the file */
  unsaved(): boolean { return this.draft !== null || (this.base !== null && (this.latest !== this.saved || this.unknown || this.undone)); }
  /** the last write of ours that hasn't answered, if any (kept with unsaved text over a reload of the page: restore) */
  unanswered(): Sent | null { const x = this.sent.at(-1); return x && !this.asking ? { text: x.text, on: x.on } : null; }
  /** whether a write of ours may still land, on the file as it was last seen */
  private flying(): boolean { return this.sent.some((x) => x.over === null || x.over > Date.now()); }

  private set(s: DocState) { const was = this.st.kind; if (s.kind === "clean") { this.askedOnce = false; this.rest(); this.wait = AGAIN_MS[0]; } if (s.kind === "conflict") { this.asks++; this.asking = true; } else if (s.kind === "saving" || s.kind === "clean") this.asking = false; this.st = s; if (s.kind === "conflict" && this.ev.beside && this.alive && !this.draft && was !== "failed" && !this.askedOnce && !this.copying && this.loc.writable()) { this.copying = true; void this.line(() => this.goOnBeside()); } else if (s.kind === "conflict" && !this.copying) this.askedOnce = true; if (this.alive) this.ev.state(); }
  private goesOn(): { goesOn?: true } { return this.base && this.ev.beside && this.ev.editing?.() ? { goesOn: true } : {}; }
  private askedOnce = false; // (the person was asked, and their text isn't in the file yet)
  private copying = false; // (the copy beside the file is being made: nothing is asked)
  /** What the person has, as a copy beside the file, where it goes on; asked after all if none can be made. */
  private async goOnBeside() {
    const st = this.st;
    try {
      if (!this.alive || st.kind !== "conflict") return;
      this.hear();
      const value = this.latest, bytes = enc.encode(this.fileText()), sha = await sha256Bytes(bytes), made = await this.keepCopy(bytes);
      if (!this.alive) return;
      this.ev.beside!(made, st.why);
      this.readNo++; // (a read still on its way is of the file)
      this.done++;
      // (as it was made: what somebody writes in it from then on isn't in the text here)
      this.base = { sha, version: made.version };
      this.form = dec(bytes);
      this.saved = value;
      this.undone = this.unknown = false;
      this.sent = [];
      this.theirs = this.disputed = this.failedChoice = null;
      this.copying = false;
      this.recheck = true;
      this.set({ kind: this.latest === value ? "clean" : "saving" });
      if (this.latest !== value) void this.save();
      this.lookAgain();
    } catch (e) {
      this.failedChoice = msg(e);
      this.askedOnce = true;
    } finally {
      if (this.copying) { this.copying = false; if (this.alive) this.ev.state(); }
    }
  }
  /** A click on the question: whether it's still the person's answer to the question still asked.  One waiting in line
   *  never answers a later question, about a version they weren't asked about, and gives way to a later click. */
  private choose(): () => boolean {
    const no = ++this.choice, asked = this.asks;
    return () => this.alive && !this.handed && this.st.kind === "conflict" && this.asks === asked && this.choice === no;
  }

  /** A read of the file: opening it, or a change elsewhere, or (chosen) the person's Reload theirs. Applied only if it's
   *  the newest read, and only if nothing of the person's is unsaved, or they chose to drop it and haven't typed since:
   *  else their text stays, written if the file is still the version it came from, asked about if not.  `typed`: their
   *  text when they chose, or when this was asked; `chosen()`: whether that's still their choice when the read answers. */
  private async read(chosen: (() => boolean) | null = null, typed = this.latest): Promise<boolean> {
    if (this.moves) { this.unread = true; return false; }
    this.reading++;
    try { return await this.readNow(chosen, typed); } finally { this.reading--; }
  }
  private async readNow(chosen: (() => boolean) | null, typed: string): Promise<boolean> {
    const n = ++this.readNo, asked = Date.now();
    let r: { bytes: Uint8Array; version: string; sha256: string };
    // (bounded: one that never answers would hold up every write in line behind it)
    try { r = await this.fetch(); r = await this.asWhole(r, n, !chosen); }
    catch (e) {
      if (n !== this.readNo || !this.alive || (chosen && !chosen())) return false;
      if (isGone(e)) { this.looked(null, asked); this.hear(); }
      if ((e as { code?: string })?.code === "too_large") this.tooLarge(msg(e), asked, chosen !== null, typed);
      else if (!isGone(e)) { this.denied = !unanswered(e); if (this.denied) this.rest(); this.set({ kind: "away", why: msg(e) }); }
      else if (this.unsaved()) { this.theirs = null; this.set({ kind: "conflict", why: "missing" }); }
      else { this.goneVersion = null; this.set({ kind: "gone", why: this.base ? "deleted or moved" : msg(e), ...this.goesOn() }); }
      this.lookAgain();
      return false;
    }
    if (n !== this.readNo || !this.alive || (chosen && !chosen())) return false;
    this.hear();
    const f = dec(r.bytes);
    // (another file, at its path now: none of what the person has here came from it, though it has the very same text)
    const file = this.loc.fileOf, another = this.base !== null && !!file && (file(this.base.version) ?? "") !== (file(r.version) ?? "") && !!file(this.base.version);
    // (`saved` is what both sides began with, and nothing else of ours may be in theirs)
    const known = !another && !this.asking && this.base !== null && !this.draft && !this.unknown && !this.undone && !this.sent.length && this.base.sha !== this.disputed;
    const unsure = this.unknown || this.sent.length > 0;
    // (the version the person's text came from: by its name before too)
    const same = f !== null && !another && (r.sha256 === this.baseSha() || (this.renamed && !this.asking && this.base !== null && this.disputed === null && !this.draft && f.text === this.saved));
    this.renamed = false;
    const ours = f !== null && !another && this.sent.some((x) => x.text === f.text && x.on !== r.sha256);
    if (f && !ours && !chosen && f.text !== this.latest && !same && this.ev.composing?.()) { this.recheck = true; return false; }
    // (everything typed was undone, and a write of it that never answered may be in what's there now, with a change of
    //  theirs: it isn't only where that has the place as it was before the write)
    const back = f !== null && this.unknown && !chosen && this.base !== null && !this.draft && this.latest === this.saved && f.text !== this.saved && !ours && this.sent.some((x) => {
      if (x.text === this.saved || !this.ev.merge) return false;
      const both = this.ev.merge(this.saved, x.text, f.text);
      return both === null || both === f.text;
    });
    this.looked(r.sha256, asked);
    const keep = !chosen || this.latest !== typed;
    // (a write of ours that landed without an answer: the person's text since is written over it, as after any save)
    if (ours && keep && f!.text !== this.latest && this.loc.writable()) {
      this.base = { sha: r.sha256, version: r.version };
      this.saved = f!.text;
      this.form = f;
      this.undone = false;
      this.draft = null;
      this.theirs = null;
      this.done++;
      this.set({ kind: "saving" });
      void this.save();
      this.lookAgain();
      return false;
    }
    if ((this.unsaved() || back) && keep && f?.text !== this.latest) {
      const both = f && known && !chosen && !same ? this.ev.merge?.(this.saved, this.latest, f.text) ?? null : null;
      if (this.draft) this.form = f; // (what its line endings are is known again)
      if (f && same) {
        this.base = { sha: r.sha256, version: r.version };
        this.saved = f.text;
        this.form = f;
        this.undone = false;
        this.draft = null;
        this.theirs = null;
        this.set({ kind: this.loc.writable() ? "saving" : "clean" });
        void this.save();
      } else if (both !== null) {
        this.base = { sha: r.sha256, version: r.version };
        this.saved = f!.text;
        this.form = f;
        this.latest = both;
        this.theirs = null;
        this.done++;
        this.ev.text(both);
        this.set({ kind: "saving" });
        void this.save();
      } else {
        this.theirs = { version: r.version, sha: r.sha256 };
        this.undone ||= back || unsure;
        this.set({ kind: "conflict", why: "changed" });
      }
      this.lookAgain();
      return false;
    }
    this.undone = false;
    this.draft = null;
    this.theirs = null;
    this.failedChoice = null;
    this.done++;
    if (!f) {
      this.base = null;
      this.latest = this.saved = "";
      this.goneVersion = r.version;
      this.set({ kind: "gone", why: "not a text file" });
      this.lookAgain();
      return false;
    }
    this.base = { sha: r.sha256, version: r.version };
    this.form = f;
    this.saved = this.latest = f.text;
    this.ev.text(f.text);
    this.set({ kind: "clean" });
    this.lookAgain();
    return true;
  }

  private halfFrom = 0; // (since when the file reads as half of one; 0: it doesn't)
  /** `r`, or what is there a moment later where that is only half of a file (DocEvents.whole). `n`: the read it's for;
   *  `wait`: false where the person asked for the file as it is. */
  private async asWhole(r: Awaited<ReturnType<FileLocation["read"]>>, n: number, wait: boolean) {
    if (!this.ev.whole) return r;
    // (also one cut within a letter, which is no text at all)
    const half = () => { const f = dec(r.bytes), is = !f || !this.ev.whole!(f.text); if (!is) this.halfFrom = 0; return is; };
    // (a file that was one already as it was read last: nothing to wait for)
    if (!half() || !wait || !this.base || this.unshown()) return r;
    this.halfFrom ||= Date.now();
    while (n === this.readNo && this.alive && Date.now() - this.halfFrom < HALF_MS) {
      await new Promise((go) => setTimeout(go, 200));
      if (n !== this.readNo || !this.alive) break;
      r = await this.fetch();
      if (!half()) break;
    }
    return r;
  }

  /** The file is there, and too large to be given whole: said so, never as a place that can't be reached (each try would
   *  answer the same); it's shown once it's smaller.  Text of the person's that isn't saved stays, and is asked about. */
  private tooLarge(why: string, asked: number, chosen: boolean, typed: string) {
    // (no write of ours is what's there, nor can one land on it)
    this.looked("", asked);
    this.hear();
    this.theirs = null;
    if (this.unsaved() && (!chosen || this.latest !== typed)) { this.set({ kind: "conflict", why: "changed" }); return; }
    this.base = this.draft = this.form = this.goneVersion = this.failedChoice = null;
    this.latest = this.saved = "";
    this.done++;
    this.set({ kind: "gone", why, large: true });
  }

  /** One read of the file, bounded (opening it, or a file known to be slow, longer). */
  private async fetch(): ReturnType<FileLocation["read"]> {
    // (a place out of reach that gives a saved copy of its files: the person's unsaved text is never weighed against
    //  that, maybe an older one; it waits for the place itself. Nor when it was typed, or put back, as the copy was read)
    const waits = () => { if (this.unsaved() && this.loc.copied?.()) throw Object.assign(new Error(`${this.loc.label} isn't connected`), { code: "offline" }); };
    waits();
    const t = Date.now(), { path } = this;
    const heard = this.ev.reading?.(this.base?.version ?? null, async () => { const [v] = await within(this.loc.versions([path]), 5000, path); return v && !("missing" in v) ? v.version : null; });
    const r = await within(this.loc.read(this.path), this.base ? Math.max(READ_MS, 4 * this.readMs) : OPEN_MS, this.path);
    this.sums = r.sha256 === (await sha256Bytes(r.bytes));
    waits();
    this.readMs = Math.max(this.readMs, Date.now() - t);
    if (heard && !r.copied) { const f = dec(r.bytes); if (f) heard(f.text, r.version); }
    this.ofCopy = !!r.copied;
    this.form ??= dec(r.bytes); // (text put back over a file not read till now: written with its line endings)
    return r;
  }

  /** The file was seen at `sha` (null: not there) by a read asked at `asked`: what it has is known.  Of the writes that
   *  never answered, only one still on its way, made on this very version, can land yet: any other that isn't what's
   *  there never will, and the same text there later is someone else's. */
  private looked(sha: string | null, asked: number) {
    this.unknown = false;
    this.sent = this.sent.filter((x) => x.on === sha && (x.over === null || x.over > asked));
  }

  /** The person typed: their text is `t`. Written after the caller's debounce, with save(). False: it isn't taken, so it's
   *  in the view alone, and state() says so till something typed is taken again. */
  edit(t: string): boolean {
    const taken = this.take(t);
    if (this.refused !== !taken) { this.refused = !taken; if (this.alive) this.ev.state(); }
    return taken;
  }
  private refused = false; // (typed, and not taken)
  private take(t: string): boolean {
    if (!this.alive) return lf(t) === this.latest && !this.refused;
    // (typed over a file that went: asked (Save as new), never dropped, nor taken for saved if the file comes back)
    if (this.st.kind === "gone" && this.base && lf(t) !== this.latest) {
      this.latest = lf(t);
      this.theirs = null;
      this.set({ kind: "conflict", why: "missing" });
      return true;
    }
    // (nothing new; or typed where the file isn't shown, or not read yet)
    if (this.st.kind === "gone" || (this.st.kind === "loading" && !this.draft) || (this.base === null && this.draft === null)) return lf(t) === this.latest;
    this.latest = lf(t);
    return true;
  }

  /** Resolves once the file's opening read has answered, whatever it said. */
  async ready(): Promise<void> { await this.opened; }

  /** Its place connected again (another FileLocation of the same place): read, asked about and written through that one
   *  from here on, once a write on its way through the old one is over. */
  connect(loc: FileLocation): Promise<void> {
    if (!this.alive || loc === this.loc) return Promise.resolve();
    this.off();
    this.loc = loc;
    this.off = loc.onChange(() => void this.changedElsewhere(), this.path);
    if (!this.base) { this.opened = this.read(); return this.opened.then(() => this.queue); }
    return this.line(async () => { await this.read(); }).then(() => this.queue);
  }

  /** Its file is about to be renamed or moved: nothing of it is read or written till stay() or moved(), what's written
   *  meanwhile waiting in line. Resolves once a write on its way has answered; false: none did in `ms`, or one that never
   *  answered may still land, so moved now, its text could go to where the file was. */
  async hold(ms = Infinity): Promise<boolean> {
    this.moves++;
    this.held ??= new Promise((r) => { this.go = r; });
    // (what a look at it, or a read, on its way says is of before)
    this.checkNo++;
    if (this.reading && this.st.kind !== "loading") { this.readNo++; this.unread = true; }
    this.recheck = true;
    for (const t0 = Date.now(); this.writing || this.flying(); await new Promise((r) => setTimeout(r, 20))) if (Date.now() - t0 > ms) return false;
    return true;
  }
  /** It wasn't renamed or moved after all. */
  stay() { if (this.moves) { this.moves--; void this.goOn(this.unread); } else if (!this.held) this.lookAgain(); }
  /** Written again, read first if `read`, unless its file is being renamed once more by then. */
  private async goOn(read: boolean) {
    const no = ++this.turn;
    try { if (read && !this.moves && this.alive) { this.unread = false; await this.read(); } }
    finally { if (!this.moves && no === this.turn) { const f = this.go; this.held = this.go = null; f?.(); this.lookAgain(); } }
  }
  /** It's at `path` now: read, asked about and written there from here on. Read before anything is written: a location may
   *  give the same text another version by its new name. */
  async moved(path: string): Promise<void> {
    this.path = path;
    this.renamed = true;
    this.off();
    this.off = this.loc.onChange(() => void this.changedElsewhere(), path);
    if (this.moves) this.moves--;
    if (this.moves) { this.unread = true; return; } // (being renamed again: read where it is after that)
    await this.goOn(true);
    await this.queue;
  }

  private hear() { const t = this.ev.typed?.(); if (t !== null && t !== undefined) this.take(t); }

  /** The version read just now can't be shown by the view (not a notebook, say): the text there didn't come from it, so
   *  nothing is written over it unasked. */
  cantShow() { if (this.base) this.disputed = this.base.sha; }
  /** Whether the file is still a version the view can't show. */
  unshown(): boolean { return this.base !== null && this.base.sha === this.disputed; }

  /** The file as it is now can't be shown by the view (not a notebook, say), and the person has edits over an earlier one:
   *  asked, as any change elsewhere is, before anything is written over it. */
  dispute() {
    if (!this.alive || !this.base || this.st.kind === "conflict") return;
    this.writeNo++;
    this.disputed = this.base.sha;
    this.theirs = { ...this.base };
    this.set({ kind: "conflict", why: "changed" });
  }

  /** Unsaved text kept from before a reload of the page, that came from version `baseSha`: put back, at once (it's the
   *  person's text from here on, whatever the file's read answers). The file still that version: written as an edit;
   *  another, or not known: asked (Keep mine / Reload theirs); gone: asked (Save as new); not reachable: kept. Resolves
   *  once that's settled. `sent`: a write of ours that hadn't answered then (unanswered). Called right after the
   *  constructor. */
  async restore(text: string, baseSha: string | null, sent: Sent | null = null): Promise<void> {
    if (!this.alive || this.unsaved()) return;
    this.draft = { base: baseSha };
    // (made by the page before this one: it may land for as long as a write may take, no longer)
    if (sent) this.sent = [{ ...sent, over: Date.now() + WRITE_MS }];
    this.latest = lf(text);
    if (this.st.kind !== "loading") { this.base = null; this.opened = this.read(); }
    await this.opened;
    await this.queue;
  }

  /** Its place registered anew: from where `o`, the doc of this very file on the place as it was, left off, with nothing of the
   *  person's unsaved there: what's shown is known to come from that version, so what's typed from now on is taken; and the
   *  file is read there, as after any change. Called right after the constructor; false: it can't, restore. */
  from(o: LocationDoc): boolean {
    if (!this.alive || !o.base || o.st.kind !== "clean" || o.unsaved() || o.asking || o.refused || o.disputed !== null) return false;
    this.readNo++; // (the opening read isn't made)
    this.base = { ...o.base };
    this.form = o.form;
    this.saved = this.latest = o.latest;
    this.sent = o.sent.map((x) => ({ ...x, over: x.over ?? Date.now() + WRITE_MS }));
    this.sums = o.sums;
    this.ofCopy = o.ofCopy;
    this.st = { kind: "clean" };
    this.opened = Promise.resolve().then(() => this.read());
    return true;
  }

  /** Write the newest text, on the base it came from. Resolves when this write (and those before it) are done. */
  save(): Promise<void> {
    const no = ++this.writeNo;
    return this.line(() => this.writeNow(no));
  }

  /** in the one line of writes */
  private line(f: () => Promise<void>): Promise<void> {
    const go = async () => { while (this.held) await this.held; await f(); };
    this.queue = this.queue.then(go, go);
    return this.queue;
  }

  private movedAt = 0; // (when a piece of a write of ours last arrived, where it goes in pieces)
  private stop: (() => void) | null = null; // (no more of the write on its way is sent)
  private going = 0; // (how large the text is that is being saved, once that takes a while)
  private arrived: number | null = null; // (…and how much of it has arrived, where it goes in pieces)
  private gone = 0; // (…and how much of it was said to have left: never less after that)
  /** "Saving…", or of a large text how much of it has arrived; else how much has left this browser, where nothing else is on
   *  its way with it. */
  saving(): string {
    const own = this.arrived !== null, left = this.going && Math.max(0, Math.min(this.going, own ? this.going - this.arrived! : Math.ceil(this.loc.left?.() ?? 0))), mb = (n: number) => (n / 1e6).toFixed(1);
    if (!left || (!own && sending > 1) || this.going - left < this.gone) return "Saving…";
    this.gone = this.going - left;
    return `Saving, ${mb(this.gone)} of ${mb(this.going)} MB`;
  }
  /** How long `out` may take on its way. */
  private takes(out: string): number { return this.loc.takes?.(enc.encode(out).length) ?? 0; }
  /** What sends a text there, the file's or a copy's: it has `ms`, and for as long as pieces of it arrive, WRITE_MS after each;
   *  given up, no more of it is sent. */
  private async upload<T>(f: (way: OnItsWay) => Promise<T>, ms: number, what: string): Promise<T> {
    const stop = new AbortController();
    let at = 0;
    this.movedAt = 0;
    this.stop = () => stop.abort();
    try { return await within(f({ signal: stop.signal, moved: (have) => { this.movedAt = at = Date.now(); this.arrived = have ?? this.arrived; } }), ms, what, () => at + WRITE_MS); }
    catch (e) { stop.abort(); throw e; }
  }
  /** One of our own writes: changes told while it's on its way are looked at after it answers; a read still on its way as
   *  it begins, or as it ends, is older than it, and never applied over it: looked at again then, instead. */
  private async ours<T>(f: (way: OnItsWay) => Promise<T>, ms: number): Promise<T> {
    this.writing++;
    this.readNo++;
    let late = false;
    // (one that ends after its time limit: whatever it did, the file is looked at again)
    try { return await this.upload((way) => f(way).finally(() => { if (late) { this.recheck = true; this.lookAgain(); } }), WRITE_MS + ms, this.path); }
    catch (e) { late = true; throw e; }
    finally { this.writing--; this.done++; this.readNo++; if (this.reading) this.recheck = true; }
  }
  /** A write of ours on its way (`value` over the version `on`): remembered until the location's answer; thrown if there
   *  was none, and then it may have landed. `ms`: how long its bytes may take. */
  private async send<T>(value: string, on: string | null, ms: number, f: (current: () => boolean, way: OnItsWay) => Promise<T>): Promise<T> {
    const x: Flight = { text: value, on, over: null };
    this.sent = [...this.sent, x];
    this.unknown = true;
    this.set({ kind: "saving" });
    const size = enc.encode(value).length, tick = size >= SAID_FROM ? setInterval(() => { this.going = size; if (this.alive) this.ev.moves?.(); }, 500) : undefined;
    let given = false; // (its time limit passed: it starts nothing more)
    const counts = this.loc.left ? 1 : 0;
    sending += counts;
    const r = await this.ours((way) => f(() => this.alive && !given && !this.handed, way).finally(() => { x.over = Date.now(); }), ms).catch((e) => { given = true; throw e; }).finally(() => { clearInterval(tick); this.going = this.gone = 0; this.arrived = null; sending -= counts; });
    this.unknown = false;
    this.sent = [];
    return r;
  }
  /** Write `out` (the person's text `value` as the file has it) over the version `sha`. */
  private put(value: string, out: string, { sha, version }: { sha: string; version: string }): Promise<WriteResult | { unsure: true }> {
    const before = this.sent; // (those that may still land, or have since the file was read: one from before a reload of the page too)
    const write = async (sha: string, on: string, current: () => boolean, way: OnItsWay) => {
      const told = this.ev.writing && (await this.ev.writing(value, on));
      if (this.handed) { told?.(null); throw new Error("not written: it goes into a copy"); }
      if (told && !current()) { told(null); throw new Error("not written: it was closed, or took too long"); }
      const bytes = enc.encode(out), r = await this.loc.writeIfUnchanged(this.path, bytes, sha, undefined, undefined, way);
      told?.("ok" in r ? r.version : null);
      return !("ok" in r) || (await this.confirmed(r, bytes, sha)) ? r : { unsure: true as const };
    };
    // (twice, where what's there may turn out to be an earlier write of ours: below)
    const ms = this.takes(out);
    return this.send(value, sha, before.length ? 2 * ms : ms, async (current, way) => {
      const r = await write(sha, version, current, way);
      if (!("conflict" in r) || !before.length) return r;
      // (what's there may be an earlier write of ours that never answered)
      const now = await this.fetch(), f = dec(now.bytes);
      if (!f || !before.some((x) => x.text === f.text)) return r;
      if (f.text === value) return { ok: true, version: now.version, sha256: now.sha256 };
      return current() ? write(now.sha256, now.version, current, way) : r;
    });
  }
  private sums = false; // (its place's sha256 is one of the bytes, as it was read last: a computer's is a word of its own for them)
  /** Whether the place says that the file, where it is now, is what was written over `base`: `bytes`, as the version `r`. One that
   *  can't say where its files are, or doesn't answer now, has said it with the write. Of a later version of the same file, what
   *  was written was taken, and it's read after this, unless the file is as it was before the write again. */
  private async confirmed(r: { version: string; sha256: string }, bytes: Uint8Array, base: string): Promise<boolean> {
    if (this.sums && r.sha256 !== (await sha256Bytes(bytes))) return false;
    if (!this.loc.where) return true;
    const v = await within(this.loc.versions([this.path]), 5000, this.path).then((x) => x[0], () => null);
    if (v === null) return true;
    if (!v || "missing" in v) return false;
    if (v.version === r.version) return true;
    const file = this.loc.fileOf?.(r.version);
    if (!file || this.loc.fileOf!(v.version) !== file) return false;
    const now = await this.fetch().catch(() => null);
    if (!now || now.sha256 === base || this.loc.fileOf!(now.version) !== file) return false;
    this.recheck = true;
    return true;
  }
  /** A change told while it couldn't be looked at: looked at now, if it can be. */
  lookAgain() {
    if (!this.recheck || this.ev.composing?.() || this.writing || this.held || this.st.kind === "loading" || this.st.kind === "conflict") return;
    this.recheck = false;
    void this.changedElsewhere();
  }

  /** A save that got no answer, or none that says why: said, and tried again by itself (a refusal is the person's to see to). */
  private failed(e: unknown) {
    this.set({ kind: "failed", why: msg(e) });
    this.rest();
    if (unanswered(e)) this.later();
  }
  /** no next try */
  private rest() { clearTimeout(this.again); this.due = false; }
  private later() {
    clearTimeout(this.again);
    this.due = true;
    if (this.handed) return;
    this.again = setTimeout(() => {
      this.due = false;
      if (!this.alive || !this.unsaved() || !this.loc.writable()) return;
      if (this.st.kind === "failed") void this.save(); else if (this.st.kind === "away") void this.seek();
    }, this.wait);
    this.wait = Math.min(2 * this.wait, AGAIN_MS[1]);
  }
  /** The file read for a save: one that can't be read now is asked again by itself, one that may not be read isn't. */
  private async seek() {
    await this.read();
    if (this.alive && this.st.kind === "away" && !this.denied && this.unsaved()) this.later();
  }
  private denied = false; // (the last read that failed was refused)
  private again: ReturnType<typeof setTimeout> | undefined;
  private due = false; // (the next try is still to come)
  private handed = false; // (closing, what the person has goes into a copy: nothing of it goes into the file any more)
  private wait = AGAIN_MS[0];

  private async writeNow(no: number) {
    if (!this.alive || this.handed || no !== this.writeNo) return; // (a newer save will write the newer text)
    if (!this.base) return;
    // (the location can't be written now (a host gone offline): said, the text kept here; written when it's back)
    if (!this.loc.writable()) {
      if (this.latest !== this.saved && (this.st.kind === "clean" || this.st.kind === "saving" || this.st.kind === "failed")) this.set({ kind: "failed", why: "not connected: kept here, and saved when it's back" });
      return;
    }
    if (this.st.kind === "conflict" || this.st.kind === "gone" || this.st.kind === "loading" || this.st.kind === "away") return;
    // (a write of ours never answered: what the file has now is asked first, so nothing goes over it, or goes twice)
    if (this.unknown && this.latest !== this.saved) {
      const on = this.base;
      this.set({ kind: "saving" });
      let v;
      // (behind what is still on its way there, so its answer is from after that)
      try { v = (await within(this.loc.versions([this.path]), READ_MS + (this.loc.takes?.(0) ?? 0), this.path))[0]; }
      catch (e) { if (this.alive && this.base === on && this.state().kind === "saving") this.failed(e); return; }
      if (!this.alive || this.state().kind !== "saving") return;
      // (renamed or moved by now: it waits in line for its new name)
      if (this.held) { void this.save(); return; }
      if (this.base !== on || !v || "missing" in v || v.version !== on.version) {
        await this.seek();
        // (a write of ours it was: this one goes over it now, in place of the save that read asked for)
        no = ++this.writeNo;
        if (!this.alive || !this.base || this.unknown || this.state().kind !== "saving") return;
      }
    }
    const value = this.latest;
    // (the text the file had, but a write of ours never answered: read it first, whichever landed)
    if (value === this.saved && this.unknown) { await this.seek(); return; }
    if (value === this.saved) { if (this.st.kind !== "clean") this.set({ kind: "clean" }); return; }
    const on = this.base, out = this.fileText(), known = !this.sent.length;
    let r;
    try { r = await this.put(value, out, on); }
    catch (e) { if (this.alive) this.failed(e); this.lookAgain(); return; }
    if (!this.alive) return;
    // (not confirmed: read, and the person's text weighed against that as unsaved still)
    if ("unsure" in r) { await this.seek(); this.lookAgain(); return; }
    // (changed there meanwhile: read, to merge the two, or ask; a write before this one never answered: asked)
    if ("conflict" in r && this.ev.merge && known) { await this.seek(); return; }
    if ("conflict" in r && !known) this.undone = true;
    this.took(r, value, out);
    this.lookAgain();
  }

  /** A write's answer: written (the base moves), refused because it changed (what's there now is what the person is asked
   *  about), or refused because it went. */
  private took(r: Awaited<ReturnType<FileLocation["writeIfUnchanged"]>>, value: string, out: string) {
    if ("ok" in r) {
      this.base = { sha: r.sha256, version: r.version };
      this.saved = value;
      this.form = dec(enc.encode(out));
      this.undone = false;
      this.draft = null;
      this.theirs = null;
      this.set(this.latest === value ? { kind: "clean" } : { kind: "saving" });
      if (this.latest !== value) void this.save();
    } else if ("conflict" in r) {
      this.theirs = { version: r.current.version, sha: r.current.sha256 };
      this.set({ kind: "conflict", why: "changed" });
    } else { this.theirs = null; this.set({ kind: "conflict", why: "missing" }); }
  }

  /** The file has exactly the person's text, at `r`. */
  private has(r: { bytes: Uint8Array; version: string; sha256: string }) {
    const f = dec(r.bytes)!;
    this.readNo++; // (a read still on its way is older)
    this.base = { sha: r.sha256, version: r.version };
    this.form = f;
    this.saved = f.text;
    this.undone = false;
    this.draft = null;
    this.theirs = null;
    this.failedChoice = null;
    this.looked(r.sha256, Date.now());
    this.done++;
    this.set({ kind: this.latest === f.text ? "clean" : "saving" });
    if (this.latest !== f.text) void this.save();
  }

  /** Someone else changed the location (or its status): read again if nothing here is unsaved, else ask the person. */
  private async changedElsewhere() {
    if (!this.alive) return;
    // (opening, already asking, or maybe our own write: looked at once that's over)
    if (this.st.kind === "loading" || this.st.kind === "conflict" || this.writing || this.held || this.ev.composing?.()) { this.recheck = true; return; }
    // (a saved copy says nothing about what the person hasn't saved: fetch())
    if ((this.unsaved() || (this.ev.live && this.base && !this.ofCopy)) && this.loc.copied?.()) return;
    // (away: the location may be back)
    if (this.st.kind === "away") { await this.read(); return; }
    const before = this.done, no = ++this.checkNo;
    let v;
    // (the location couldn't say: unreachable (offline), nothing changes here; refused (a permission): said, as a file
    //  that can't be read now, unless the person's text is unsaved; read again at the next change, or Try again)
    try { v = (await this.loc.versions([this.path]))[0]; }
    catch (e) {
      const code = (e as { code?: string })?.code;
      if (this.alive && no === this.checkNo && code && code !== "offline" && this.st.kind === "clean" && !this.unsaved()) this.set({ kind: "away", why: msg(e) });
      return;
    }
    // (an older question's answer says nothing: the newer one's decides)
    if (!this.alive || no !== this.checkNo) return;
    // (an answer from before a read or one of our writes answered, or while one is on its way: looked at again)
    if (this.done !== before || this.writing) { await this.changedElsewhere(); return; }
    // (gone: there again, or another version of what wasn't text)
    if (this.st.kind === "gone") { if (v && !("missing" in v) && v.version !== this.goneVersion) await this.read(); return; }
    if (!this.base) return;
    this.hear();
    const unsaved = this.unsaved() || this.st.kind === "saving" || this.st.kind === "failed";
    if (!v || "missing" in v) {
      this.theirs = null;
      this.goneVersion = null;
      this.set(unsaved ? { kind: "conflict", why: "missing" } : { kind: "gone", why: "deleted or moved", ...this.goesOn() });
      return;
    }
    // (unchanged there, and a save of ours that couldn't be made (offline) is still owed: made now)
    if (v.version === this.base.version) { if (this.st.kind === "failed" && this.unsaved() && this.loc.writable()) void this.save(); return; }
    // (maybe a write of ours that never answered, or a change that merges with the person's: read, to know)
    if (unsaved && !this.sent.length && !this.ev.merge) { this.theirs = { version: v.version, sha: null }; this.set({ kind: "conflict", why: "changed" }); return; }
    await this.read();
  }

  /** The file as it is now, asked of its place, and what's new in it taken in as any change elsewhere is. When this
   *  resolves the view has it, or state() is why not (the person is asked, or it's gone). Throws when it can't be known
   *  now: with the code "offline" till its place is connected again. */
  async look(): Promise<void> {
    for (let tries = 0; this.alive; await new Promise((r) => setTimeout(r, 50))) {
      while (this.held) await this.held;
      await this.queue;
      if (!this.alive || this.st.kind === "conflict") return;
      if (this.writing || this.ev.composing?.()) continue;
      const off = () => Object.assign(new Error(`${this.loc.label} isn't connected`), { code: "offline" });
      const before = this.done, v = (await within(this.loc.versions([this.path]), READ_MS, this.path).catch((e) => { throw e?.code ? e : off(); }))[0];
      if (this.loc.copied?.()) throw off();
      if (this.done !== before || this.writing || this.held || !this.alive) continue;
      if (v && !("missing" in v) && v.version === this.base?.version) return;
      await this.read();
      const st = this.st as DocState;
      if (st.kind === "gone") return;
      if (st.kind === "away" && (this.loc.status() !== "online" || ++tries > 3)) throw this.loc.status() !== "online" ? off() : new Error(st.why);
    }
  }

  /** Reload theirs: the person's unsaved text dropped by their choice, the file as it is now shown. */
  async reloadTheirs(): Promise<void> {
    this.writeNo++; // (a write waiting in line is dropped)
    // (their text as it is at the click: what they type while this waits its turn is newer than the choice)
    this.hear();
    const typed = this.latest, mine = this.choose();
    await this.line(async () => { if (mine()) await this.read(mine, typed); });
    await this.queue; // (and that newer text's write, if the file is still the version it came from)
  }

  /** Read again from where it is (the person's Reload, said yes to), whatever the state: their unsaved text dropped,
   *  unless they've typed since. */
  async reload(): Promise<void> {
    if (this.st.kind === "conflict") return this.reloadTheirs();
    this.writeNo++;
    this.hear();
    const typed = this.latest;
    await this.line(async () => { if (this.alive) await this.read(() => this.alive, typed); });
    await this.queue;
  }

  /** Keep mine: the person's text written over the version they were asked about. Another there by now, told or not: asked
   *  again, about that one. A failure leaves their text unsaved and says so; nothing reads over it. */
  keepMine(): Promise<void> {
    this.writeNo++; // (the debounced save waits behind this; the newest text is written by it, after)
    this.hear();
    const mine = this.choose();
    return this.line(async () => {
      if (!mine() || this.st.kind !== "conflict") return;
      if (this.st.why === "missing") return this.saveAsNewNow();
      const again = (why: string | null, kind: "changed" | "missing" = "changed") => { this.failedChoice = why; this.set({ kind: "conflict", why: kind }); };
      let sha = this.theirs?.sha;
      if (!sha) {
        let r;
        try { r = await this.fetch(); }
        catch (e) {
          if (!mine()) return;
          if (isGone(e)) { this.theirs = null; again(null, "missing"); } else again(msg(e));
          return;
        }
        if (!mine()) return;
        if (dec(r.bytes)?.text === this.latest) { this.has(r); return; } // (it says what they want it to: nothing to ask)
        const asked = this.theirs?.version;
        this.theirs = { version: r.version, sha: r.sha256 };
        if (r.version !== asked) { again(CHANGED_AGAIN); return; }
        sha = r.sha256;
      }
      const value = this.latest, out = this.fileText();
      let r;
      try { r = await this.put(value, out, { sha, version: this.theirs!.version }); }
      catch (e) {
        // (not written: still the person's choice to make, their text unsaved; said why)
        again(msg(e));
        this.lookAgain();
        return;
      }
      if ("unsure" in r) { this.theirs = null; again(CHANGED_AGAIN); this.lookAgain(); return; }
      this.failedChoice = "conflict" in r ? CHANGED_AGAIN : null;
      this.took(r, value, out);
      this.lookAgain();
    });
  }

  /** Why the person's last choice (Keep mine, Save as new) didn't go, if it didn't: the page says it on the bar. */
  failedChoice: string | null = null;

  /** Save as new: the person's text as a new file at this path (it went elsewhere). */
  saveAsNew(): Promise<void> {
    this.writeNo++;
    const mine = this.choose();
    return this.line(async () => { if (mine()) await this.saveAsNewNow(); });
  }
  private async saveAsNewNow(): Promise<void> {
    if (!this.alive) return;
    const value = this.latest, out = this.fileText();
    const there = () => this.fetch();
    try {
      await this.send(value, null, this.takes(out), async (_current, way) => {
        const told = this.ev.writing && (await this.ev.writing(value, ""));
        // (written, its version is had by the read below)
        try { await this.loc.create(this.path, enc.encode(out), undefined, way); } catch (e) { told?.(null); throw e; }
      });
      const r = await there();
      const now = dec(r.bytes);
      this.failedChoice = null;
      if (now?.text === value) this.has(r);
      else {
        this.theirs = { version: r.version, sha: r.sha256 };
        this.set({ kind: "conflict", why: "changed" });
      }
    } catch (e) {
      // (taken meanwhile: theirs is there now, a change elsewhere, the person chooses again; anything else (offline,
      //  refused): said on the bar, the choice still theirs, the text unsaved)
      const taken = (e as { code?: string }).code === "exists";
      let r = taken ? await there().catch(() => null) : null;
      // (another file has the name, and what is typed here went on elsewhere, in one that's gone: never a question about
      //  that other one, but a copy beside it)
      if (taken && !r && this.alive && this.ev.beside) try { this.ev.beside(await this.keepCopy(enc.encode(out)), "missing"); r = await there(); } catch (e) { this.failedChoice = msg(e); this.set({ kind: "conflict", why: "missing" }); this.lookAgain(); return; }
      if (r && dec(r.bytes)?.text === value) { this.failedChoice = null; this.has(r); this.lookAgain(); return; } // (ours, its answer lost)
      this.theirs = r && { version: r.version, sha: r.sha256 };
      this.failedChoice = taken ? null : msg(e);
      this.set({ kind: "conflict", why: taken ? "changed" : "missing" });
    }
    this.lookAgain();
  }

  /** Try again: a failed write written; a file that couldn't be read, read. */
  retry(): Promise<void> {
    // (read as a change elsewhere is: text of the person's that isn't saved is never replaced by it, they're asked)
    // (never opened yet: there's nothing to write, so nothing waits for it)
    if (this.st.kind === "away") return (this.base ? this.line(async () => { await this.read(); }) : this.read()).then(() => this.queue);
    this.refused = false;
    if (this.st.kind === "failed") this.st = { kind: "saving" };
    return this.save();
  }

  /** Close: the newest text written (at most `ms`); what isn't in the file then is kept as a copy beside it where the
   *  location takes new files (bounded too). Returns what couldn't be kept (for a download), or null; the doc stays open
   *  until it's kept, so Try again can. Asked again while it closes: the same close (never a second copy). */
  close(ms = 3000): Promise<{ text: string; why: string } | null> {
    return (this.closing ??= this.closeNow(ms).finally(() => { this.closing = null; }));
  }
  private async closeNow(ms: number): Promise<{ text: string; why: string } | null> {
    if (!this.alive) return null;
    // (every write of ours on its way answered first, then the newest text written: a write still going when the person
    //  undid their change back to what the file had would otherwise land after the close, unseen; bounded)
    const writes = this.st.kind !== "conflict" && this.st.kind !== "gone";
    let enough = false;
    const settle = async () => {
      for (let k = 0; k < 5 && !enough; k++) {
        if (writes && this.unsaved() && this.st.kind !== "conflict" && this.st.kind !== "gone") void this.save();
        const q = this.queue;
        await q.catch(() => {});
        // (one past its time limit may still land: waited for too)
        while (this.flying() && !this.writing && !enough) await new Promise((r) => setTimeout(r, 50));
        if (q === this.queue && !this.flying() && !(writes && this.unsaved() && this.st.kind !== "conflict" && this.st.kind !== "gone" && this.st.kind !== "away")) return;
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    // (a big one on a slow line gets the time it takes, with one more for what was typed since: saved so, not copied as well)
    const more = writes && this.unsaved() && this.loc.writable() ? 2 * this.takes(this.fileText()) : 0;
    const till = (r: (x: unknown) => void, ms: number) => { timer = setTimeout(() => { const on = this.movedAt + WRITE_MS - Date.now(); if (this.flying() && on > 0) till(r, on); else r(0); }, ms); };
    await Promise.race([settle(), new Promise((r) => till(r, ms + more))]).finally(() => { enough = true; clearTimeout(timer); });
    // (given up: no more of it is sent, before a copy)
    if (this.flying()) this.stop?.();
    const value = this.latest, out = this.fileText();
    // (a write of ours still going past the bound: what the file will have isn't known, so the newest text is kept too)
    const lost = this.unsaved() || (this.base !== null && this.flying());
    let kept: { text: string; why: string } | null = null;
    if (lost) {
      if (this.loc.writable()) {
        // (a write past the bound may have ended while the copy was made, in the file after all: said as it is once that's
        //  done. One that never answered may have landed: not said to be lost there)
        const saved = () => !this.unsaved() && !this.sent.length && this.st.kind !== "conflict" && this.st.kind !== "gone";
        this.handed = true;
        clearTimeout(this.again);
        try {
          const name = (await this.upload((way) => this.keepCopy(enc.encode(out), way), 10_000 + this.takes(out), "keeping a copy")).path;
          this.keptSay = { as: name, text: `${this.path}: ${saved() ? "your last changes are saved; there's a copy of them too," : `your last changes ${this.sent.length ? "may not be" : "weren't"} saved there; they're kept as`} ${name}.` };
        }
        catch (e) { if (!saved()) kept = { text: value, why: msg(e) }; }
      } else kept = { text: value, why: "this place takes no new files here" };
    }
    // (kept nowhere: still open, so a Try again can keep it; else let go)
    if (!kept) { this.alive = false; this.off(); }
    else if (this.handed) { this.handed = false; if (this.due) this.later(); }
    return kept;
  }

  /** "name (copy).ext", "name (copy 2).ext", ...: never over another file. */
  private async keepCopy(bytes: Uint8Array, way?: OnItsWay): Promise<LocationEntry> {
    for (let i = 1; i <= 50; i++) {
      const name = copyPath(this.path, i);
      try { return await this.loc.create(name, bytes, undefined, way); }
      // (only a taken name moves to the next; anything else (offline, refused) is said)
      catch (e) { if ((e as { code?: string }).code !== "exists" || i === 50) throw e; }
    }
    throw new Error("no free name for a copy");
  }

  /** Let go without writing (the page already closed it). */
  dispose() { this.alive = false; this.off(); const f = this.go; this.held = this.go = null; f?.(); }
}
