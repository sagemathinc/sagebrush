import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Known differences: 'singular-verdict differs from OpenBLAS-FMA' (B112). np.linalg's LU at n <= 33 is left-looking
// in OpenBLAS getf2's order and grouping, in plain double arithmetic (src/runtime/numpy_linalg.ts getf2). NumPy's
// OpenBLAS kernels fuse some multiply-adds (CPU-specific), so on a few exactly singular (rank-deficient) matrices
// the last pivot rounds differently: one side gets an exact zero pivot (LinAlgError('Singular matrix'), det 0), the
// other a tiny nonzero one (a solution). Of 3,000 rank-deficient integer matrices (n = 2..8), these 14 (all n = 8)
// are the ones where the verdicts differ; none of 1,000 nonsingular ones (n <= 33) is called singular by either.
// numpy: NumPy 2.5's verdict (scipy-openblas 0.3.33, Haswell kernels); ours: Sagebrush's, held here so that a
// change in it is seen. The default path and the one without WebAssembly agree (both run this LU).
const CLI = join(__dirname, "..", "src", "cli.js");
const ROWS: { A: number[][]; numpy: string; ours: string }[] = [
  { A: [[7, -2, -2, -8, 12, 5, -5, -11], [-4, -6, 2, -5, 10, 3, -6, -3], [3, 3, -6, -2, -4, 2, 13, -6], [11, 3, -16, -4, -12, 8, 7, 0], [-3, 2, 9, 4, 6, -3, -6, 3], [-2, -3, -11, -4, -10, 3, 15, -3], [2, 4, -7, 3, -13, 2, 7, 7], [-11, 6, 5, 12, -13, -4, 8, 17]], numpy: "solution", ours: "singular" },
  { A: [[-1, 1, -1, -4, -4, -4, -2, 1], [0, 0, 3, 4, 5, -6, -1, 1], [4, -4, 0, 2, -1, 5, -2, 2], [4, 2, -2, -4, -3, 1, -2, -4], [4, 2, 1, 0, 2, -5, -3, -3], [2, -1, -4, -4, 4, -2, -2, 5], [-1, -3, 1, 1, -4, -5, 1, 5], [-3, 4, 0, -5, 4, -4, -2, 1]], numpy: "solution", ours: "singular" },
  { A: [[4, 7, 0, 1, -9, 3, 1, 0], [-9, -15, -6, -8, 12, 0, 0, -7], [-5, -7, -12, -10, 18, -2, 4, 1], [-15, -19, 0, -5, 6, -1, 0, -6], [-7, -10, 6, 1, -9, 3, -3, -9], [12, 4, 15, 13, -9, 1, -12, -8], [5, 6, 15, 15, 6, -11, -5, 14], [-7, -9, -6, -7, 6, 1, 2, -4]], numpy: "solution", ours: "singular" },
  { A: [[4, -10, 6, -3, 12, -7, 5, -15], [7, 1, 13, 10, -2, 5, -10, 14], [-7, 2, 3, 2, 1, -5, 3, 14], [6, -7, 0, -4, 15, -12, -5, -1], [1, 12, -7, -2, -15, -11, -9, 9], [-4, 12, 0, -5, -20, -27, 3, -2], [18, -11, 12, 4, 15, 0, -13, -5], [-6, 0, -12, -6, 9, -6, 0, 9]], numpy: "solution", ours: "singular" },
  { A: [[-1, 3, 5, -4, 0, 13, -2, 15], [0, 2, -22, 11, 11, -20, 1, 9], [1, -4, 1, -6, -5, 6, -17, 17], [9, -4, -17, -16, 15, -8, 5, -4], [0, -23, 18, -15, -13, 18, 10, -12], [-4, 3, 0, 5, 7, -6, 30, -22], [-6, -2, -4, 10, 0, -9, 12, -5], [8, -9, 3, -5, 1, 4, -3, 1]], numpy: "singular", ours: "solution" },
  { A: [[2, 3, 5, 1, -2, -4, -4, -3], [5, 0, 3, 1, 2, -5, 1, -3], [-5, 1, 1, -1, 1, 0, -1, 2], [1, -1, 4, -4, -3, 2, -1, -5], [-3, -4, 5, -3, 2, -5, 3, 1], [-2, 4, -3, -2, -3, 2, 4, 4], [-1, 2, 0, -1, -5, -1, 3, 4], [2, -4, 0, 2, 10, 2, -6, -8]], numpy: "solution", ours: "singular" },
  { A: [[-9, 1, -13, 7, 12, 9, 2, 9], [-13, 18, -3, 5, 2, -3, -9, 3], [7, 1, 12, -15, 10, 14, 6, 1], [-13, 11, -4, 21, -4, 4, -5, -4], [-8, 13, 0, -3, -13, -7, -2, -4], [2, -7, -9, -8, 9, -7, -1, 11], [-6, 8, -1, -9, 10, 0, -5, 13], [6, -3, 12, 1, -1, 11, 4, -6]], numpy: "solution", ours: "singular" },
  { A: [[4, -2, 1, 4, 0, -1, 4, -4], [-3, -2, -3, -2, 2, 4, -2, 1], [4, 4, 3, -1, 0, 1, -5, -3], [-1, 1, 3, -5, -2, 1, 3, 3], [-4, -4, 2, -4, 2, 4, 4, 4], [5, -6, -1, 6, 2, 2, 6, -7], [-2, -5, 3, 1, 5, 0, 5, 3], [-5, 3, 2, 0, 2, -1, 2, 0]], numpy: "solution", ours: "singular" },
  { A: [[6, -4, 5, 0, 4, -9, 3, -8], [1, 1, 2, 2, 1, -11, 2, -4], [-2, 2, -1, 2, -6, 12, 2, 3], [-4, 1, 5, 10, -6, -14, 13, -8], [3, 8, 3, 6, -5, -10, 4, -5], [6, -1, 7, 6, -8, 10, 11, -8], [4, -6, 6, 2, 2, -7, 7, -9], [-7, -6, 1, 4, -5, 9, 9, 0]], numpy: "solution", ours: "singular" },
  { A: [[-4, 0, -1, -5, 1, 3, -1, -1], [5, 5, -2, -2, 1, -3, -5, -1], [2, -2, -5, -1, 1, 3, 7, -9], [-2, 1, 2, 1, 4, 2, 4, 4], [4, 4, 3, -2, -2, 2, 0, -4], [-4, -4, 1, 2, 0, 5, -3, 2], [2, -4, 3, -2, -1, 4, 3, 3], [3, -1, -2, 2, 0, 0, 4, -4]], numpy: "solution", ours: "singular" },
  { A: [[-11, -7, -1, -11, -5, 10, 5, 3], [-1, -5, 9, 1, 1, -4, -9, 3], [-10, -8, 6, -11, 3, 9, -6, 9], [6, 12, -14, 1, 5, 5, 10, -3], [-3, -9, 15, 0, 2, -5, -15, 6], [-1, -5, 7, 2, -3, -5, -5, 0], [13, 17, -15, 8, 7, -1, 9, -6], [-9, -15, 19, -5, 0, -2, -17, 9]], numpy: "solution", ours: "singular" },
  { A: [[-3, 8, -1, -2, -1, -10, -8, -4], [-12, -4, -5, 7, 4, -12, 4, 13], [-1, -6, -3, -7, 10, -7, -1, 11], [-3, 12, -1, -6, -7, -12, 7, -2], [0, -13, -3, 4, 4, 7, 4, 14], [-11, -2, -7, 9, 0, -11, -6, 13], [-5, -8, 2, 9, 9, 2, -1, -1], [4, -4, 0, -4, -2, 6, 13, 6]], numpy: "solution", ours: "singular" },
  { A: [[-1, 7, -14, 16, 7, 3, -12, -3], [1, 4, -1, 8, 4, -14, -10, -6], [1, 10, -19, 3, -7, 8, 10, -8], [2, -6, -2, -10, -7, 5, 13, 1], [3, -6, 7, 6, 12, -4, -10, 0], [8, -18, -12, -5, -9, -4, 6, -6], [-9, 0, 5, -10, -11, -1, 1, 13], [-3, 3, -16, 1, -10, -15, -2, -1]], numpy: "solution", ours: "singular" },
  { A: [[17, -1, -3, 23, 2, -7, -7, -17], [-5, -7, 1, 15, -9, 10, -12, -4], [-10, -6, -12, -9, -5, 7, -10, 8], [-4, -17, 10, 10, -1, 12, 4, 3], [3, 11, 13, -4, 2, -1, 4, 4], [6, 7, -9, 0, 0, -15, -13, -3], [-1, 0, 11, -11, 7, 15, 25, 6], [0, -7, 4, 28, -11, 11, -17, -11]], numpy: "singular", ours: "solution" },
];

for (const env of [{}, { SAGEBRUSH_NO_WASM: "1" }]) {
  test(`singular-verdict differs from OpenBLAS-FMA: the 14 known rows keep Sagebrush's verdicts${"SAGEBRUSH_NO_WASM" in env ? " (no WebAssembly)" : ""}`, () => {
    const code = [
      "import json, numpy as np",
      `rows = json.loads(${JSON.stringify(JSON.stringify(ROWS.map((r) => r.A)))})`,
      "for A in rows:",
      "    A = np.array(A, dtype=float)",
      "    try:",
      "        np.linalg.solve(A, np.ones(len(A)))",
      "        v = 'solution'",
      "    except np.linalg.LinAlgError as e:",
      "        v = 'singular' if str(e) == 'Singular matrix' else str(e)",
      "    print(v, np.linalg.det(A) == 0)",
    ].join("\n");
    const out = execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", env: { ...process.env, ...env } });
    assert.deepEqual(out.trim().split("\n"), ROWS.map((r) => `${r.ours} ${r.ours === "singular" ? "True" : "False"}`));
    // (each row is a known difference: NumPy's verdict is the other one)
    for (const r of ROWS) assert.notEqual(r.numpy, r.ours);
  });
}

// Known differences: 'NaN pivot differs from OpenBLAS's idamax' (B112). Where a column of the elimination holds a
// NaN, NumPy's pivot is what OpenBLAS's idamax kernel answers: its SSE2 max reductions pass NaNs over or return them
// depending on where the NaNs fall among the SIMD lanes and on the column's length (the first block below, n = 16,
// has a NaN third pivot in NumPy; the same block in eye(8) or smaller gets -inf, as here). Sagebrush takes the first
// largest |a|, passing NaNs over unless the first element is one (src/runtime/numpy_linalg.ts getf2), and does not
// emulate the kernel, so on such matrices det's and slogdet's values (their warnings agree) and solve's NaN pattern
// can differ. numpy: NumPy 2.5's det, slogdet and the first solve components (scipy-openblas 0.3.33, the same on its
// Haswell and SkylakeX kernels); ours: Sagebrush's, held here so that a change in them is seen.
const NAN_ROWS: { n: number; block: string; numpy: string; ours: string }[] = [
  { n: 16, block: "[[0, 1e-310, 1], [1, 0, 1], [0, 1, inf]]", numpy: "nan -1.0 nan [nan, nan, nan]", ours: "-inf -1.0 inf [nan, nan, -0.0]" },
  { n: 34, block: "[[0, 1e-310, 1], [1, 0, 1], [0, 1, inf]]", numpy: "nan 1.0 nan [nan, nan, nan]", ours: "-inf -1.0 inf [nan, nan, -0.0]" },
  { n: 33, block: "[[0, 0], [1e-310, inf]]", numpy: "nan -1.0 nan [nan, nan]", ours: "nan 1.0 nan [nan, -0.0]" },
];

for (const env of [{}, { SAGEBRUSH_NO_WASM: "1" }]) {
  test(`NaN pivot differs from OpenBLAS's idamax: the known rows keep Sagebrush's results${"SAGEBRUSH_NO_WASM" in env ? " (no WebAssembly)" : ""}`, () => {
    const code = [
      "import warnings, numpy as np",
      "warnings.simplefilter('ignore')",
      "inf = np.inf",
      ...NAN_ROWS.map((r) => `rows_${r.n} = (${r.n}, ${r.block})`),
      `for n, blk in [${NAN_ROWS.map((r) => `rows_${r.n}`).join(", ")}]:`,
      "    A = np.eye(n)",
      "    k = len(blk)",
      "    A[:k, :k] = blk",
      "    s, l = np.linalg.slogdet(A)",
      "    print(repr(float(np.linalg.det(A))), repr(float(s)), repr(float(l)), [float(v) for v in np.linalg.solve(A, np.ones(n))[:k]])",
    ].join("\n");
    const out = execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", env: { ...process.env, ...env } });
    assert.deepEqual(out.trim().split("\n"), NAN_ROWS.map((r) => r.ours));
    for (const r of NAN_ROWS) assert.notEqual(r.numpy, r.ours);
  });
}

// Known differences: 'singular-verdict differs from OpenBLAS's panels' (B112). Above n = 33 the matrices the kernels
// hand to the loop (an Inf or NaN, or a pivot below the safe minimum) take getf2's left-looking order on all columns,
// while OpenBLAS's getrf runs it on panels of columns (their widths depend on the CPU's kernels) and updates the
// later ones by matrix products, so on some exactly singular matrices the pivot that is 0 in exact arithmetic rounds
// differently. This one (eye(65) plus the entries below and 2^-1023 last, rank 64 in exact arithmetic) is singular
// here (det 0); NumPy 2.5's det is a tiny nonzero (-3.15e-316 on its Haswell kernels, the opposite sign on
// SkylakeX) and its solve returns NaNs.
const PANEL_ENTRIES: number[][] = [
  [0, 10, 1], [0, 16, -1], [0, 24, -2], [1, 46, 2], [2, 45, -2], [2, 54, 1], [3, 10, -1], [3, 35, -2], [4, 12, 2],
  [4, 62, -2], [5, 17, -2], [5, 61, 1], [6, 7, 2], [6, 10, -2], [6, 22, -2], [6, 27, -1], [6, 54, -1], [7, 31, -2],
  [7, 48, 2], [7, 49, -2], [8, 14, 1], [8, 39, 2], [8, 55, -1], [9, 16, -2], [9, 40, 2], [9, 48, -2], [10, 16, 1],
  [10, 31, 2], [10, 41, -1], [10, 58, 2], [10, 59, 2], [11, 17, -1], [12, 42, 1], [13, 46, 1], [13, 47, 2], [14, 26,
  2], [14, 28, -1], [14, 53, -1], [15, 22, -2], [15, 24, -1], [15, 25, 1], [15, 48, -2], [15, 61, 1], [16, 22, -1],
  [16, 41, 1], [18, 22, -1], [18, 30, 2], [19, 35, 1], [20, 33, -2], [20, 50, 2], [20, 51, 2], [21, 53, 2], [21, 60,
  1], [23, 48, -1], [25, 26, -1], [25, 28, -1], [25, 54, 2], [26, 48, 1], [26, 59, -2], [27, 35, -2], [27, 54, -1],
  [28, 29, -2], [28, 64, -1], [29, 32, -1], [30, 61, 2], [31, 40, 1], [31, 52, -1], [32, 41, -1], [33, 34, -1], [33,
  56, 2], [34, 59, 1], [37, 38, 2], [37, 47, -1], [38, 43, 2], [39, 64, 1], [40, 40, 3], [40, 41, 9], [40, 42, 11],
  [40, 43, 6], [40, 44, -13], [40, 45, 7], [41, 40, -18], [41, 41, -15], [41, 42, -7], [41, 43, -17], [41, 44, -13],
  [41, 45, -3], [41, 50, 2], [41, 56, 1], [42, 40, 19], [42, 41, -19], [42, 42, 15], [42, 43, -17], [42, 44, -20],
  [42, 45, -19], [43, 40, -19], [43, 41, -4], [43, 42, 15], [43, 43, -5], [43, 44, 8], [43, 45, 8], [43, 54, 1],
  [44, 40, 9], [44, 41, -19], [44, 42, 19], [44, 43, 10], [44, 44, -4], [44, 45, 2], [45, 40, -92], [45, 41, -76],
  [45, 42, -35], [45, 43, -47], [45, 44, 24], [45, 45, -1], [46, 49, 1], [47, 55, -2], [48, 52, 1], [48, 57, -1],
  [48, 58, 1], [55, 58, -2], [55, 64, 2], [56, 58, -1]
];

for (const env of [{}, { SAGEBRUSH_NO_WASM: "1" }]) {
  test(`singular-verdict differs from OpenBLAS's panels: the known row keeps Sagebrush's verdict${"SAGEBRUSH_NO_WASM" in env ? " (no WebAssembly)" : ""}`, () => {
    const code = [
      "import json, numpy as np",
      "A = np.eye(65)",
      `for i, j, v in json.loads(${JSON.stringify(JSON.stringify(PANEL_ENTRIES))}):`,
      "    A[i, j] = v",
      "A[64, 64] = 2.0 ** -1023",
      "try:",
      "    np.linalg.solve(A, np.ones(65))",
      "    v = 'solution'",
      "except np.linalg.LinAlgError as e:",
      "    v = str(e)",
      "print(v, np.linalg.det(A) == 0)",
    ].join("\n");
    const out = execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", env: { ...process.env, ...env } });
    // (NumPy's: "solution False")
    assert.equal(out.trim(), "Singular matrix True");
  });
}
