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
      // (cho_solve's factor of SPD with SPD itself as the source, as a float32 reversed transposed view: copied)
      "CF = np.linalg.cholesky(SPD).T.copy(); SRC32 = SPD.astype(np.float32)[::-1, ::-1].T",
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
    ["cho_solve", () => call("L", "cho_solve", [g("CF"), g("BM"), false])],
    ["cho_solve with a float32 view as the source", () => call("L", "cho_solve", [g("CF"), g("BM"), false, g("SRC32")])],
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

// _nplinalg.cho_solve's optional source (the matrix the factor came from, for rcond) is charged as n x n: a source
// of another shape (here a large non-contiguous float32 view, which a float64 copy would double, and a 3-D one), or
// a complex one, with a tiny factor and right-hand side, is refused with ValueError before anything is admitted or
// allocated, under the default caps and under a cap that only the tiny call's own work fits.
test("cho_solve refuses a source that is not the factor's n x n real matrix before allocating anything", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const np = require("../src/runtime/numpy");
  const Obj = require("../src/runtime/object");
  const F = require("../src/runtime/format");
  const s = notebookSession(() => {}, { captureStreams: true });
  await s.ready;
  await s.handle({
    id: 1,
    code: [
      "import numpy as np, _nplinalg as L",
      "C2 = np.array([[2.0, 1.0], [0.0, 2.0]]); B2 = np.array([[6.0], [7.0]])",
      "BIG = np.ones((1600, 1200), dtype=np.float32).T[::2]",
      "CUBE = np.ones((2, 2, 600)); CPLX = np.eye(2) + 0j",
    ].join("\n"),
  });
  const main = Obj.getattr(require("../src/runtime").R.importModule("__main__"), "__dict__");
  const g = (name: string) => Obj.callObj(Obj.getattr(main, "__getitem__"), [name]);
  const f = (src: string) => () => Obj.callObj(Obj.getattr(g("L"), "cho_solve"), [g("C2"), g("B2"), false, g(src)]);
  const saved = { ...np.ARRAY_LIMITS };
  try {
    for (const cap of [saved.bytes, 8 * 64]) {
      np.ARRAY_LIMITS.bytes = cap;
      for (const src of ["BIG", "CUBE", "CPLX"]) {
        counter.bytes = 0;
        let refused: any = null;
        try {
          f(src)();
        } catch (e) {
          refused = e;
        }
        assert.ok(refused !== null && Obj.isinstance(refused, Obj.T.ValueError), `${src} under ${cap}: ${refused && F.str(refused)}`);
        assert.match(F.str(refused), /source must be the real n x n matrix/, src);
        assert.equal(counter.bytes, 0, `${src} under ${cap}: the refused call allocated ${counter.bytes} bytes`);
      }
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
