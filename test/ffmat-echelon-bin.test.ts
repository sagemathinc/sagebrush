import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { binCall, binCallPieces, binPiecesTest, engineInfo, retireTest } from "../src/runtime/engine";
import { SLOW } from "./slow-tests";

// GF(p) echelon on the binary route (nmod_echelon over SBW1) in pyjs: the cases of test/ffmat_echelon_bin.py (shared with CPython,
// engine/py/test_ech_bin.py), in a 1 GiB heap so that the cases' operands
// are admitted by the figure in force.
const CLI = join(__dirname, "..", "src", "cli.js");
const CASES = join(__dirname, "..", "..", "test", "ffmat_echelon_bin.py");
const HEAP = ["--max-old-space-size=1024", "--expose-gc"];
// (the memory case builds 2^16- and 1.2 * 2^20-entry operands over a 63-bit
// prime: CI's long tier only, with the slow tests and the JSON route's own
// memory cases, test/ffmat-echelon-admission.test.ts; SAGEBRUSH_FULL=1
// runs it anywhere)
const FULL = SLOW || process.env.SAGEBRUSH_FULL === "1";

function run(c: string, timeout = 900000) {
  return spawnSync(process.execPath, [...HEAP, CLI, "--sage", CASES, c], { encoding: "utf8", timeout, maxBuffer: 1 << 24 });
}

function identityRankRequest(n: number, p: bigint) {
  const name = new TextEncoder().encode("nmod_echelon");
  const u641 = (w: bigint[]) => {
    const b = new Uint8Array(12 + 8 * w.length);
    const v = new DataView(b.buffer);
    b.set(new TextEncoder().encode("U641"));
    v.setBigUint64(4, BigInt(w.length), true);
    w.forEach((x, i) => v.setBigUint64(12 + 8 * i, x, true));
    return b;
  };
  const mat = new Uint8Array(24 + 8 * n * n);
  const m = new DataView(mat.buffer);
  mat.set(new TextEncoder().encode("MAT1"));
  m.setUint32(4, n, true);
  m.setUint32(8, n, true);
  mat.set(new TextEncoder().encode("U641"), 12);
  m.setBigUint64(16, BigInt(n * n), true);
  for (let i = 0; i < n; i++) m.setBigUint64(24 + 8 * i * (n + 1), 1n, true);
  const args = [u641([p]), mat, u641([0n])];
  const len = 4 + 4 + name.length + 4 + args.reduce((n, a) => n + 4 + a.length, 0);
  const req = new Uint8Array(len);
  const dv = new DataView(req.buffer);
  req.set(new TextEncoder().encode("SBW1"));
  dv.setUint32(4, name.length, true);
  req.set(name, 8);
  let at = 8 + name.length;
  dv.setUint32(at, args.length, true);
  at += 4;
  for (const a of args) {
    dv.setUint32(at, a.length, true);
    req.set(a, at + 4);
    at += 4 + a.length;
  }
  return req;
}

// (an engine build without the binary echelon answers its frame with an
// unknown-op error record)
function binaryEchelon(): boolean {
  const r = binCall(identityRankRequest(1, 7n));
  return r !== null && new TextDecoder().decode(r.subarray(4, 6)) === "ok";
}

test("binary echelon in wasm: rank 1100x1100 copies the pieces straight into wasm memory", (t) => {
  if (engineInfo().backend !== "wasm") return t.skip("the native addon takes a gathered request");
  if (!binaryEchelon()) return t.skip("this engine build predates the binary nmod_echelon");
  const memory = retireTest.live()!.memory;
  const req = identityRankRequest(1100, 9223372036854775783n);
  assert.equal(req.length, 9_680_100);
  const pieces: Uint8Array[] = [];
  const piece = 1 << 16; // _ech_pack's word runs
  for (let i = 0; i < req.length; i += piece) pieces.push(req.slice(i, i + piece));
  const sources = new Set(pieces.map((p) => p.buffer));

  // Count the destinations of writes from the pieces, even when a warm
  // allocator can supply a whole extra frame without raising VmHWM.
  function copies(call: () => Uint8Array[] | null) {
    const set = Uint8Array.prototype.set;
    let host = 0, wasm = 0;
    let result: Uint8Array[] | null;
    Uint8Array.prototype.set = function (this: Uint8Array, a, offset) {
      if (a instanceof Uint8Array && sources.has(a.buffer)) {
        if (this.buffer === memory.buffer) wasm += a.length;
        else host += a.length;
      }
      set.call(this, a, offset);
    };
    try {
      result = call();
    } finally {
      Uint8Array.prototype.set = set;
    }
    assert.ok(result);
    const reply = Buffer.concat(result);
    assert.equal(reply.toString("ascii", 0, 6), "SBW1ok");
    // Sage 10.10: identity_matrix(GF(9223372036854775783), 1100).rank()
    assert.equal(reply.readBigUInt64LE(18), 1100n); // first U641's pivot count
    return { host, wasm };
  }
  // The gather-and-split mutant uses the same wasm call after staging.
  assert.deepEqual(copies(() => binPiecesTest.runVia((r) => binCall(r)!, pieces)), { host: req.length, wasm: 0 });
  assert.deepEqual(copies(() => binCallPieces(pieces)), { host: 0, wasm: req.length });
});

for (const [c, full] of [
  ["lazy", false], ["route", false], ["correct", false], ["json", false], ["probe", false], ["preflight", false],
  ["frame", false], ["outcomes", false], ["kernel", false], ["types", false], ["kernelmem", false], ["mem", true], ["cops", true],
] as const) {
  test(`GF(p) echelon, the binary route in pyjs: ${c}`, (t) => {
    if (!binaryEchelon()) return t.skip("this engine build predates the binary nmod_echelon");
    if (full && !FULL) return t.skip("the full tier's (SAGEBRUSH_FULL=1)");
    const r = run(c);
    assert.ifError(r.error);
    assert.equal(r.status, 0, (r.stdout + r.stderr).slice(-2000));
    assert.match(r.stdout, new RegExp(`^ok ${c} `, "m"));
    if (c === "mem" || c === "cops") console.log(r.stdout.trim());
  });
}

// (in a worker of this process, as test/ffmat-echelon-admission.test.ts: the
// test sets the interrupt word's Ctrl-C bit itself, once the request is
// built)
test("Ctrl-C during a binary elimination at 2048 x 2048 raises KeyboardInterrupt, not a fallback", async (t) => {
  if (!binaryEchelon()) return t.skip("this engine build predates the binary nmod_echelon");
  const dir = mkdtempSync(join(tmpdir(), "ffmat-bin-intr-"));
  const w = new Worker(
    `
    const { parentPort, workerData } = require("node:worker_threads");
    const fs = require("node:fs");
    const c = require(workerData.dist + "/src/compile.js");
    Promise.resolve(c.initParser && c.initParser()).then(() => {
      c.R.importModule("sys").path.push(c.libDir());
      parentPort.postMessage({ intr: c.R.INTR.buffer });
      try {
        c.execModule("import sys\\nsys.argv = " + JSON.stringify([workerData.cases, "interrupt", workerData.dir]), "<argv>", "__main__");
        c.execModule(fs.readFileSync(workerData.cases, "utf8"), workerData.cases, "__main__");
        parentPort.postMessage({ done: "ok" });
      } catch (e) {
        parentPort.postMessage({ done: c.R.formatException(e).trim().split("\\n").pop() });
      }
    });
    `,
    { eval: true, workerData: { dist: join(__dirname, ".."), cases: CASES, dir } },
  );
  const r: any = await new Promise((resolve, reject) => {
    let intr: Int32Array | null = null;
    const timer = setTimeout(() => (w.terminate(), resolve({ done: "timed out" })), 900000);
    const poll = setInterval(() => {
      if (intr && existsSync(join(dir, "ready"))) {
        clearInterval(poll);
        setTimeout(() => Atomics.or(intr!, 0, 1), 300);
      }
    }, 20);
    w.on("message", (m) => {
      if (m.intr) intr = new Int32Array(m.intr);
      if (m.done) (clearTimeout(timer), clearInterval(poll), w.terminate(), resolve(m));
    });
    w.on("error", (e) => (clearTimeout(timer), clearInterval(poll), reject(e)));
  });
  assert.equal(r.done, "ok", JSON.stringify(r));
  assert.equal(readFileSync(join(dir, "result"), "utf8"), "interrupted [(2048, 2048, True)]");
});
