import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The committed numerics-core module's QR entry, nd_qr (engine/nd; LAPACK's dgeqrf, dorgqr and dormqr), exactly as
// shipped: its bits are the native scalar kernel family's (engine/nd/src/qr.rs QR_FNV); an Inf or NaN in A is reported
// with nothing computed, and one in C stays in its column; and every boundary refusal leaves memory untouched.
const root = join(__dirname, "..", "..");
const bytes = readFileSync(join(root, "wasm", "sagebrush-nd.wasm"));
const PAGE = 65536;
const BASE = 8 << 20, ARENA = 16 << 20;
// (engine/nd/src/qr.rs tests::QR_FNV)
const QR_FNV = 0xd726d1ea41234c33n;
const REPORT_WORDS = 3;

type Exports = { nd_qr(desc: number): number; nd_info(what: number): number };

function instance(size: number) {
  const memory = new WebAssembly.Memory({ initial: Math.ceil(size / PAGE) + 1, maximum: 65536, shared: true });
  return { memory, ex: new WebAssembly.Instance(new WebAssembly.Module(bytes), { env: { memory } }).exports as unknown as Exports };
}
const SCRATCH_LEN = instance(ARENA).ex.nd_info(0);
// (engine/nd/src/qr.rs qr_work_len: V and its transpose, T and its, the products of 96 columns, the GEMM scratch, the
// scales of A's or C's columns)
const workLen = (m: number, cols: number) => 2 * (m * 32 + 32 * 32) + 2 * 32 * 96 + SCRATCH_LEN + cols;

function seeded(count: number, s: number): Float64Array {
  const out = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    out[i] = s / 4294967296 - 0.5;
  }
  return out;
}

function layout(op: number, m: number, n: number, nc: number, slack = 0) {
  const k = Math.min(m, n), wl = workLen(m, Math.max(n, nc));
  const a = ARENA, tau = a + 8 * m * n, c = tau + 8 * k, work = c + 8 * m * nc, report = work + 8 * wl;
  const hi = report + 4 * REPORT_WORDS + slack;
  return { a, tau, c, work, report, hi, words: [a, tau, c, work, report, m, n, nc, Math.max(m, 1), Math.max(m, 1), wl, ARENA, hi, op] };
}

// one job on fresh memory: [status, A, tau, C]
function job(op: number, m: number, n: number, nc: number, A: Float64Array, C?: Float64Array, tau?: Float64Array) {
  const L = layout(op, m, n, nc), k = Math.min(m, n);
  const { memory, ex } = instance(L.hi);
  const f64 = new Float64Array(memory.buffer), u32 = new Uint32Array(memory.buffer);
  f64.set(A, L.a / 8);
  if (tau) f64.set(tau, L.tau / 8);
  if (C) f64.set(C, L.c / 8);
  u32.set(L.words, BASE / 4);
  assert.equal(ex.nd_qr(BASE), 1);
  const [status, at, len] = u32.slice(L.report / 4, L.report / 4 + REPORT_WORDS);
  assert.equal(new TextDecoder().decode(new Uint8Array(memory.buffer).slice(at, at + len)), "wasm-simd128-4x4");
  return { status, a: f64.slice(L.a / 8, L.a / 8 + m * n), tau: f64.slice(L.tau / 8, L.tau / 8 + k), c: f64.slice(L.c / 8, L.c / 8 + m * nc) };
}

test("nd_qr: the factors, tau, Q, Q'C and Q C of the seeded matrices are the native scalar family's, bit for bit", () => {
  let h = 0xcbf29ce484222325n;
  const add = (c: Float64Array) => {
    for (const x of new Uint8Array(c.buffer, c.byteOffset, c.byteLength)) h = ((h ^ BigInt(x)) * 0x100000001b3n) & 0xffffffffffffffffn;
  };
  for (const [m, n] of [[120, 120], [131, 70], [70, 131], [9, 5]]) {
    const A = seeded(m * n, 2031), C = seeded(m * 3, 2032);
    const q = job(3, m, n, Math.min(m, n), A), r = job(1, m, n, 0, A), qtc = job(5, m, n, 3, A, C);
    assert.deepEqual([q.status, r.status, qtc.status], [1, 1, 1]);
    // (every op factors A alike)
    assert.deepEqual([r.a, r.tau], [q.a, q.tau]);
    assert.deepEqual([qtc.a, qtc.tau], [q.a, q.tau]);
    const qc = job(8, m, n, 3, q.a, qtc.c, q.tau);
    for (const x of [q.a, q.tau, q.c, qtc.c, qc.c]) add(x);
  }
  assert.equal(h, QR_FNV, `the bits: 0x${h.toString(16)}`);
});

test("nd_qr: an Inf or NaN in A is reported (status 3) with nothing computed; one in C stays in its own column", () => {
  const [m, n] = [9, 5], A = seeded(m * n, 1), C = seeded(m * 2, 2);
  for (const bad of [NaN, Infinity, -Infinity]) {
    const A1 = A.slice(), C1 = C.slice();
    A1[17] = C1[11] = bad;
    for (const r of [job(1, m, n, 0, A1), job(3, m, n, n, A1), job(5, m, n, 2, A1, C)]) assert.deepEqual([r.status, r.a], [3, A1]);
    // (C1[11] is in its column 1: the factors and column 0 are those of the finite C)
    const q = job(5, m, n, 2, A, C), q1 = job(5, m, n, 2, A, C1);
    const b = job(8, m, n, 2, q.a, C, q.tau), b1 = job(8, m, n, 2, q.a, C1, q.tau);
    for (const [r, r1] of [[q, q1], [b, b1]]) {
      assert.deepEqual([r1.status, r1.a, r1.tau, r1.c.slice(0, m)], [1, r.a, r.tau, r.c.slice(0, m)]);
      assert.ok(r1.c.slice(m).some((x) => !Number.isFinite(x)));
    }
  }
});

test("nd_qr refuses every bad layout before writing anything (engine/nd/src/boundary.rs qr_layouts has each rule)", () => {
  const [m, n, nc] = [10, 6, 8];
  const L = layout(3, m, n, nc, 4096);
  const { memory, ex } = instance(L.hi);
  const u32 = new Uint32Array(memory.buffer);
  new Float64Array(memory.buffer).set(seeded(m * n, 7), L.a / 8);
  const before = new Uint8Array(memory.buffer).slice(ARENA, L.hi);
  const cases: [string, number, number][] = [
    ["A misaligned", 0, L.a + 4], ["tau misaligned", 1, L.tau + 4], ["C misaligned", 2, L.c + 4], ["work misaligned", 3, L.work + 4],
    ["report misaligned", 4, L.report + 2], ["A at 0", 0, 0], ["lda < m", 8, m - 1], ["ldc < m", 9, m - 1], ["work one short", 10, workLen(m, nc) - 1],
    ["m overflowing", 5, 0xffffffff], ["n overflowing", 6, 0xffffffff], ["Q narrower than the reflectors", 7, n - 1], ["Q wider than tall", 7, m + 1],
    ["an unknown op", 13, 2], ["a C with op 1", 13, 1], ["report past the arena", 12, L.report + 8], ["A before the arena", 11, L.a + 8],
  ];
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) if (i !== j) cases.push([`region ${i} on region ${j}`, i, L.words[j]]);
  for (const [name, i, v] of cases) {
    u32.set(L.words, BASE / 4);
    u32[BASE / 4 + i] = v;
    assert.equal(ex.nd_qr(BASE), 0, `${name}: not refused`);
    assert.deepEqual(new Uint8Array(memory.buffer).slice(ARENA, L.hi), before, `${name}: memory written`);
  }
  // (Q wider than A is tall, with room for it: refused for that alone; the same regions pass for Q'C)
  const W = layout(3, m, n, m + 1);
  assert.ok(W.hi <= memory.buffer.byteLength);
  const all = new Uint8Array(memory.buffer).slice(ARENA, W.hi);
  u32.set(W.words, BASE / 4);
  assert.equal(ex.nd_qr(BASE), 0, "Q of m + 1 columns");
  assert.deepEqual(new Uint8Array(memory.buffer).slice(ARENA, W.hi), all, "Q of m + 1 columns: memory written");
  assert.equal(job(5, m, n, m + 1, seeded(m * n, 7), seeded(m * (m + 1), 8)).status, 1);
  u32.set(L.words, BASE / 4);
  for (const desc of [0, BASE + 2, memory.buffer.byteLength - 16]) assert.equal(ex.nd_qr(desc), 0, `the descriptor at ${desc}`);
  assert.equal(ex.nd_qr(BASE), 1, "the control");
});
