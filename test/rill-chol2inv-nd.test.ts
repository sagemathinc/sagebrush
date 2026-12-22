import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Rill's chol2inv() of 64 or more columns inverts its factor on the runtime's _nplinalg.upper_inverse: engine/nd's
// trinv (nd_solve's mode 3) where the module runs, the same loops in TypeScript where it doesn't (SAGEBRUSH_NO_WASM
// here). Both give the bits of the Python substitution they replace (lib/_rill/mat.py chol2inv, below 64 columns),
// element for element, never a blocked solve's: on the two factors where a blocked triangular solve fails (Rill's
// corpus, rill-tests/mat/test_8.R chol2inv-engine-huge-entries and chol2inv-cancellation) too. The route is chosen
// by the size alone; the runtime's memory limit is Rill's allocation error, never the Python loops.

const CLI = __dirname + "/../src/cli.js";
const py = (src: string, env: NodeJS.ProcessEnv = {}) => {
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20, env: { ...process.env, ...env } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
const RUN = "import json, _rill\ndef R(src):\n    r = list(_rill.run_cases([('c', src)]))[0]\n    return [r['stdout'], r['stderr'], r['status']]\n";

// (the Python substitution, as chol2inv runs it below 64 columns, on rows; every factor's inverse by it and by
// _upper_inverse, as the hex of each float64's bits, row-major)
const BITS = `import struct, _rill.mat as m
def loops(u, k):
    inv = [[0.0] * k for _ in range(k)]
    for c in range(k):
        for i in range(c, -1, -1):
            acc = 1.0 if i == c else 0.0
            for j in range(i + 1, c + 1):
                acc -= u[i][j] * inv[j][c]
            inv[i][c] = acc / u[i][i]
    return [inv[i][j] for i in range(k) for j in range(k)]
def hexes(v):
    return [struct.pack('<d', e).hex() for e in v]
def factors():
    s = 2027
    for k in (1, 2, 63, 64, 65, 130):
        u = [[0.0] * k for _ in range(k)]
        for j in range(k):
            for i in range(j + 1):
                s = (s * 1103515245 + 12345) % 4294967296
                v = s / 4294967296 - 0.5
                u[i][j] = 2 + abs(v) if i == j else v * (1e150 if k == 65 else 1.0)
        yield 'seeded %d' % k, u
    for n in (63, 64, 65, 80):
        u = [[1.0 if i == j else 0.0 for j in range(n)] for i in range(n)]
        u[0][:4] = [1e308, -1e308, 1e308, 1e308]
        u[1][3] = u[2][3] = -1.0
        yield 'huge entries %d' % n, u
    n, a = 64, 2.0 ** 54
    u = [[1.0 if i == j else 0.0 for j in range(n)] for i in range(n)]
    u[1][1] = u[2][2] = u[0][1] = a
    u[0][2], u[0][3], u[1][4], u[2][4], u[3][4] = -a, 1.0, -a, -a, -1.0
    yield 'cancellation', u
out = []
for name, u in factors():
    k = len(u)
    w = m._upper_inverse([u[i][j] for j in range(k) for i in range(k)], k)
    v = w.ravel().tolist()
    out.append([name, hexes(loops(u, k)), hexes(v), all(abs(e) != float('inf') and e == e for e in v)])
import _nplinalg
print(json.dumps([out, _nplinalg._upper_inverse_calls(), _nplinalg._kernels()[0]]))
`;

for (const [mode, env] of [["engine/nd", {}], ["TypeScript", { SAGEBRUSH_NO_WASM: "1" }]] as const) {
  test(`upper_inverse (${mode}) gives the Python substitution's bits on every factor, the two hard ones too`, { timeout: 300000 }, () => {
    const [res, calls, path] = JSON.parse(py("import json\n" + BITS, env));
    assert.equal(res.length, 11);
    // (the backend that computed them: engine/nd's module once per factor, or never, the TypeScript loops)
    if (mode === "engine/nd") assert.deepEqual([path, calls], ["engine/nd", 11]);
    else assert.deepEqual([path, calls], ["typescript", 0]);
    for (const [name, want, got] of res) assert.deepEqual(got, want, name);
    // (the huge entries' inverse finite, as the substitution's: a blocked solve's overflowed)
    for (const r of res.filter((r: [string]) => r[0].startsWith("huge entries"))) assert.equal(r[3], true, r[0]);
  });
}

test("the corpus's two hard factors and #6783's overflow at 64 columns through chol2inv(), as R 4.5.3 prints them, on engine/nd and in TypeScript", { timeout: 300000 }, () => {
  // (rill-tests/mat/test_8.R chol2inv-engine-huge-entries and chol2inv-cancellation, R 4.5.3's output)
  const progs = [
    "for (n in c(63, 64, 65, 80)) {\n  u <- as.vector(diag(n)); u[1 + (0:3) * n] <- c(1e308, -1e308, 1e308, 1e308); u[3 * n + 2:3] <- -1\n  x <- as.vector(chol2inv(matrix(u, n))); print(c(sum(!is.finite(x)), x[1], x[1 + 3 * n], sum(x)))\n}\n",
    "n <- 64; u <- as.vector(diag(n)); a <- 2^54\nu[c(2, 3) + (1:2) * n] <- a; u[1 + (1:3) * n] <- c(a, -a, 1); u[2:4 + 4 * n] <- c(-a, -a, -1)\nx <- as.vector(chol2inv(matrix(u, n))); print(c(x[1 + 4 * n], x[1], sum(!is.finite(x))))\n",
    // (#6783's mixed-scale overflow at 64 columns: upper_inverse's route, then the overflow's recomputation in
    // LAPACK's order, which builds R's rows itself; rill-tests/mat/test_6.R chol2inv-mixed-scale-overflow)
    "u <- as.vector(diag(64)) * 1e154; u[1] <- 1e-160; u[2 * 64 + 1] <- -1e300; x <- chol2inv(matrix(u, 64)); print(c(sum(!is.finite(x)), sum(x == 0)))\n",
  ];
  const want = [
    ["[1]  0  3 -1 67\n[1]  0  3 -1 68\n[1]  0  3 -1 69\n[1]  0  3 -1 84\n", "", 0],
    ["[1] -1  5  0\n", "", 0],
    ["[1] 127  NA\n", "", 0],
  ];
  for (const [env, path] of [[{}, "engine/nd"], [{ SAGEBRUSH_NO_WASM: "1" }, "typescript"]] as const) {
    const [res, calls, got] = JSON.parse(py(RUN + `import _nplinalg\nres = [R(p) for p in json.loads(${JSON.stringify(JSON.stringify(progs))})]\n` +
      "print(json.dumps([res, _nplinalg._upper_inverse_calls(), _nplinalg._kernels()[0]]))\n", env));
    assert.deepEqual(res, want, JSON.stringify(env));
    // (the backend: engine/nd's module for each factor of 64 columns or more (64, 65, 80, 64, 64), or never)
    assert.deepEqual([got, calls], [path, path === "engine/nd" ? 5 : 0], JSON.stringify(env));
  }
});

test("the route is chosen by the size alone: 64 columns or more on upper_inverse, fewer on the Python loops", { timeout: 300000 }, () => {
  const out = py(RUN + "import _rill.mat as m\ncalls = []\norig = m._upper_inverse\n" +
    "def spy(d, k):\n    calls.append(k)\n    return orig(d, k)\nm._upper_inverse = spy\n" +
    "res = [R('x <- chol2inv(diag(%d)); print(sum(x))' % k) for k in (1, 63, 64, 100)]\n" +
    "res.append(R('x <- chol2inv(diag(100) * 2, size = 70); print(dim(x))'))\nimport _nplinalg\n" +
    "print(json.dumps([res, calls, _nplinalg._upper_inverse_calls()]))\n");
  const [res, calls, module] = JSON.parse(out);
  assert.deepEqual(res.map((r: unknown[]) => r[0]), ["[1] 1\n", "[1] 63\n", "[1] 64\n", "[1] 100\n", "[1] 70 70\n"]);
  assert.deepEqual(calls, [64, 100, 70]);
  // (each on engine/nd's module, here where it runs)
  assert.equal(module, 3);
});

test("the runtime's memory limit is Rill's allocation error, not the Python loops nor a traceback", { timeout: 300000 }, () => {
  const out = py(RUN + "import _rill.mat as m\n" +
    "def refuse():\n    def f(a):\n        raise MemoryError('upper_inverse needs more working memory than the limit')\n    return f\n" +
    "m._nplinalg_upper_inverse = refuse\nprint(json.dumps([R('chol2inv(diag(80))'), R('sum(chol2inv(diag(63)))')]))\n");
  const [big, small] = JSON.parse(out);
  assert.equal(big[0], "");
  assert.equal(big[2], 1);
  assert.match(big[1], /^Error: cannot allocate vector of size 50\.0 Kb\nupper_inverse needs more working memory than the limit\n$/);
  assert.deepEqual(small, ["[1] 63\n", "", 0]);
});
