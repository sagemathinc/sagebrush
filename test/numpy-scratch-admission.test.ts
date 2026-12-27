import test from "node:test";
import assert from "node:assert/strict";

// LIMIT-PR55-3 (the hardening review): an operation's outputs and scratch are admitted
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
      "CEYE = np.eye(2, dtype=complex)",
      "TALL = rng.standard_normal((90, 12)); WIDE = TALL.T.copy(); ROT = np.array([[0.0, -1.0], [1.0, 0.0]])",
      // (cholesky's engine/nd module is loaded once, at the session's first call that uses it (src/runtime/nd.ts;
      // from n = 48), as the PNG module is: that load is not the operation's work)
      "S6 = rng.standard_normal((60, 60)); L.cholesky(S6 @ S6.T + 60 * np.eye(60))",
      "SPDI = 2 * np.eye(1024, dtype=np.int64)",
      "SPDT = (2.0 * np.eye(900))[::-1, ::-1].T",
      // (assignments through a noncontiguous array's .flat, its copy's positions written back: a review of #10092)
      "FLATA = np.arange(6.0).reshape(2, 3).T; FLAT = FLATA.flat",
      // (values of another dtype, cast first: a value of the array's dtype is read in place, allocating nothing)
      "FIX = np.zeros(1000, dtype=np.int64); FV = np.ones(1, dtype=np.int64); FV3 = np.arange(3); FVL = [1.0]; FVLI = [1, 2]",
      "FI32 = np.array([0, 2, 4], dtype=np.int32); FALIAS = np.array([1, 0, 2], dtype=np.int32); FALIAS_IT = FALIAS.flat",
      "FSL = slice(None, None, 2); FMASK = np.array([True, False] * 3); FTUP = (np.array([0, 5]),)",
      // (einsum's sums of products and batched matmul in NumPy's layout: the output their only typed buffer, admitted
      // before it is made; Codex review of #9311)
      "E16 = np.ones(16); E2 = rng.standard_normal((40, 30)).T[:, ::-1]; E32 = rng.standard_normal(500).astype(np.float32)",
      "BT = np.ones((5, 6, 1, 1)).swapaxes(0, 1); ONE = np.ones((1, 1)); CBT = (np.ones((5, 6, 2, 2)) + 1j).swapaxes(0, 1); CTWO = np.ones((2, 2), complex)",
      // (upper_inverse, Rill's chol2inv: a contiguous U and a transposed view of one, which view() copies)
      "UT = rng.standard_normal((70, 70)) + 70 * np.eye(70); UTV = UT.T.copy().T",
      // (qr and lstsq on engine/nd, from 160 x 160 and 96 x 96; and with a NaN or Inf, which the loops compute at every
      // size: a review of the blocked QR found those over their admission)
      "QM = {(m, n): rng.standard_normal((m, n)) for m, n in ((170, 170), (400, 170), (170, 400), (300, 100), (100, 300))}",
      "QN = {k: rng.standard_normal(k) for k in ((90, 12), (12, 90), (100, 100), (170, 170), (400, 170), (170, 400), (2000, 20))}",
      "for i, X in enumerate(QN.values()): X[1, 1] = (np.nan, np.inf)[i % 2]",
      "QB = {m: rng.standard_normal((m, 3)) for m in (12, 90, 100, 170, 300, 400, 2000)}",
      "QBN = {m: np.where(np.arange(3 * m).reshape(m, 3) == 4, np.nan, 1.0) for m in QB}",
      // (its small singular value is looked for by scaledSVD too, whose buffers are admitted for every matrix: a review of #25829)
      "GR = np.eye(8); GR[0, 0], GR[0, 1] = 1e-20, 1; GT = np.vstack([GR, np.zeros((9, 8))])",
      // (np.interp's witness in the Codex review of #9994: eight values on eight knots, so the slopes are precomputed)
      "IX = np.arange(8.); IF = 2 * IX; IC = IF + 1j * IF",
    ].join("\n"),
  });
  const main = Obj.getattr(require("../src/runtime").R.importModule("__main__"), "__dict__");
  const g = (name: string) => Obj.callObj(Obj.getattr(main, "__getitem__"), [name]);
  const call = (mod: string, fname: string, args: any[]) => Obj.callObj(Obj.getattr(g(mod), fname), args);
  const at = (name: string, ...key: number[]) => Obj.callObj(Obj.getattr(g(name), "__getitem__"), [key.length > 1 ? Obj.tuple(key) : key[0]]);
  // (what each QR call on engine/nd admits exactly, in float64s: the loops' share, and the module's)
  const EXACT = new Map<string, () => number>();
  const QR: [string, () => any][] = [];
  const nd0 = require("../src/runtime/nd");
  for (const [m, n] of [[170, 170], [400, 170], [170, 400]]) {
    // (mat's copies, the module's memory with the columns' scales, the results and their outputs)
    const k = Math.min(m, n), W = (nc: number, nb = 0) => nd0.ndQrUnits(m, n, nc) + 2 * (n + nb);
    for (const [bad, A] of [["", () => at("QM", m, n)], [", a NaN or Inf", () => at("QN", m, n)]] as [string, () => any][]) {
      const add = (name: string, units: () => number, f: () => any) => (EXACT.set(`${name} ${m} x ${n}${bad}`, units), QR.push([`${name} ${m} x ${n}${bad}`, f]));
      add("qr", () => m * n + W(k) + 2 * k * (m + n), () => call("L", "qr", [A(), false]));
      add("complete qr", () => m * n + W(m) + 2 * m * (m + n), () => call("L", "qr", [A(), true]));
      add("qr_qtb", () => m * (n + 3) + W(3, 3) + 2 * k * (n + 3), () => call("L", "qr_qtb", [A(), at("QB", m), false]));
      add("raw", () => m * n + W(0) + 2 * (m * n + k), () => call("L", "qr_raw", [A()]));
      add("r", () => m * n + W(0) + 2 * k * n, () => call("L", "qr_raw", [A(), true]));
    }
    // (svd takes a tall matrix's QR first, on the module, of a copy)
    if (m !== n) {
      const mx = Math.max(m, n);
      EXACT.set(`svd ${m} x ${n}`, () => 15 * m * n + 14 * k * k + 12 * (m + n) + nd0.ndQrUnits(mx, k, k) + 2 * k);
      QR.push([`svd ${m} x ${n}`, () => call("L", "svd", [at("QM", m, n), false, true])]);
    }
    QR.push([`qr_qtb ${m} x ${n}, a NaN in B`, () => call("L", "qr_qtb", [at("QM", m, n), at("QBN", m), true])]);
  }
  for (const [m, n] of [[300, 100], [100, 300]]) for (const [bad, B] of [["", "QB"], [", a NaN in B", "QBN"]]) {
    const mn = Math.min(m, n), mx = Math.max(m, n), name = `lstsq ${m} x ${n}${bad}`;
    EXACT.set(name, () => 5 * m * n + 3 * mn * mn + 9 * m + 12 * mx + 8 * (m + n) + 3 + nd0.ndQrUnits(mx, mn, 3));
    QR.push([name, () => call("L", "gelsd", [at("QM", m, n), at(B, m), 1e-15])]);
  }
  for (const [m, n] of [[90, 12], [12, 90], [100, 100], [2000, 20]]) {
    for (const full of m < 1000 ? [false, true] : [false]) {
      QR.push([`qr ${m} x ${n}, a NaN or Inf, ${full ? "complete" : "reduced"}`, () => call("L", "qr", [at("QN", m, n), full])]);
      QR.push([`qr_qtb ${m} x ${n}, a NaN or Inf, ${full ? "complete" : "reduced"}`, () => call("L", "qr_qtb", [at("QN", m, n), at("QB", m), full])]);
    }
    for (const upper of [false, true]) QR.push([`${upper ? "r" : "raw"} ${m} x ${n}, a NaN or Inf`, () => call("L", "qr_raw", [at("QN", m, n), upper])]);
  }
  const CASES: [string, () => any][] = [
    ...QR,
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
    ["einsum i,i->i", () => call("N", "einsum_sop", [Obj.tuple([g("E16"), g("E16")]), "i,i->i", "float64"])],
    ["einsum of a reversed view", () => call("N", "einsum_sop", [Obj.tuple([g("E2")]), "ij->j", "float64"])],
    ["einsum cast, three operands", () => call("N", "einsum_sop", [Obj.tuple([g("E32"), g("E32"), g("E32")]), "i,i,i->i", "float64"])],
    ["batched matmul, transposed batch", () => call("N", "matmul", [g("BT"), g("ONE")])],
    ["batched matmul complex, transposed batch", () => call("N", "matmul", [g("CBT"), g("CTWO")])],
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
    // which is counted too, below: the correctness review ND657-ADMIT-1, at the correctness review's n = 1024)
    ["cholesky int64", () => call("L", "cholesky", [g("SPDI")])],
    ["cholesky of a view", () => call("L", "cholesky", [g("SPDT")])],
    ["upper_inverse", () => call("L", "upper_inverse", [g("UT")])],
    ["upper_inverse of a view", () => call("L", "upper_inverse", [g("UTV")])],
    ["eigh", () => call("L", "eigh", [g("SPD"), false])],
    ["eig", () => call("L", "eig", [g("S"), false])],
    ["eig complex", () => call("L", "eig", [g("ROT"), false])],
    // (numpy.linalg.eig of a complex matrix: Python over the runtime's arrays, admitted at its start)
    ["eig of a complex matrix", () => Obj.callObj(Obj.getattr(Obj.getattr(g("np"), "linalg"), "eig"), [g("CEYE")])],
    ...["GR", "GT"].flatMap((x): [string, () => any][] => [[false, true], [true, true], [false, false]].map(([full, uv]) =>
      [`svd graded ${x} ${full} ${uv}`, () => call("L", "svd", [g(x), full, uv])])),
    ["svd tall", () => call("L", "svd", [g("TALL"), false, true])],
    ["svd tall full", () => call("L", "svd", [g("TALL"), true, true])],
    ["svd wide full", () => call("L", "svd", [g("WIDE"), true, true])],
    ["flat fancy assignment", () => Obj.callObj(Obj.getattr(g("FLAT"), "__setitem__"), [g("FIX"), g("FV")])],
    ["flat slice assignment", () => Obj.callObj(Obj.getattr(g("FLAT"), "__setitem__"), [g("FSL"), g("FV3")])],
    ["flat mask assignment", () => Obj.callObj(Obj.getattr(g("FLAT"), "__setitem__"), [g("FMASK"), g("FV3")])],
    ["flat tuple-index assignment", () => Obj.callObj(Obj.getattr(g("FLAT"), "__setitem__"), [g("FTUP"), g("FV")])],
    // (a list value: its conversion admitted with the rest, before it is made)
    ["flat assignment of a list", () => Obj.callObj(Obj.getattr(g("FLAT"), "__setitem__"), [g("FIX"), g("FVL")])],
    ["flat assignment of an int list", () => Obj.callObj(Obj.getattr(g("FLAT"), "__setitem__"), [g("FSL"), g("FVLI")])],
    ["flat assignment, an int32 index", () => Obj.callObj(Obj.getattr(g("FLAT"), "__setitem__"), [g("FI32"), g("FV")])],
    ["flat assignment, aliased int32 index and cast", () => Obj.callObj(Obj.getattr(g("FALIAS_IT"), "__setitem__"), [g("FALIAS"), g("FV")])],
    ["interp, the output and slopes", () => call("N", "interp_f64", [g("IX"), g("IX"), g("IF"), null, null])],
    ["interp complex, the output and slopes", () => call("N", "interp_c128", [g("IX"), g("IX"), g("IC"), null, null, null, null])],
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
        // (the admitted figure exactly, the scratch included: refused one byte under it, run at it; the test review N11)
        if (n >= 48) {
          const exact = 8 * (5 * n * n + nd.ndScratch());
          np.ARRAY_LIMITS.bytes = exact - 1;
          assert.throws(f, (e: any) => Obj.isinstance(e, Obj.T.MemoryError), `${name}: not refused one byte under ${exact}`);
          np.ARRAY_LIMITS.bytes = exact;
          f();
          np.ARRAY_LIMITS.bytes = saved.bytes;
        }
      }
      // (upper_inverse on engine/nd: its typed buffers and the growth of the module's memory within what it admits,
      // 5 n^2 float64s: U's copy, X and the result, and the module's U and X)
      if (name.startsWith("upper_inverse") && nd.ndPath().path === "engine/nd") {
        const grew = nd.ndMemoryBytes() - w0;
        assert.ok(A + grew <= 8 * 5 * 70 * 70, `${name}: ${A} typed + ${grew} grown > admitted ${8 * 5 * 70 * 70}`);
      }
      // (a QR where engine/nd is large enough to run it: as cholesky above, the admitted figure exact)
      if (EXACT.has(name) && nd.ndPath().path === "engine/nd") {
        const exact = 8 * EXACT.get(name)!(), grew = nd.ndMemoryBytes() - w0;
        assert.ok(A + grew <= exact, `${name}: ${A} typed + ${grew} grown > admitted ${exact}`);
        np.ARRAY_LIMITS.bytes = exact - 1;
        assert.throws(f, (e: any) => Obj.isinstance(e, Obj.T.MemoryError), `${name}: not refused one byte under ${exact}`);
        np.ARRAY_LIMITS.bytes = exact;
        f();
        np.ARRAY_LIMITS.bytes = saved.bytes;
      }
      assert.ok(A > 0, `${name}: allocates something`);
      // (a .flat assignment writes through its positions: no position or value array the index's length, at most the
      // 8,000 bytes the earlier runtime's copy took for 1,000 positions)
      if (name === "flat fancy assignment") assert.ok(A <= 8000, `${name}: ${A} bytes allocated, over 8000`);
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

// LIMIT-PR56-2 (the hardening review): the tables the FFT keeps between transforms count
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
