import test from "node:test";
import assert from "node:assert/strict";
import { binPiecesTest, BinRequestRefused, BIN_FRAME_CAP, BIN_MAX_PIECES } from "../src/runtime/engine";
import { INTR, INTR_CTRL_C, consumeCtrlC } from "../src/runtime/interrupt";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// pyjs's binary call in pieces (src/runtime/engine.ts binCallPieces) at the
// frame cap, on a fake engine (its memory, alloc, free, call and reply
// length): a pending Ctrl-C stops the request's copy into the engine after
// one run of 1 MiB, and the reply's copy out after one, the request's
// buffer freed and the next call working; each copy's single-run version
// (the omission mutant: no check until the whole buffer is copied) copies
// all of it; and a request past the frame cap, or in too many pieces, is
// refused before anything is allocated.

const MIB = 1 << 20;
const RUN = binPiecesTest.BIN_CHUNK;

/** A fake engine of `bytes` of memory: the request at 0, the reply (of
 *  replyLen bytes) at `replyAt`; `onCall` runs inside its call. */
function fake(bytes: number, replyAt = 0, replyLen = 16, onCall: () => void = () => {}) {
  const memory = new WebAssembly.Memory({ initial: Math.ceil(bytes / 65536) });
  const f = {
    memory,
    allocs: 0,
    frees: 0,
    calls: 0,
    sb_alloc(_len: number) {
      f.allocs++;
      return 0;
    },
    sb_free(_p: number, _len: number) {
      f.frees++;
    },
    sb_bin_call(_p: number, _len: number) {
      f.calls++;
      onCall();
      return replyAt;
    },
    sb_reply_len() {
      return replyLen;
    },
  };
  return f;
}

/** The bytes written into, and copied out of, a fake engine's memory during f. */
function copied(mem: WebAssembly.Memory, f: () => void): { into: number; out: number; error: any } {
  const set = Uint8Array.prototype.set, slice = Uint8Array.prototype.slice;
  let into = 0, out = 0, error: any = null;
  Uint8Array.prototype.set = function (this: Uint8Array, a: any, off?: number) {
    if (this.buffer === mem.buffer) into += a.length;
    return set.call(this, a, off);
  };
  Uint8Array.prototype.slice = function (this: Uint8Array, s?: number, e?: number) {
    const r = slice.call(this, s, e);
    if (this.buffer === mem.buffer) out += r.length;
    return r;
  } as any;
  try {
    f();
  } catch (err) {
    error = err;
  } finally {
    Uint8Array.prototype.set = set;
    Uint8Array.prototype.slice = slice;
    consumeCtrlC();
  }
  return { into, out, error };
}

const ctrlC = () => Atomics.or(INTR, 0, INTR_CTRL_C);

test("pyjs pieces call: Ctrl-C stops the request's copy in after one run, at the frame cap", () => {
  const e = fake(BIN_FRAME_CAP + 65536, BIN_FRAME_CAP);
  const one = new Uint8Array(MIB);
  const pieces = Array(BIN_FRAME_CAP / MIB).fill(one); // (exactly the cap, one array repeated)
  ctrlC();
  const r = copied(e.memory, () => binPiecesTest.run(e, pieces));
  assert.match(String(r.error?.message), /interrupted while copying the request/);
  assert.equal(r.into, RUN, "one run copied in");
  assert.deepEqual([e.allocs, e.frees, e.calls], [1, 1, 0], "the request's buffer freed, the engine not called");
  // the omission mutant: one run of the whole buffer copies all of it first
  ctrlC();
  const m = copied(e.memory, () => binPiecesTest.run(e, pieces, BIN_FRAME_CAP));
  assert.match(String(m.error?.message), /interrupted while copying the request/);
  assert.equal(m.into, BIN_FRAME_CAP, "the single-run copy sees the Ctrl-C only after the whole frame");
  // and the next call works
  const ok = copied(e.memory, () => binPiecesTest.run(e, [new Uint8Array(32)]));
  assert.equal(ok.error, null);
  assert.equal(e.calls, 1);
});

test("pyjs pieces call: Ctrl-C stops the reply's copy out after one run, at the frame cap", () => {
  const e = fake(BIN_FRAME_CAP + 65536, 65536, BIN_FRAME_CAP, ctrlC);
  const r = copied(e.memory, () => binPiecesTest.run(e, [new Uint8Array(64)]));
  assert.match(String(r.error?.message), /interrupted while copying the reply/);
  assert.equal(r.out, RUN, "one run copied out");
  assert.deepEqual([e.allocs, e.frees, e.calls], [1, 1, 1], "the request's buffer freed before the reply");
  // the omission mutant
  const m = copied(e.memory, () => binPiecesTest.run(e, [new Uint8Array(64)], BIN_FRAME_CAP));
  assert.match(String(m.error?.message), /interrupted while copying the reply/);
  assert.equal(m.out, BIN_FRAME_CAP, "the single-run copy sees the Ctrl-C only after the whole reply");
  // and the next call works (a short reply, no Ctrl-C)
  const f = fake(1 << 20, 4096, 100);
  const ok = copied(f.memory, () => binPiecesTest.run(f, [new Uint8Array(64)]));
  assert.equal(ok.error, null);
  assert.equal(ok.out, 100);
});

test("pyjs pieces call: past the frame cap or in too many pieces, refused before any allocation", () => {
  const e = fake(65536);
  const one = new Uint8Array(MIB);
  const pages = e.memory.buffer.byteLength;
  for (const pieces of [
    Array(BIN_FRAME_CAP / MIB + 1).fill(one), // (257 references to the same 1 MiB)
    [...Array(BIN_FRAME_CAP / MIB).fill(one), new Uint8Array(1)], // (the cap + 1)
    Array(BIN_MAX_PIECES + 1).fill(new Uint8Array(0)),
  ]) {
    const r = copied(e.memory, () => binPiecesTest.run(e, pieces));
    assert.ok(r.error instanceof BinRequestRefused, String(r.error));
    assert.deepEqual([e.allocs, e.calls, r.into], [0, 0, 0], "nothing allocated, copied or called");
  }
  assert.equal(e.memory.buffer.byteLength, pages);
});

test("pyjs pieces call: the builtin's list admitted before a view of any piece is made", () => {
  // (the builtin's piece: a size, and a view made only by viewOf)
  type Piece = { n: number };
  let looked = 0, views = 0;
  const sizeOf = (x: Piece) => x.n;
  const viewOf = (x: Piece) => (views++, new Uint8Array(x.n));
  // too many pieces: refused on the count alone, no piece looked at
  const many = new Proxy(Array(BIN_MAX_PIECES + 1).fill({ n: 0 }), {
    get(t, k, r) {
      if (typeof k === "string" && /^\d+$/.test(k)) looked++;
      return Reflect.get(t, k, r);
    },
  });
  assert.throws(() => binPiecesTest.views(many, sizeOf, viewOf), BinRequestRefused);
  assert.deepEqual([looked, views], [0, 0], "no piece looked at, no view made");
  // one piece's size repeated past the cap (no real frame): refused, no view
  const big = { n: MIB };
  for (const pieces of [Array(BIN_FRAME_CAP / MIB + 1).fill(big), [...Array(BIN_FRAME_CAP / MIB).fill(big), { n: 1 }]]) {
    assert.throws(() => binPiecesTest.views(pieces, sizeOf, viewOf), BinRequestRefused);
    assert.equal(views, 0, "no view made");
  }
  // a piece of the wrong kind: its error, before any view
  const wrong = (x: Piece) => {
    if (x.n < 0) throw new TypeError("not bytes");
    return x.n;
  };
  assert.throws(() => binPiecesTest.views([{ n: 1 }, { n: -1 }], wrong, viewOf), TypeError);
  assert.equal(views, 0);
  // the most pieces, and exactly the cap, admitted: a view each
  assert.equal(binPiecesTest.views(Array(BIN_MAX_PIECES).fill({ n: 0 }), sizeOf, viewOf).length, BIN_MAX_PIECES);
  views = 0;
  const cap = [{ n: BIN_FRAME_CAP - 1 }, { n: 1 }];
  const sized = (x: Piece) => x.n;
  assert.equal(binPiecesTest.views(cap, sized, (x) => (views++, new Uint8Array(0))).length, 2);
  assert.equal(views, 2);
});

// The native path (binCallPiecesVia: the addon's one binCall with the whole request and the whole reply): the
// pieces arrive as one request in order, the reply comes back in runs of at most one chunk, and a pending Ctrl-C
// stops the gathering after one run (nothing called) and the splitting after one piece.
test("pyjs pieces call, native: the request gathered whole and the reply split in runs, nothing of wasm", () => {
  const seen: Uint8Array[] = [];
  const reply = Uint8Array.from({ length: 2 * RUN + 3 }, (_, i) => i & 0xff);
  const pieces = [Uint8Array.of(1, 2), new Uint8Array(0), Uint8Array.of(3), new Uint8Array(RUN + 1).fill(9)];
  const out = binPiecesTest.runVia((req) => (seen.push(req.slice()), reply), pieces);
  assert.equal(seen.length, 1, "one call");
  assert.deepEqual([...seen[0].subarray(0, 3)], [1, 2, 3]);
  assert.equal(seen[0].length, RUN + 4);
  assert.deepEqual(out.map((p) => p.length), [RUN, RUN, 3]);
  assert.deepEqual(Buffer.concat(out), Buffer.from(reply));
  // (the pieces are views of the call's fresh reply, never copies: no second copy of a frame-sized reply)
  for (const p of out) assert.equal(p.buffer, reply.buffer);
  // an empty reply: no piece
  assert.deepEqual(binPiecesTest.runVia(() => new Uint8Array(0), [Uint8Array.of(1)]), []);
});

test("pyjs pieces call, native: Ctrl-C stops the gathering after one run (no call) and the splitting after one piece", () => {
  try {
    let calls = 0;
    ctrlC();
    assert.throws(() => binPiecesTest.runVia(() => (calls++, new Uint8Array(0)), [new Uint8Array(4 * RUN)]), /copying the request/);
    assert.equal(calls, 0, "nothing called");
    consumeCtrlC();
    assert.throws(
      () =>
        binPiecesTest.runVia(() => {
          ctrlC();
          return new Uint8Array(4 * RUN);
        }, [Uint8Array.of(1)]),
      /copying the reply/,
    );
  } finally {
    consumeCtrlC();
  }
  // the next call works
  assert.deepEqual(binPiecesTest.runVia(() => Uint8Array.of(7), [Uint8Array.of(1)]).map((p) => [...p]), [[7]]);
});

// The native path's staged request (SEC on #2312): the gathered copy is reserved before it is made, so a request
// built from many references to one small piece is refused before anything is allocated or called; at the
// allowance it runs; the reservation is released after the call, and after a call that throws.
test("pyjs pieces call, native: the gathered request is reserved first; refused before any call, at the allowance it runs", () => {
  const small = new Uint8Array(1024).fill(7);
  const pieces = Array(256).fill(small); // 256 KiB gathered from one 1 KiB piece
  const total = 256 * 1024;
  const log: string[] = [];
  const reserveUpTo = (allowance: number) => (bytes: number) => {
    log.push(`reserve ${bytes}`);
    if (bytes > allowance) throw new Error(`refused ${bytes} > ${allowance}`);
    return () => log.push("release");
  };
  let calls = 0;
  const call = (req: Uint8Array) => (calls++, log.push(`call ${req.length}`), Uint8Array.of(1, 2, 3));
  // one byte below the need: refused, nothing called, nothing to release
  assert.throws(() => binPiecesTest.runVia(call, pieces, RUN, reserveUpTo(total - 1)), /refused 262144 > 262143/);
  assert.deepEqual(log, [`reserve ${total}`]);
  assert.equal(calls, 0);
  // at the allowance: reserved, called with the whole request, released after
  log.length = 0;
  const out = binPiecesTest.runVia(call, pieces, RUN, reserveUpTo(total));
  assert.deepEqual(log, [`reserve ${total}`, `call ${total}`, "release"]);
  assert.deepEqual(out.map((p) => [...p]), [[1, 2, 3]]);
  // a call that throws: released all the same
  log.length = 0;
  assert.throws(() => binPiecesTest.runVia(() => { throw new Error("engine"); }, pieces, RUN, reserveUpTo(total)), /engine/);
  assert.deepEqual(log, [`reserve ${total}`, "release"]);
});

// The same at the Python boundary, through the CLI with a host-given native engine (a fake addon whose reserve
// refuses, or is interrupted as when the ledger's total refresh takes a Ctrl-C): a refusal is the memory guards'
// SagebrushMemoryError with the ledger formatter's figures (the room left after what is held, not the allowance),
// and an interrupted reservation is KeyboardInterrupt; neither calls the engine.
test("pyjs pieces call, native: a staging refusal is SagebrushMemoryError and an interrupted reservation KeyboardInterrupt", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-staging-"));
  const preload = join(dir, "host.cjs");
  writeFileSync(
    preload,
    `const mode = process.env.SB_FAKE_RESERVE;
let calls = 0;
const addon = {
  init() {}, setRun() {}, setMemoryShare() {}, setInstanceTotal() {}, setRetiredBytes() {}, release() { return true; },
  reserve(what, bytes) {
    if (mode === "interrupted") throw new Error("interrupted: the computation was interrupted");
    return JSON.stringify({ memory: { what, row: "shared", need: bytes, allowance: 1000000, live: 150000, outstanding: 0, retired: 0, total: 4000000, status: "observed", joint: false } });
  },
  binCall() { calls++; process.stderr.write("binCall reached\\n"); return Buffer.from([1]); },
};
globalThis.__SAGEBRUSH_NATIVE__ = { want: "native", given: true, ok: true, addon, why: "" };
`,
  );
  const prog = join(dir, "staging.py");
  writeFileSync(
    prog,
    [
      "import _sbengine",
      "try:",
      "    _sbengine.bin([b'x' * 1024] * 256)",
      "    print('ran')",
      "except KeyboardInterrupt:",
      "    print('KeyboardInterrupt')",
      "except MemoryError as e:",
      "    print(type(e).__name__, e.need_bytes, e.limit_bytes)",
      "except Exception as e:",
      "    print('other', type(e).__name__, e)",
      "",
    ].join("\n"),
  );
  const run = (mode: string) => {
    const env: Record<string, string | undefined> = { ...process.env, SB_FAKE_RESERVE: mode, NODE_OPTIONS: `--require ${preload}` };
    for (const k of ["SAGEBRUSH_ENGINE", "SAGEBRUSH_ADDON", "SAGEBRUSH_ADDON_SHA256"]) delete env[k];
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), prog], { env, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /binCall reached/);
    return r.stdout.trim();
  };
  // (room: 8/21 of the allowance, less the 150000 held)
  assert.equal(run("refused"), `SagebrushMemoryError 262144 ${Math.floor((1000000 * 8) / 21) - 150000}`);
  assert.equal(run("interrupted"), "KeyboardInterrupt");
});
