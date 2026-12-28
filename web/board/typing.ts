// What is typed on a board is kept as it is typed, like a notebook's cells: a moment after the last key, while typing
// goes on without one a little later at most, and at once as the page goes or is out of sight (edit.ts). Whatever has a
// field open on the board (a note, a code item, an arrow's label, the board's title) says each key here.

/** After the last key (the notebook's); and after the first one not kept yet, for someone who doesn't stop. */
export const KEEP_MS = 500, KEEP_AT_MOST_MS = 2000;

export class Typing {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private since: number | null = null;
  /** `keep` keeps what the field says now (`going`: the page is); false: not now (a change is being drawn), asked again.
   * `due`: those with something to keep. */
  constructor(private keep: (going: boolean) => boolean, private due: Set<Typing>) {}
  /** A key. */
  touch() {
    const now = Date.now();
    this.since ??= now;
    this.due.add(this);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.now(), Math.max(0, Math.min(KEEP_MS, this.since + KEEP_AT_MOST_MS - now)));
  }
  /** Kept now, if anything is due. */
  now(going = false) {
    if (this.since === null) return;
    this.stop();
    if (!this.keep(going)) this.touch();
  }
  /** Nothing is due any more (the field is left: what it says is kept as before, or let go). */
  stop() {
    clearTimeout(this.timer);
    this.since = null;
    this.due.delete(this);
  }
}
