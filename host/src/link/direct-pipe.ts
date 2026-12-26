// What a host and the process that holds its direct connections (direct-run.ts) say to each other, over that process's
// standard input and output: frames with their length first, so that nothing longer than its kind may be is ever read, let
// alone held or decoded, whoever wrote it. (Bun's own channel between processes takes a message of any size.)
//   a frame: how many bytes follow (4 bytes, little-endian), its kind (1), the connection's number (4), then its body
import { MAX_MESSAGE } from "./direct-offer.ts";

export const KIND = { offer: 1, close: 2, data: 3, answer: 4, ended: 5, text: 6 } as const;
/** The largest body of each kind: one of the channel's messages, a side's few fields, a word. */
const BODY_MAX: Record<number, number> = { [KIND.offer]: 16_384, [KIND.close]: 1024, [KIND.data]: MAX_MESSAGE, [KIND.answer]: 16_384, [KIND.ended]: 0, [KIND.text]: 100 };
const HEAD = 9;
export type Frame = { kind: number; n: number; body: Uint8Array };

export function frame(kind: number, n: number, body: Uint8Array | string = ""): Uint8Array {
  const b = typeof body === "string" ? new TextEncoder().encode(body) : body, out = new Uint8Array(HEAD + b.length), v = new DataView(out.buffer);
  v.setUint32(0, 5 + b.length, true); v.setUint8(4, kind); v.setUint32(5, n, true);
  out.set(b, HEAD);
  return out;
}

/** Frames out of what comes in, in whatever pieces: `take` gives each to `on`, and throws at the first that isn't one, as
 *  soon as its head is there. It holds one body at most. */
export class Frames {
  private head = new Uint8Array(HEAD); private at = 0;
  private body: Uint8Array | null = null; private got = 0;
  constructor(private kinds: readonly number[], private on: (f: Frame) => void) {}
  take(b: Uint8Array) {
    for (let i = 0; i < b.length || (this.body && this.got === this.body.length); ) {
      if (!this.body) {
        const k = Math.min(HEAD - this.at, b.length - i);
        this.head.set(b.subarray(i, i + k), this.at); this.at += k; i += k;
        if (this.at < HEAD) return;
        const v = new DataView(this.head.buffer), size = v.getUint32(0, true) - 5, kind = v.getUint8(4);
        if (!this.kinds.includes(kind) || size < 0 || size > BODY_MAX[kind]) throw new Error("not a frame");
        this.body = new Uint8Array(size); this.got = 0;
      }
      const k = Math.min(this.body.length - this.got, b.length - i);
      this.body.set(b.subarray(i, i + k), this.got); this.got += k; i += k;
      if (this.got < this.body.length) return;
      const v = new DataView(this.head.buffer), f = { kind: v.getUint8(4), n: v.getUint32(5, true), body: this.body };
      this.body = null; this.at = 0;
      this.on(f);
    }
  }
}

type Sink = { write(b: Uint8Array): unknown; flush(): unknown };
/** The way out: written at once, `waiting` the bytes that the other side hasn't taken yet. */
export class Out {
  waiting = 0;
  private busy = false;
  constructor(private sink: Sink) {}
  say(b: Uint8Array) {
    this.waiting += b.length;
    try { quiet(this.sink.write(b)); this.pump(); } catch { /* (it's gone: that's noticed elsewhere) */ }
  }
  private pump() {
    if (this.busy) return;
    const n = this.waiting, r = this.sink.flush() as Promise<unknown> | undefined;
    if (typeof r?.then !== "function") { this.waiting -= n; return; }
    this.busy = true;
    r.then(() => { this.busy = false; this.waiting -= n; if (this.waiting) this.pump(); }, () => {});
  }
}
const quiet = (r: unknown) => { if (typeof (r as Promise<unknown> | undefined)?.then === "function") (r as Promise<unknown>).then(() => {}, () => {}); };
