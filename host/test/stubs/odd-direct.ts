// (tests) In the place of the process that holds a host's direct connections (host/src/link/direct-run.ts): it answers no
// offer, and says what that one never would: argv[2] picks what.
import { writeSync } from "node:fs";
import { frame, Frames, KIND } from "../../src/link/direct-pipe.ts";
const good = { ufrag: "abcd", pwd: "x".repeat(24), fingerprint: Array(32).fill("AB").join(":"), candidates: [] };
const say = (b: Uint8Array) => { for (let i = 0; i < b.length; ) try { i += writeSync(1, b, i); } catch (e) { if ((e as { code?: string }).code !== "EAGAIN") process.exit(0); } };
const what: Record<string, (n: number) => void> = {
  null: () => say(new Uint8Array(9)),
  text: () => say(new TextEncoder().encode("x is not a frame\n")),
  kind: (n) => say(frame(7, n)),
  offer: (n) => say(frame(KIND.offer, n, "{}")),
  bytes: (n) => say(frame(KIND.data, n, new Uint8Array(65_536))),
  huge: (n) => { const f = frame(KIND.data, n, new Uint8Array(1 << 20)); new DataView(f.buffer).setUint32(0, 0xffffffff, true); say(f); for (;;) say(new Uint8Array(1 << 20)); },
  long: (n) => say(frame(KIND.text, n, "x".repeat(101))),
  more: (n) => say(frame(KIND.ended, n, "x")),
  side: (n) => say(frame(KIND.answer, n, JSON.stringify({ ...good, ufrag: "abcd\r\na=ice-lite" }))),
  noside: (n) => say(frame(KIND.answer, n, "not JSON")),
  // (each of them well formed, and nobody's)
  flood: () => { for (;;) say(frame(KIND.data, 999, new Uint8Array(100))); },
  // (answered, and then again and again)
  answers: (n) => { for (;;) say(frame(KIND.answer, n, JSON.stringify(good))); },
  // (odd ones, many: said once)
  many: () => { for (let i = 0; i < 1000; i++) say(new Uint8Array(9)); },
};
const frames = new Frames([KIND.offer, KIND.close, KIND.data], (f) => { if (f.kind === KIND.offer) what[process.argv[2]](f.n); });
process.stdin.on("data", (b) => frames.take(b));
process.stdin.on("end", () => process.exit(0));
