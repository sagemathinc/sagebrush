import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

test("scipy.sparse and csgraph match SciPy 1.18.1 and NumPy 2.5.1", () => {
  const rows = __dirname + "/../../test/scipy_sparse_cases";
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", rows + ".py"], { encoding: "utf8" });
  assert.equal(got, readFileSync(rows + ".out", "utf8"));
});

test("sparse regression rows match SciPy 1.18.1 and NumPy 2.5.1", () => {
  const rows = __dirname + "/../../test/scipy_sparse_review";
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", rows + ".py"], { encoding: "utf8" });
  assert.equal(got, readFileSync(rows + ".out", "utf8"));
});

test("each regression group detects a broken implementation", () => {
  const file = __dirname + "/../../test/scipy_sparse_review";
  const fixture = readFileSync(file + ".py", "utf8");
  const mutations = `
from scipy.sparse.linalg._eigen import _ritz_order
from scipy.sparse._arrays import _Sparse, _Numeric

# Scope each substitution to its own rows so a failing dependency cannot
# account for the next group's difference.
original_row = row
mutations = [
    (np, "argsort", _ritz_order),
    (_Sparse, "transpose", lambda a, copy=False: transpose_copy(a, copy=True)),
    (_Sparse, "_from_compressed", lambda a, b, copy: convert_copy(a, b, True)),
    (_Sparse, "dtype", property(lambda a: a._dtype)),
    (_Numeric, "sum_duplicates", lambda a: None),
    (_Sparse, "tocsc", lambda a: s.csc_array(a.tocoo())),
    (_Numeric, "argmin", lambda a, **kw: int(a.indices[a.data.argmin()])),
    (_Numeric, "argmax", lambda a: int(a.toarray().argmax())),
    (s.dok_array, "get", lambda a, key: a._dict.get(key, 0.)),
    (_Sparse, "_multiply_dense", lambda a, b: s.coo_array(a.toarray() * b)),
    (_Sparse, "__neg__", lambda a: a._scale(-1)),
    (_Sparse, "__sub__", lambda a, b: a + b),
    (_Sparse, "__init__", lambda a, b, shape=None, **kw: init(a, b, **kw)),
    (s, "hstack", lambda blocks: stack_h([a for a in blocks if a.shape[0]])),
    (s, "random", lambda m, n, d, f="coo", t=None, rng=None: random(m, n, d, f, t, rng=rng)),
    (s, "random_array", lambda shape, **kw: s.coo_array(kw["data_sampler"](1))),
    (g, "reconstruct_path", lambda a, pred, directed: tree(R(g.csgraph_to_dense(a)), pred, directed)),
    (g, "floyd_warshall", lambda a, *args, **kw: g.dijkstra(a, unweighted=True)),
    (g, "csgraph_from_dense", lambda a, **kw: from_dense(a, null_value=None, nan_null=False)),
    (g, "laplacian", lambda a: laplacian(a.astype(int)).astype(a.dtype)),
    (l, "aslinearoperator", lambda a: operator(a.toarray())),
    (l, "norm", lambda a: np.linalg.norm(a.data, 1)),
    (l, "inv", lambda a: inverse(a).asformat(a.format)),
    (l, "svds", lambda a, k, **kw: svds(a, k, rng=kw.get("rng", 0), return_singular_vectors=False)),
    (s.coo_array, "__setitem__", lambda a, key, v: None),
    (_Sparse, "__pow__", lambda a, n: a * n),
    (l, "expm_multiply", lambda a, b: R(expm(a, b.toarray())).tocsc()),
    (s, "vstack", lambda blocks: stack_h(blocks)),
]
transpose_copy, convert_copy, init = _Sparse.transpose, _Sparse._from_compressed, _Sparse.__init__
stack_h, random, tree = s.hstack, s.random, g.reconstruct_path
from_dense, laplacian = g.csgraph_from_dense, g.laplacian
operator, inverse, svds, expm = l.aslinearoperator, l.inv, l.svds, l.expm_multiply

def row(name, run):
    obj, attr, mutant = mutations[int(name[:2]) - 1]
    previous = getattr(obj, attr)
    try:
        setattr(obj, attr, mutant)
        original_row(name, run)
    finally:
        setattr(obj, attr, previous)

`;
  const source = fixture.replace('row("01 unique"', mutations + 'row("01 unique"');
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", source], { encoding: "utf8" });
  const groups = (s: string) => s.trim().split(/\n(?=\d\d )/).reduce((map, row) => {
    const key = row.slice(0, 2);
    return map.set(key, (map.get(key) ?? "") + row);
  }, new Map<string, string>());
  const want = groups(readFileSync(file + ".out", "utf8"));
  const changed = groups(got);
  assert.equal(want.size, 28);
  assert.deepEqual([...changed.keys()], [...want.keys()]);
  for (const [key, expected] of want) assert.notEqual(changed.get(key), expected, "survived " + key);
});

const updates = __dirname + "/../../test/scipy_sparse_updates";
const expected = readFileSync(updates + ".out", "utf8").trimEnd().split("\n");
const runUpdates = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args],
  { encoding: "utf8" }).trimEnd().split("\n");

test("sparse updates and scalar arithmetic match SciPy 1.18.1 (seed 20748)", () => {
  const got = runUpdates(updates + ".py");
  assert.equal(got.length, expected.length);
  expected.forEach((line, i) => assert.equal(got[i], line));
});

test("integer LIL and DOK quotients are true quotients, where SciPy 1.18.1 truncates them", () => {
  // SciPy's own lines, for each row that differs from it on purpose.
  const scipy = readFileSync(updates + ".scipy.out", "utf8").trimEnd().split("\n");
  assert.equal(scipy.length, 17);
  const key = (line: string) => line.match(/^(division|\S+ \S+ \/=?) /)?.[1];
  for (const line of scipy) {
    const ours = expected.filter(other => key(other) === key(line));
    assert.equal(ours.length, 1, line);
    assert.notEqual(ours[0], line);
  }
});

test("the six sparse update regressions each catch their own mutant", () => {
  const fixture = readFileSync(updates + ".py", "utf8").split('row("norm-dok"')[0];
  const mutants = `
from scipy.sparse._arrays import _Sparse
put = _Sparse.__setitem__
mutations = {
    "edges": (_Sparse, "__setitem__", lambda a, k, v: put(a, k, v.toarray())),
    "division": (_Sparse, "__truediv__", lambda a, n: a._scale(1. / n).astype(a.dtype)),
    "power": (_Sparse, "__pow__", lambda a, n: a.copy()),
    "broadcast": (_Sparse, "_multiply_dense", lambda a, b: a._scale(b.item())),
    "column": (_Sparse, "__setitem__", lambda a, k, v: put(a, k, v.toarray().reshape(-1, 1))),
    "norm": (linalg, "norm", lambda a, ord: a.count_nonzero()),
}
original_row = row

def row(name, run, *args):
    obj, attr, mutant = mutations[name]
    old = getattr(obj, attr)
    try:
        setattr(obj, attr, mutant)
        original_row(name, run, *args)
    finally:
        setattr(obj, attr, old)

`;
  const got = runUpdates("-c", fixture.replace('row("edges"', mutants + 'row("edges"'));
  assert.equal(got.length, 6);
  got.forEach((line, i) => {
    const name = expected[i].split(" ")[0];
    assert.equal(line.split(" ")[0], name);
    assert.notEqual(line, expected[i], "survived " + name);
  });
});

test("scipy.sparse.csgraph loads at its first use: by attribute, import and star import, and dir() lists it", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", [
    "import sys, scipy.sparse as s",
    "name = 'scipy.sparse.csgraph'",
    "a = s.csr_array([[0, 1], [0, 0]]); a @ a",
    "print(name in sys.modules, 'csgraph' in dir(s), 'csgraph' in s.__all__, 'linalg' in s.__all__)",
    "print(s.csgraph.connected_components(a)[0], name in sys.modules, s.csgraph is sys.modules[name])",
    "from scipy.sparse import *",
    "print(csgraph is s.csgraph, csr_array is s.csr_array)",
    "try: s.nothing",
    "except AttributeError as e: print(str(e)[:48])",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), ["False True True True", "1 True True", "True True", "module 'scipy.sparse' has no attribute 'nothing'"]);
});
