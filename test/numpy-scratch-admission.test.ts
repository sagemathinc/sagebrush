import test from "node:test";
import assert from "node:assert/strict";

// LIMIT-PR55-3 (daybreak2): an operation's outputs and scratch are admitted
// together at its start (admitWork), before any is allocated. A spy counts
// the typed buffers the runtime allocates (each typed-array class replaced,
// in this process, before the runtime loads, by a subclass that adds up the
// bytes of each new buffer; views of an existing buffer are not counted).
// It sees typed buffers only: plain JS arrays and objects are not counted, so
// these tests show that each operation's preflight covers its typed buffers.
// For each operation: run it with the default caps and count what it
// allocates (A); then lower the cap to A - 1 and run it again: it must be
// refused, and the refused call must allocate nothing. So each operation's
// preflight is never less than what it allocates, and it runs first.
const counter = { bytes: 0 };
for (const name of ["Float64Array", "Float32Array", "Int8Array", "Int16Array", "Int32Array", "Uint8Array", "Uint16Array", "Uint32Array", "BigInt64Array", "BigUint64Array"]) {
  const Base = (globalThis as any)[name];
  const Counted = class extends Base {
    constructor(...args: any[]) {
      super(...args);
      const a = args[0];
      if (!(a instanceof ArrayBuffer) && !(typeof SharedArrayBuffer !== "undefined" && a instanceof SharedArrayBuffer)) counter.bytes += (this as any).byteLength;
    }
  };
  Object.defineProperty(Counted, "name", { value: name });
  (globalThis as any)[name] = Counted;
}

test("each widening operation is refused one byte under the typed buffers it allocates, allocating none", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const np = require("../src/runtime/numpy");
  const Obj = require("../src/runtime/object");
  const F = require("../src/runtime/format");
  const s = notebookSession(() => {}, { captureStreams: true });
  await s.ready;
  await s.handle({
    id: 1,
    code: [
      "import numpy as np, _numpy as N, _npfft as FFT, _nplinalg as L",
      "rng = np.random.default_rng(7)",
      "U8 = rng.integers(0, 256, 5000).astype(np.uint8)",
      "F2 = rng.standard_normal((60, 70))",
      "C1 = rng.standard_normal(300) + 1j * rng.standard_normal(300)",
      "A = rng.standard_normal((30, 40)); B = rng.standard_normal((40, 20))",
      "CA = A + 1j * A; CB = B - 1j * B",
      "MASK = F2 > 0",
      "I64 = np.arange(3000, dtype=np.int64)",
      "IDX = np.array([1, 3, 5, 7])",
      "X97 = (rng.standard_normal(97) + 0j); X128 = (rng.standard_normal(128) + 0j); R128 = rng.standard_normal((3, 128))",
      "OUT65 = np.zeros((3, 65), complex)",
      "C2 = rng.standard_normal((50, 40)) + 1j * rng.standard_normal((50, 40))",
      "S = rng.standard_normal((40, 40)); SPD = S @ S.T + 40 * np.eye(40); V = rng.standard_normal(40); BM = rng.standard_normal((40, 5))",
      "TALL = rng.standard_normal((90, 12)); WIDE = TALL.T.copy(); ROT = np.array([[0.0, -1.0], [1.0, 0.0]])",
      // (cholesky's engine/nd module is loaded once, at the session's first call that uses it (src/runtime/nd.ts;
      // from n = 48), as the PNG module is: that load is not the operation's work)
      "S6 = rng.standard_normal((60, 60)); L.cholesky(S6 @ S6.T + 60 * np.eye(60))",
      "SPDI = 2 * np.eye(1024, dtype=np.int64)",
      "SPDT = (2.0 * np.eye(900))[::-1, ::-1].T",
    ].join("\n"),
  });
  const main = Obj.getattr(require("../src/runtime").R.importModule("__main__"), "__dict__");
  const g = (name: string) => Obj.callObj(Obj.getattr(main, "__getitem__"), [name]);
  const call = (mod: string, fname: string, args: any[]) => Obj.callObj(Obj.getattr(g(mod), fname), args);
  const CASES: [string, () => any][] = [
    ["sort uint8", () => call("N", "sort", [g("U8")])],
    ["argsort uint8", () => call("N", "argsort", [g("U8")])],
    ["argsort rows", () => call("N", "argsort", [g("F2"), 1])],
    ["sort complex", () => call("N", "sort", [g("C1")])],
    ["sum uint8 as float64", () => call("N", "sum", [g("U8"), null, false, "float64"])],
    ["sum over axis 0", () => call("N", "sum", [g("F2"), 0])],
    ["sum complex", () => call("N", "sum", [g("C1")])],
    ["sum complex over axis 1", () => call("N", "sum", [g("C2"), 1])],
    ["matmul", () => call("N", "matmul", [g("A"), g("B")])],
    ["matmul complex", () => call("N", "matmul", [g("CA"), g("CB")])],
    ["nonzero", () => call("N", "nonzero", [g("MASK")])],
    ["fancy index", () => Obj.callObj(Obj.getattr(g("F2"), "__getitem__"), [g("IDX")])],
    ["tobytes int64", () => call("N", "_tobytes", [g("I64")])],
    ["fft rows, Bluestein (97)", () => call("FFT", "rows", [g("X97"), 1, 97, false])],
    ["fft rows (128)", () => call("FFT", "rows", [g("X128"), 1, 128, false])],
    ["rfft rows", () => call("FFT", "rfft_rows", [g("R128"), 3, 128, g("OUT65")])],
    ["det", () => call("L", "det", [g("S")])],
    ["slogdet", () => call("L", "slogdet", [g("S")])],
    ["solve vector", () => call("L", "solve", [g("S"), g("V")])],
    ["solve matrix", () => call("L", "solve", [g("S"), g("BM")])],
    ["inv", () => call("L", "inv", [g("S")])],
    ["qr", () => call("L", "qr", [g("TALL"), false])],
    ["qr complete", () => call("L", "qr", [g("TALL"), true])],
    ["cholesky", () => call("L", "cholesky", [g("SPD")])],
    // (an int64 matrix, converted, and a reversed transposed view, copied contiguous; large enough that n^2
    // dominates the module's scratch, and the int64 one larger than any before, so that engine/nd's memory grows,
    // which is counted too, below: astra ND657-ADMIT-1, at astra's n = 1024)
    ["cholesky int64", () => call("L", "cholesky", [g("SPDI")])],
    ["cholesky of a view", () => call("L", "cholesky", [g("SPDT")])],
    ["eigh", () => call("L", "eigh", [g("SPD"), false])],
    ["eig", () => call("L", "eig", [g("S"), false])],
    ["eig complex", () => call("L", "eig", [g("ROT"), false])],
    ["svd tall", () => call("L", "svd", [g("TALL"), false, true])],
    ["svd tall full", () => call("L", "svd", [g("TALL"), true, true])],
    ["svd wide full", () => call("L", "svd", [g("WIDE"), true, true])],
  ];
  const saved = { ...np.ARRAY_LIMITS };
  try {
    const nd = require("../src/runtime/nd");
    for (const [name, f] of CASES) {
      counter.bytes = 0;
      const w0 = nd.ndMemoryBytes();
      f();
      const A = counter.bytes;
      // (cholesky on engine/nd: its typed buffers and the growth of the module's memory together within what it
      // admits, 5 n^2 + scratch float64s)
      if (name.startsWith("cholesky") && nd.ndPath().path === "engine/nd") {
        const n = { cholesky: 40, "cholesky int64": 1024, "cholesky of a view": 900 }[name]!, grew = nd.ndMemoryBytes() - w0;
        assert.ok(name !== "cholesky int64" || grew > 0, `${name}: the module's memory grew`);
        assert.ok(A + grew <= 8 * (5 * n * n + nd.ndScratch()), `${name}: ${A} typed + ${grew} grown > admitted ${8 * (5 * n * n + nd.ndScratch())}`);
        // (the admitted figure exactly, the scratch included: refused one byte under it, run at it; grader N11)
        if (n >= 48) {
          const exact = 8 * (5 * n * n + nd.ndScratch());
          np.ARRAY_LIMITS.bytes = exact - 1;
          assert.throws(f, (e: any) => Obj.isinstance(e, Obj.T.MemoryError), `${name}: not refused one byte under ${exact}`);
          np.ARRAY_LIMITS.bytes = exact;
          f();
          np.ARRAY_LIMITS.bytes = saved.bytes;
        }
      }
      assert.ok(A > 0, `${name}: allocates something`);
      np.ARRAY_LIMITS.bytes = A - 1;
      counter.bytes = 0;
      let refused: any = null;
      try {
        f();
      } catch (e) {
        refused = e;
      }
      const after = counter.bytes;
      np.ARRAY_LIMITS.bytes = saved.bytes;
          assert.ok(refused !== null && Obj.isinstance(refused, Obj.T.MemoryError), `${name}: not refused one byte under its ${A} bytes`);
      assert.match(F.str(refused), /needs .* of working memory, more than Sagebrush's limit of|Unable to allocate/, name);
      assert.equal(after, 0, `${name}: the refused call allocated ${after} bytes`);
    }
  } finally {
    Object.assign(np.ARRAY_LIMITS, saved);
  }
});

// LIMIT-PR56-2 (daybreak2): the tables the FFT keeps between transforms count
// against the cap with each transform's own need. Twenty distinct Bluestein
// lengths under a 1.5 MB cap: their chirps and twiddles together (about 1.4
// MB) and a transform's need (up to about 0.6 MB) would not fit, so the
// oldest are dropped before each transform is admitted. Each transform runs,
// gives the same values as with the default cap, and leaves at most the cap
// cached.
test("the FFT's cached tables are counted in bytes and dropped to fit the cap", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const np = require("../src/runtime/numpy");
  const fft = require("../src/runtime/numpy_fft");
  const Obj = require("../src/runtime/object");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  const sizes = [1009, 1013, 1019, 1021, 1031, 1033, 1039, 1049, 1051, 1061, 1063, 1069, 1087, 1091, 1093, 1097, 1103, 1109, 1117, 1123];
  await s.handle({
    id: 1,
    code: [
      "import numpy as np, _npfft as FFT",
      "rng = np.random.default_rng(11)",
      `XS = [rng.standard_normal(n) + 1j * rng.standard_normal(n) for n in ${JSON.stringify(sizes)}]`,
      "WANT = [x.copy() for x in XS]",
      `for x, n in zip(WANT, ${JSON.stringify(sizes)}): FFT.rows(x, 1, n, False)`,
      "GOT = [x.copy() for x in XS]",
    ].join("\n"),
  });
  const main = Obj.getattr(require("../src/runtime").R.importModule("__main__"), "__dict__");
  const g = (name: string) => Obj.callObj(Obj.getattr(main, "__getitem__"), [name]);
  const rows = Obj.getattr(g("FFT"), "rows");
  const cap = 1_500_000;
  const saved = { ...np.ARRAY_LIMITS };
  let dropped = false;
  try {
    np.ARRAY_LIMITS.bytes = cap;
    let prev = fft.fftCacheBytes()[1];
    for (let i = 0; i < sizes.length; i++) {
      const x = Obj.callObj(Obj.getattr(g("GOT"), "__getitem__"), [i]);
      Obj.callObj(rows, [x, 1, sizes[i], false]);
      const [bytes, entries] = fft.fftCacheBytes();
      assert.ok(bytes <= cap, `after length ${sizes[i]}: ${bytes} bytes cached, over the cap of ${cap}`);
      if (entries <= prev) dropped = true;
      prev = entries;
    }
  } finally {
    Object.assign(np.ARRAY_LIMITS, saved);
  }
  assert.ok(dropped, "no cached table was dropped: the test did not reach the cap");
  await s.handle({ id: 2, code: "assert all((a == b).all() for a, b in zip(WANT, GOT))" });
  for (const id of [1, 2]) assert.ok(!msgs.find((m) => m.id === id && m.done)?.error, `cell ${id}: ${JSON.stringify(msgs.filter((m) => m.id === id))}`);
});

// Complex numpy.linalg (lib/numpy/linalg.py, lib/numpy/_linalg_complex.py): a
// stack's outputs and one matrix's workspace (its nested Python lists, which
// the spy can't see, included) are live at once, so the operation's first
// admission covers both. Genuinely complex inputs, a nontrivial stack for each
// function. Each figure below is that combined admission in bytes: outputs
// at their dtypes' sizes plus the per-matrix workspace of _linalg_complex.py
// (_eig_work 256 n^2, _cholesky_work 192 n^2, _qr_work, _svd_work,
// _hermitian_svd_work) or of _nplinalg's complex LU (32 (n^2 + n r)). One byte
// under it the call is refused before allocating anything; at it the call
// runs and gives what it gives under the default caps. (Admitting the outputs
// and the workspace separately, or eigvals not at all, runs one byte under.)
test("complex linalg admits a stack's outputs and one matrix's workspace together, before allocating", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const np = require("../src/runtime/numpy");
  const Obj = require("../src/runtime/object");
  const F = require("../src/runtime/format");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  await s.handle({
    id: 1,
    code: [
      "import numpy as np",
      "L = np.linalg",
      "rng = np.random.default_rng(29)",
      "def cm(*shape, dt=np.complex128):",
      "    return (rng.standard_normal(shape) + 1j * rng.standard_normal(shape)).astype(dt)",
      "def hpd(*shape, dt=np.complex128):",
      "    m = cm(*shape)",
      "    return (m @ np.conj(np.swapaxes(m, -1, -2)) + shape[-1] * np.eye(shape[-1])).astype(dt)",
      "E8 = cm(8, 8); S4 = cm(4, 6, 6, dt=np.complex64); S3 = cm(3, 6, 6)",
      "NC = cm(6, 3, 6).transpose(1, 0, 2)",
      "H3 = hpd(3, 5, 5); H3S = hpd(3, 5, 5, dt=np.complex64)",
      "T2 = cm(2, 7, 4); W2 = cm(2, 3, 5); M3 = cm(3, 5, 5); B3 = cm(3, 5, 2); V5 = cm(5)",
      "M5 = cm(5, 5); B52 = cm(5, 2, dt=np.complex64)",
      "c64 = np.complex64",
      "M20S = cm(20, 20, dt=c64); B20S = cm(20, 5, dt=c64); M5S = cm(5, 5, dt=c64); V5S = cm(5, dt=c64)",
      "M3S = cm(3, 5, 5, dt=c64); B3S = cm(3, 5, 2, dt=c64); T2S = cm(2, 7, 4, dt=c64); H3SS = hpd(3, 5, 5, dt=c64)",
      "L.solve(M5, V5)",
      "CASES = {",
      "    'eigvals': lambda: L.eigvals(E8),",
      "    'eigvals stack complex64': lambda: L.eigvals(S4),",
      "    'eigvals non-contiguous stack': lambda: L.eigvals(NC),",
      "    'eig': lambda: L.eig(E8),",
      "    'eig stack': lambda: L.eig(S3),",
      "    'eigh stack': lambda: L.eigh(H3),",
      "    'eigh stack complex64, upper': lambda: L.eigh(H3S, 'U'),",
      "    'cholesky stack': lambda: L.cholesky(H3),",
      "    'cholesky stack, upper': lambda: L.cholesky(H3, upper=True),",
      "    'qr stack': lambda: L.qr(T2),",
      "    'qr stack complete': lambda: L.qr(T2, 'complete'),",
      "    'qr stack r': lambda: L.qr(T2, 'r'),",
      "    'qr stack raw': lambda: L.qr(T2, 'raw'),",
      "    'svd stack full': lambda: L.svd(T2),",
      "    'svd wide stack reduced': lambda: L.svd(W2, full_matrices=False),",
      "    'svd stack, no vectors': lambda: L.svd(T2, compute_uv=False),",
      "    'svd hermitian stack': lambda: L.svd(H3, hermitian=True),",
      "    'svd hermitian stack, no vectors': lambda: L.svd(H3, compute_uv=False, hermitian=True),",
      "    'solve': lambda: L.solve(M5, B52),",
      "    'solve stack': lambda: L.solve(M3, B3),",
      "    'solve stack, one vector': lambda: L.solve(M3, V5),",
      "    'inv': lambda: L.inv(M5),",
      "    'inv stack': lambda: L.inv(M3),",
      "    'det stack': lambda: L.det(M3),",
      "    'slogdet stack': lambda: L.slogdet(M3),",
      "    'solve complex64': lambda: L.solve(M20S, B20S),",
      "    'solve complex64, vector': lambda: L.solve(M5S, V5S),",
      "    'solve stack complex64': lambda: L.solve(M3S, B3S),",
      "    'solve stack complex64, one vector': lambda: L.solve(M3S, V5S),",
      "    'inv complex64': lambda: L.inv(M5S),",
      "    'inv stack complex64': lambda: L.inv(M3S),",
      "    'det stack complex64': lambda: L.det(M3S),",
      "    'slogdet stack complex64': lambda: L.slogdet(M3S),",
      "    'eig stack complex64': lambda: L.eig(S4),",
      "    'cholesky stack complex64': lambda: L.cholesky(H3SS),",
      "    'qr stack complex64': lambda: L.qr(T2S),",
      "    'svd stack complex64': lambda: L.svd(T2S),",
      "}",
      "def SAME(x, y):",
      "    xs, ys = (tuple(x), tuple(y)) if isinstance(x, tuple) else ((x,), (y,))",
      "    return len(xs) == len(ys) and all(np.asarray(p).dtype == np.asarray(q).dtype and",
      "                                      np.array_equal(p, q) for p, q in zip(xs, ys))",
    ].join("\n"),
  });
  assert.ok(!msgs.find((m) => m.id === 1 && m.done)?.error, JSON.stringify(msgs.filter((m) => m.id === 1)));
  const main = Obj.getattr(require("../src/runtime").R.importModule("__main__"), "__dict__");
  const g = (name: string) => Obj.callObj(Obj.getattr(main, "__getitem__"), [name]);
  const run = (name: string) => Obj.callObj(Obj.callObj(Obj.getattr(g("CASES"), "__getitem__"), [name]), []);
  const eig = (n: number) => 256 * n * n, lu = (n: number, r: number) => 32 * (n * n + n * r);
  const qr = (m: number, n: number, q: number) => 128 * (m * n + m * q + q * n) + 128 * Math.min(m, n);
  const svd = (m: number, n: number, full: boolean) => {
    const k = Math.min(m, n), large = Math.max(m, n);
    return 256 * m * n + 256 * (k * k + large * (full ? large : k));
  };
  const herm = (n: number) => eig(n) + 64 * n * n + 64 * n;
  // [case, bytes of the batch outputs (or one 2-D result, inside its workspace: 0), one matrix's workspace]
  const CASES: [string, number, number][] = [
    ["eigvals", 64 + 8 * (16 + 16), eig(8)], // (the finite mask, the complex128 values and their cast)
    ["eigvals stack complex64", 144 + 4 * 6 * (16 + 8), eig(6)],
    ["eigvals non-contiguous stack", 108 + 3 * 6 * (16 + 16), eig(6)],
    ["eig", 0, eig(8)],
    ["eig stack", 3 * (6 + 36) * 16, eig(6)],
    ["eigh stack", 3 * (5 * 8 + 25 * 16), eig(5)],
    ["eigh stack complex64, upper", 3 * (5 * 4 + 25 * 8), eig(5)],
    ["cholesky stack", 3 * 25 * 16, 192 * 25],
    ["cholesky stack, upper", 3 * 25 * 16, 192 * 25],
    ["qr stack", 2 * (7 * 4 + 4 * 4) * 16, qr(7, 4, 4)],
    ["qr stack complete", 2 * (7 * 7 + 7 * 4) * 16, qr(7, 4, 7)],
    ["qr stack r", 2 * 4 * 4 * 16, 128 * 28 + 128 * 4],
    ["qr stack raw", 2 * (4 * 7 + 4) * 16, 128 * 28 + 128 * 4],
    ["svd stack full", 2 * (49 * 16 + 4 * 8 + 16 * 16), svd(7, 4, true)],
    ["svd wide stack reduced", 2 * (9 * 16 + 3 * 8 + 15 * 16), svd(3, 5, false)],
    ["svd stack, no vectors", 2 * 4 * 8, 256 * 28],
    ["svd hermitian stack", 3 * (25 * 16 + 5 * 8 + 25 * 16), herm(5)],
    ["svd hermitian stack, no vectors", 3 * 5 * 8, herm(5)],
    ["solve", 0, lu(5, 2)],
    ["solve stack", 3 * 10 * 16, lu(5, 2)],
    ["solve stack, one vector", 3 * 5 * 16, lu(5, 1)],
    ["inv", 0, lu(5, 5)],
    ["inv stack", 3 * 25 * 16, lu(5, 5)],
    ["det stack", 3 * 16, lu(5, 0)],
    ["slogdet stack", 3 * (16 + 8), lu(5, 0)],
    // (complex64: solve's and inv's complex128 LU result is live while its complex64 copy is made, 8 bytes per
    // entry; a stack's rows are cast as they are stored, in place; the others build their complex64 results directly)
    ["solve complex64", 0, lu(20, 5) + 8 * 100],
    ["solve complex64, vector", 0, lu(5, 1) + 8 * 5],
    ["solve stack complex64", 3 * 10 * 8, lu(5, 2)],
    ["solve stack complex64, one vector", 3 * 5 * 8, lu(5, 1)],
    ["inv complex64", 0, lu(5, 5) + 8 * 25],
    ["inv stack complex64", 3 * 25 * 8, lu(5, 5) + 8 * 25],
    ["det stack complex64", 3 * 8, lu(5, 0)],
    ["slogdet stack complex64", 3 * (8 + 4), lu(5, 0)],
    ["eig stack complex64", 4 * (6 + 36) * 8, eig(6)],
    ["cholesky stack complex64", 3 * 25 * 8, 192 * 25],
    ["qr stack complex64", 2 * (7 * 4 + 4 * 4) * 8, qr(7, 4, 4)],
    ["svd stack complex64", 2 * (49 * 8 + 4 * 4 + 16 * 8), svd(7, 4, true)],
  ];
  const saved = { ...np.ARRAY_LIMITS };
  try {
    for (const [name, outputs, work] of CASES) {
      const need = outputs + work;
      counter.bytes = 0;
      const want = run(name);
      assert.ok(counter.bytes > 0, `${name}: allocates something`);
      // (a single matrix: every typed buffer it allocates is within the figure)
      if (outputs === 0) assert.ok(counter.bytes <= need, `${name}: allocates ${counter.bytes} typed bytes, over ${need}`);
      np.ARRAY_LIMITS.bytes = need - 1;
      counter.bytes = 0;
      let refused: any = null;
      try {
        run(name);
      } catch (e) {
        refused = e;
      }
      const after = counter.bytes;
      np.ARRAY_LIMITS.bytes = saved.bytes;
      assert.ok(refused !== null && Obj.isinstance(refused, Obj.T.MemoryError), `${name}: not refused one byte under ${need} bytes${refused ? ": " + F.str(refused) : ""}`);
      assert.match(F.str(refused), /needs .* of working memory, more than Sagebrush's limit of/, name);
      assert.equal(after, 0, `${name}: the refused call allocated ${after} bytes`);
      np.ARRAY_LIMITS.bytes = need;
      const got = run(name);
      np.ARRAY_LIMITS.bytes = saved.bytes;
      assert.equal(F.str(Obj.callObj(g("SAME"), [want, got])), "True", `${name}: a different result at the cap`);
    }
  } finally {
    Object.assign(np.ARRAY_LIMITS, saved);
  }
});
