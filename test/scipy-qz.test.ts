import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { ARRAY_LIMITS } from "../src/runtime/numpy";
import { generalizedSchur, reorderSchur } from "../src/runtime/scipy_qz";

const file = (name: string) => __dirname + "/../../test/" + name;
const run = (name: string) =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", file(name)], { encoding: "utf8" }).trimEnd().split("\n");

function compare(got: unknown, want: unknown, where: string) {
  if (Array.isArray(want)) {
    assert.ok(Array.isArray(got), where);
    assert.equal(got.length, want.length, where);
    want.forEach((x, i) => compare(got[i], x, where + "[" + i + "]"));
  } else if (typeof want === "number") {
    assert.ok(typeof got === "number" && Math.abs(got - want) <= 1e-11 * (1 + Math.abs(want)), where + " expected " + want + ", got " + got);
  } else assert.equal(got, want, where);
}

// Homogeneous eigenvalues [re alpha, im alpha, beta] as multisets, in the chordal distance |a d - b c| of unit
// pairs (a, b), (c, d), after scaling alpha and beta by the largest of each.
function compareSpectra(got: number[][], want: number[][], where: string) {
  assert.equal(got.length, want.length, where);
  const top = (f: (x: number[]) => number) => Math.max(...want.map(f)) || 1;
  const a = top((x) => Math.hypot(x[0], x[1])), b = top((x) => Math.abs(x[2]));
  const unit = (x: number[]) => {
    const v = [x[0] / a, x[1] / a, x[2] / b], r = Math.hypot(...v);
    return v.map((t) => t / r);
  };
  const rest = got.map(unit);
  for (const w of want.map(unit)) {
    const d = rest.map((g) => Math.hypot(g[0] * w[2] - w[0] * g[2], g[1] * w[2] - w[1] * g[2]));
    const best = d.indexOf(Math.min(...d));
    assert.ok(d[best] <= 1e-10, `${where}: no eigenvalue near ${w}, the nearest at ${d[best]}`);
    rest.splice(best, 1);
  }
}

test("scipy.linalg.qz and ordqz against SciPy 1.18.1: arguments, types, errors, factors, spectra", () => {
  const want = readFileSync(file("scipy_qz_cases.expected"), "utf8").trimEnd().split("\n");
  const got = run("scipy_qz_cases.py");
  assert.equal(got.length, want.length);
  want.forEach((line, i) => {
    const json = line.search(/ [[{]/), label = line.slice(0, json < 0 ? undefined : json + 1);
    let values: unknown;
    try {
      values = JSON.parse(line.slice(label.length));
    } catch {
      assert.equal(got[i], line); // (a row of plain text)
      return;
    }
    assert.equal(got[i].slice(0, label.length), label);
    const mine = JSON.parse(got[i].slice(label.length));
    if (label.startsWith("spectrum ")) compareSpectra(mine, values as number[][], label);
    else compare(mine, values, label.trim());
  });
});

test("scipy.linalg.qz and ordqz: backward error, orthogonality, form and order", () => {
  const counts = run("scipy_qz_properties.py").map((line) => Number(line.slice(line.lastIndexOf(" "))));
  assert.equal(counts.length, 24);
  assert.equal(counts.reduce((x, y) => x + y), 358);
});

// I + C, C the cyclic shift: upper Hessenberg, as an unfinished iteration can leave AA
const cyclic = (n: number) => Float64Array.from({ length: n * n }, (_, p) => {
  const i = Math.floor(p / n), j = p % n;
  return +(i === j || i === (j + 1) % n);
});
const eye = (n: number) => Float64Array.from({ length: n * n }, (_, p) => +(p % (n + 1) === 0));

test("ordqz's exchange leaves a matrix that is not in Schur form alone", () => {
  const n = 5, a = eye(n);
  // rows 0..2 are one 3 x 3 block
  a.set([1, 1, 0], 0), a.set([0, 1, 1], n), a.set([1, 1, 1], 2 * n);
  a[n] = 1;
  a[2 * n] = 0;
  for (const select of [[0, 0, 0, 0, 1], [1, 0, 0, 0, 0], [0, 0, 1, 1, 0]]) {
    const m = { n, d: 1, a: a.slice(), b: eye(n), q: eye(n), z: eye(n), alpha: new Float64Array(2 * n), beta: new Float64Array(n) };
    assert.equal(reorderSchur(m, select), false);
    assert.deepEqual([m.a, m.b, m.q, m.z], [a, eye(n), eye(n), eye(n)]);
  }
});

test("Stop is checked in every stage of qz and ordqz", () => {
  const ops = require("../src/runtime/ops");
  const poll = ops.pollInterrupt, n = 8, seen = new Set<string>();
  const complex = (x: Float64Array) => Float64Array.from({ length: 2 * x.length }, (_, p) => (p % 2 ? 0 : x[p / 2]));
  try {
    ops.pollInterrupt = () => {
      for (const line of new Error().stack!.split("\n")) seen.add(line.trim().split(" ")[1]);
    };
    for (const d of [1, 2]) {
      const [a, b] = [cyclic(n), eye(n)].map((x) => (d === 2 ? complex(x) : x));
      const m = generalizedSchur(a, b, n, d);
      assert.equal(m.info, 0);
      reorderSchur(m, [0, 0, 0, 0, 0, 0, 0, 1]);
      for (const stage of ["triangularize", "hessenbergTriangular", d === 1 ? "realQZ" : "complexQZ", "reorderSchur"])
        assert.ok(seen.has(stage), `${stage} never checks for Stop`);
      seen.clear();
    }
    // and a Stop there ends the run
    let left = 3 * n;
    ops.pollInterrupt = () => {
      if (!left--) throw new Error("stopped");
    };
    assert.throws(() => generalizedSchur(cyclic(n), eye(n), n, 1), /stopped/);
  } finally {
    ops.pollInterrupt = poll;
  }
});

test("qz and ordqz ask for their memory before they allocate", async () => {
  const c = await import("../src/compile");
  await c.initParser?.();
  c.R.importModule("sys").path.push(c.libDir());
  const was = ARRAY_LIMITS.bytes;
  const code = (f: string, kind: string) =>
    `import numpy as np, _nplinalg\na = np.eye(100${kind})\ntry:\n    _nplinalg.${f}\n    raise SystemError("not refused")\n` +
    `except MemoryError as e:\n    assert str(e).startswith("${f.includes("ordqz") ? "ordqz" : "qz"} needs "), str(e)\n`;
  try {
    for (const [kind, bytes] of [["", 8], [", dtype=complex", 16]] as const) {
      // (enough for each matrix alone, not for the work)
      ARRAY_LIMITS.bytes = 11 * bytes * 100 * 100;
      c.execModule(code("scipy_qz(a, a)", kind), "<test>", "__main__");
      c.execModule(code("scipy_ordqz(a, a, a, a, np.ones(100))", kind), "<test>", "__main__");
    }
  } finally {
    ARRAY_LIMITS.bytes = was;
  }
});
