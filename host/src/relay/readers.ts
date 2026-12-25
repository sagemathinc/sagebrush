// Who reads what a relay sends, and who stopped: for a relay whose sockets say how many bytes still wait to be sent
// (the self-hosted relay, relay.ts, and the portable server's; a Cloudflare Worker's sockets don't say).
// A slow reader isn't one that stopped: a host sends a message of up to 16 MiB (link/channel.mjs) in one go, and a
// line slower than the host's leaves most of it waiting here. So a reader is given up only when
//   - more than stalledBytes wait for it, and it took nothing for stalledMs; or
//   - more than bufferedBytes wait for it, more than one such message.
// (stalledMs is long since what waits here moves only when the system's own send buffer, of some megabytes, has room
// again: on a very slow line that's many seconds apart, though the reader reads all the time. One far below 200 kbit/s
// can still look stopped for all of stalledMs, and is given up.)
// (What waits for all the pipes of one host together is limited by the relays themselves: bufferedBytesPerId.)
import type { DEFAULTS } from "../defaults.ts";

type Limits = { [K in "stalledBytes" | "stalledMs" | "bufferedBytes"]: (typeof DEFAULTS.relay)[K] | number };

export class Readers<S extends object> {
  private of = new WeakMap<S, { sent: number; took: number; at: number; over: boolean }>();
  /** `limits`: those in force; `waits`: the bytes that wait to be sent to a socket */
  constructor(private limits: () => Limits, private waits: (s: S) => number) {}

  /** After `n` bytes were sent to `s`: whether too much waits for it now. */
  sent(s: S, n: number, now = Date.now()): boolean {
    const r = this.of.get(s) ?? { sent: 0, took: 0, at: now, over: false };
    r.sent += n;
    this.of.set(s, r);
    this.due(s, now);
    return this.waits(s) > this.limits().bufferedBytes;
  }

  /** When `s` is given up if it takes nothing until then; null: not enough waits for it. It took something when what was
   *  sent less what waits has grown: what waits alone can grow though it reads. Its time starts when more than
   *  stalledBytes wait: it may leave less for as long as it likes. */
  due(s: S, now = Date.now()): number | null {
    const r = this.of.get(s), w = this.waits(s);
    if (!r) return null;
    const L = this.limits(), took = r.sent - w, over = w > L.stalledBytes;
    if (!over || !r.over || took > r.took) { r.took = took; r.at = now; }
    r.over = over;
    return over ? r.at + L.stalledMs : null;
  }
}
