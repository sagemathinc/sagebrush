// What is typed on a board is kept as it is typed, like a notebook's cells: a moment after the last key, while typing
// goes on without one a little later at most, and at once as the page goes or is out of sight (edit.ts). Whatever has a
// field open on the board (a note, a code item, an arrow's label, the board's title) says each key here.

/** After the last key (the notebook's); and after the first one not kept yet, for someone who doesn't stop. */
export const KEEP_MS = 500, KEEP_AT_MOST_MS = 2000;

/** Whether the page is out of sight (it may be ended there), or going. */
export type Going = false | "away" | "gone";

/** Those with something to keep; `keys`: how often something was typed, to tell whether anything was since. */
export class Due extends Set<Typing> { keys = 0; }

export class Typing {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private since: number | null = null;
  /** `keep` keeps what the field says now; false: not now (a change is being drawn), asked again. `due`: those with
   * something to keep. */
  constructor(private keep: (going: Going) => boolean, private due: Due) {}
  /** Something is typed, or an input method begins. */
  key() { this.due.keys++; }
  /** A key. */
  touch() {
    this.key();
    this.later();
  }
  private later() {
    const now = Date.now();
    this.since ??= now;
    this.due.add(this);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.now(), Math.max(0, Math.min(KEEP_MS, this.since + KEEP_AT_MOST_MS - now)));
  }
  /** Something to keep with the next key, or as the page goes: not by itself. */
  wait() {
    this.since ??= Date.now();
    this.due.add(this);
  }
  /** Kept now, if anything is due. */
  now(going: Going = false) {
    if (this.since === null) return;
    this.stop();
    if (!this.keep(going)) this.later();
  }
  /** Nothing is due any more (the field is left: what it says is kept as before, or let go). */
  stop() {
    clearTimeout(this.timer);
    this.since = null;
    this.due.delete(this);
  }
}
