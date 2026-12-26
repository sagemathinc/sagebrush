// An end of a relay's pipe that says what it has read, and sends no faster than the other end reads (marks.ts has the
// texts, and why). Both ends use it: the host (link/relaylink.ts) and the page (web/workspace/hostlink/host-client.ts).
// It asks for them with READS in its connect or accept. A relay from before them sends none: then all goes out at once.
//   - A mark is sent straight back, before anything that waits: it says what has come here, not what has been done with it.
//   - "read" says how much of what this end sent has been read, and how much more may be on the way. What's past that
//     waits here, piece by piece and in order: a message can be larger than all that may be on the way. How much may be
//     can become less at any moment, also less than is on the way already: then nothing goes until enough of it is read.
// No Node or Bun module: a page takes this file as it is.

/** What an end's connect or accept has in it, to take part. */
export const READS = { reads: 1 } as const;
/** A reader that is this far behind (four of the channel's largest messages) is given up. */
export const HELD_MAX = 64 << 20;
/** A pipe that is closed waits this long, from the last word that more was read, for what still waits here to go: as long as
 *  a relay keeps a pipe on which nothing passes. On a very slow line such words are a minute apart, and whether a reader has
 *  stopped is the relay's to say: it closes the pipe then. This is for a line that is gone without a word. */
export const QUIET_MS = 10 * 60_000;

export function paced(send: (m: Uint8Array | string) => void, tooMuch: () => void, heldMax = HELD_MAX) {
  // (max 0: not told yet, or never. `sent` counts from the pipe's opening, as the relay's count does)
  let sent = 0, read = 0, max = 0, held: Uint8Array[] = [], at = 0, waits = 0, over = false;
  let last: (() => void) | null = null, timer: ReturnType<typeof setTimeout> | undefined, ms = 0;
  const go = () => {
    while (at < held.length && (!max || sent - read < max)) {
      const b = held[at++];
      waits -= b.length; sent += b.length;
      send(b);
    }
    if (at === held.length) { held = []; at = 0; }
    else if (at > 256) { held = held.slice(at); at = 0; }
    if (last && !waits) end();
  };
  const stop = () => { over = true; held = []; at = 0; waits = 0; last = null; clearTimeout(timer); };
  const end = () => { const f = last; stop(); f?.(); };
  // (a host that is ending doesn't stay for it)
  const wait = () => { clearTimeout(timer); timer = setTimeout(end, ms); (timer as { unref?(): void }).unref?.(); };
  return {
    /** One of the channel's messages: now, or when there's room for it. */
    send(b: Uint8Array) {
      if (over) return;
      held.push(b); waits += b.length;
      go();
      if (waits > heldMax) { stop(); tooMuch(); }
    },
    /** A text frame: whether it was the relay's. ("on": it says that the other end has read more) */
    heard(t: string): boolean | "on" {
      let m: { t?: unknown; n?: unknown; max?: unknown } | null = null;
      if (t.length < 300) try { m = JSON.parse(t); } catch {}
      if (m?.t === "mark") { send(t); return true; }
      const n = m?.n, w = m?.max;
      if (m?.t !== "read" || !Number.isSafeInteger(n) || !Number.isSafeInteger(w) || (n as number) < read || (n as number) > sent || (w as number) < 1) return false;
      const on = (n as number) > read;
      read = n as number; max = w as number;
      if (on && last) wait();
      go();
      return on ? "on" : true;
    },
    /** bytes that wait here */
    get waits() { return waits; },
    /** Nothing more is taken, and once all that waits here has gone, `then`: at once if nothing does, or when the other end
     *  has read nothing for `quiet`. (A socket's own close sends what the socket holds, and knows nothing of what is here.) */
    finish(then: () => void, quiet = QUIET_MS) {
      if (last) return; // (closing already)
      if (over || !waits) { stop(); then(); return; }
      over = true; last = then; ms = quiet;
      wait();
    },
    /** Nothing more goes, and what waits here is dropped: the pipe is closed, or whoever it's to is given up. */
    stop,
  };
}
