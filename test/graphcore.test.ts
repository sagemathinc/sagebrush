// sagebrush.graphcore: operations on graphs given by arrays (lib/sagebrush/graphcore.py, engine/algos-graphcore), against their definitions
// by adjacency matrices, on random small graphs with loops and parallel edges made here.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(__dirname, "../src/cli.js");

function run(program: string, ...options: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "graphcore-"));
  try {
    writeFileSync(join(dir, "p.py"), program);
    const r = spawnSync(process.execPath, [CLI, ...options, join(dir, "p.py")], { encoding: "utf8", timeout: 240000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout.trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("graphcore: every operation is what its matrix says, loops and parallel edges too", () => {
  assert.equal(run(`
import random
import numpy as np
from sagebrush import graphcore as gc

def matrix(g):
    A = np.zeros((g.n, g.n), dtype=int)
    for u, v in g.edges.tolist():
        A[u, v] += 1
        if u != v and not g.directed:
            A[v, u] += 1
    return A

R, bad = random.Random(5), []
def check(name, g, M):
    if not np.array_equal(matrix(g), M):
        bad.append((name, t))
def graph(n, most, directed):
    return gc.EdgeList(n, [[R.randrange(n), R.randrange(n)] for _ in range(R.randint(0, most))] if n else [], directed)

for t in range(120):
    d, n, k = t % 2 == 1, R.randint(0, 6), R.randint(0, 5)
    g, h = graph(n, 9, d), graph(k, 6, d)
    A, B, one, two = matrix(g), matrix(h), np.eye(n, dtype=int), np.eye(k, dtype=int)
    check("complement", gc.complement(g), ((A == 0) & (one == 0)).astype(int))
    E = g.edges.tolist()
    L = [[int(a[1] == b[0] if d else i != j and bool(set(a) & set(b))) for j, b in enumerate(E)] for i, a in enumerate(E)]
    check("line graph", gc.line_graph(g), np.array(L, dtype=int).reshape(len(E), len(E)))
    cartesian, tensor = np.kron(A, two) + np.kron(one, B), np.kron(A, B)
    lexicographic = np.kron(A, np.ones((k, k), dtype=int)) + np.kron(one, B)
    for kind, M in [("cartesian", cartesian), ("tensor", tensor), ("strong", cartesian + tensor), ("lexicographic", lexicographic)]:
        check(kind, gc.product(g, h, kind), M.reshape(n * k, n * k))
    J = np.ones((n + k, n + k), dtype=int)
    J[:n, :n], J[n:, n:] = A, B
    check("join", gc.join(g, h), J)
    J[:n, n:] = 0
    J[n:, :n] = 0
    check("union", gc.disjoint_union(g, h), J)
    v = R.sample(range(n), R.randint(0, n))
    s, ids = gc.induced_subgraph(g, v)
    check("subgraph", s, A[v][:, v] if v else np.zeros((0, 0), dtype=int))
    if ids.tolist() != [i for i, (a, b) in enumerate(E) if a in v and b in v]:
        bad.append(("ids", t))
    q = R.sample(range(n), n)
    if n and not np.array_equal(matrix(gc.permute(g, q))[q][:, q], A):
        bad.append(("permute", t))
print(bad)
`), "[]");
});

test("graphcore: the order of the edges, weights, and what is refused, in words", () => {
  assert.equal(run(`
from fractions import Fraction
import numpy as np
from sagebrush import graphcore as gc
g = gc.EdgeList(3, [[1, 0], [1, 2]], weights=[2, 5])
h = gc.EdgeList(2, [[0, 1]])
print(g, g.edges.tolist())
print(gc.join(g, h).edges.tolist())
print(gc.join(g, h).weights.tolist(), gc.disjoint_union(h, g).weights.tolist(), gc.disjoint_union(h, h).weights)
s, ids = gc.induced_subgraph(g, [2, 1])
print(s.edges.tolist(), s.weights.tolist(), ids.tolist())
print(gc.permute(g, [2, 0, 1]).edges.tolist(), gc.permute(g, [2, 0, 1]).weights.tolist())
square = gc.EdgeList(4, [[0, 1], [1, 2], [2, 3], [3, 0]])
print(gc.complement(square).edges.tolist(), gc.product(square, square).n)
D = gc.EdgeList(2, [[1, 0]], directed=True)
def weighted(w):
    return gc.EdgeList(2, [[0, 1]], weights=w).weights.tolist()
print(len(gc.EdgeList(3, []).edges), len(gc.EdgeList(3, np.zeros((0, 2))).edges), gc.EdgeList(3, [], weights=[]).weights.tolist())
print(weighted([2 ** 53]), weighted([2 ** 54]), weighted(np.array([7])), weighted([Fraction(1, 4)]), weighted(np.array([0.5], dtype=np.float32)), weighted([True]))
for f in (lambda: gc.EdgeList(2, [[0, 2]]), lambda: gc.EdgeList(2, [[2 ** 40, 1]]), lambda: gc.EdgeList(2, [[0.5, 1]]), lambda: gc.EdgeList(2, [0, 1]),
          lambda: gc.EdgeList(2, [[0, 1]], weights=[1, 2]), lambda: gc.induced_subgraph(g, [1, 1]), lambda: gc.induced_subgraph(g, [-1]),
          lambda: gc.permute(g, [0, 0, 1]), lambda: gc.join(g, D), lambda: gc.product(g, h, "x"), lambda: gc.line_graph([1]),
          lambda: gc.product(gc.EdgeList(70000), gc.EdgeList(70000)),
          lambda: gc.EdgeList(3, [[], []]), lambda: gc.EdgeList(3, np.zeros((0, 3), dtype=int)), lambda: gc.induced_subgraph(g, [[], []]),
          lambda: weighted([2 ** 53 + 1]), lambda: weighted([10 ** 400]),
          lambda: weighted([2 + 1j]), lambda: weighted(np.array([2 + 1j])), lambda: weighted([np.complex128(2)]), lambda: weighted(["2"]),
          lambda: weighted([None]), lambda: gc.EdgeList(2, [[0, 1], [0, 1]], weights=[2 ** 53 + 1, 1.0])):
    try:
        print("answered", f())
    except Exception as e:
        print(type(e).__name__ + ":", e)
`), `Undirected graph with 3 vertices and 2 edges [[0, 1], [1, 2]]
[[0, 1], [1, 2], [3, 4], [0, 3], [0, 4], [1, 3], [1, 4], [2, 3], [2, 4]]
[2.0, 5.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0] [1.0, 2.0, 5.0] None
[[0, 1]] [5.0] [1]
[[0, 2], [0, 1]] [2.0, 5.0]
[[0, 2], [1, 3]] 16
0 0 []
[9007199254740992.0] [1.8014398509481984e+16] [7.0] [0.25] [0.5] [1.0]
ValueError: a vertex is not one of 0, ..., n - 1
ValueError: a vertex is not one of 0, ..., n - 1
TypeError: the ends of the edges must be whole numbers
ValueError: the edges must be rows [u, v]
ValueError: there must be one weight for each edge
ValueError: a vertex is given twice
ValueError: a vertex is not one of 0, ..., n - 1
ValueError: the new names must be 0, ..., n - 1, each once
ValueError: one graph is directed and the other is not
ValueError: the kind must be 'cartesian', 'tensor', 'strong' or 'lexicographic'
TypeError: a graph is needed, like EdgeList(3, [[0, 1], [1, 2]])
OverflowError: the result would have more than 2^31 - 1 vertices
ValueError: the edges must be rows [u, v]
ValueError: the edges must be rows [u, v]
ValueError: the vertices must be one list of numbers
ValueError: a weight is kept as float64, which can't hold the integer 9007199254740993 exactly
ValueError: a weight is kept as float64, which can't hold the integer given exactly
TypeError: the weights must be real numbers
TypeError: the weights must be real numbers
TypeError: the weights must be real numbers
TypeError: the weights must be real numbers
TypeError: the weights must be real numbers
ValueError: a weight is kept as float64, which can't hold the integer 9007199254740993 exactly`);
});

// The expected values are known facts: the complement of the line graph of K5 is the Petersen graph, whose matrix has A^2 + A = 2 I + J; the
// product of four edges is the cube of dimension 4, with the eigenvalues 4 - 2 i, binomial(4, i) times; K4 x K4 is strongly regular (16, 6, 2, 2).
test("graphcore: graphs that everybody knows, and what a graph shows of itself", () => {
  assert.equal(run(`
from itertools import combinations
import numpy as np
from sagebrush import graphcore as gc

def matrix(g):
    A = np.zeros((g.n, g.n), dtype=int)
    for u, v in g.edges.tolist():
        A[u, v] = A[v, u] = 1
    return A
def K(n):
    return gc.EdgeList(n, list(combinations(range(n), 2)))
def same(A, B):
    return np.array_equal(A, B)

petersen = gc.complement(gc.line_graph(K(5)))
P = matrix(petersen)
print(petersen, same(P @ P + P, 2 * np.eye(10, dtype=int) + 1))
cube = K(2)
for _ in range(3):
    cube = gc.product(cube, K(2))
values = np.round(np.linalg.eigvalsh(matrix(cube)), 6).tolist()
print(cube, [values.count(x) for x in (4, 2, 0, -2, -4)])
R, one = matrix(gc.product(K(4), K(4))), np.eye(16, dtype=int)
print(same(R @ R, 6 * one + 2 * R + 2 * (1 - one - R)))
print(same(matrix(gc.join(K(3), K(4))), matrix(K(7))), same(matrix(gc.product(K(2), K(3), "strong")), matrix(K(6))))

# a directed triangle: its line graph is one too, and its complement goes the other way round
t = gc.EdgeList(3, [[0, 1], [1, 2], [2, 0]], directed=True, weights=[1, 2, 3])
print(t, gc.line_graph(t), gc.line_graph(t).edges.tolist(), gc.complement(t).edges.tolist())
# weights stay with the edges, or there are none
print([x.weights is None for x in (gc.complement(t), gc.line_graph(t), gc.product(t, t), gc.EdgeList(2, [[0, 1]]))], gc.permute(t, [1, 2, 0]).weights.tolist())
# whatever comes back can be used further: numbers beyond 32 bits don't wrap
print([x.edges.dtype.name for x in (t, gc.complement(t), gc.join(t, t), gc.disjoint_union(t, t))], gc.induced_subgraph(t, [2, 0])[1].dtype.name)
most = 2 ** 31 - 1
far = gc.disjoint_union(gc.EdgeList(most - 3), gc.complement(gc.EdgeList(3)))
print(far.n, far.edges.tolist())
# directed is a yes or no, and a graph keeps its own copy of the arrays and gives none away
e, w = np.array([[0, 1], [1, 2]]), np.array([1.0, 2.0])
g = gc.EdgeList(3, e, 1, w)
e[0, 0], w[0] = 2, 9
for r in (gc.permute(g, [0, 1, 2]), gc.induced_subgraph(g, [0, 1, 2])[0], gc.disjoint_union(g, gc.EdgeList(0, directed=True))):
    r.edges[0], r.weights[0] = [2, 2], 7
print(g.directed, g.edges.tolist(), g.weights.tolist(), gc.EdgeList(2, weights=np.zeros(0, dtype=np.float32)).weights.dtype.name)
`), `Undirected graph with 10 vertices and 15 edges True
Undirected graph with 16 vertices and 32 edges [1, 4, 6, 4, 1]
True
True True
Directed graph with 3 vertices and 3 edges Directed graph with 3 vertices and 3 edges [[0, 1], [1, 2], [2, 0]] [[0, 2], [1, 0], [2, 1]]
[True, True, True, True] [1.0, 2.0, 3.0]
['int64', 'int64', 'int64', 'int64'] int64
2147483647 [[2147483644, 2147483645], [2147483644, 2147483646], [2147483645, 2147483646]]
True [[0, 1], [1, 2]] [1.0, 2.0] float64`);
});

test("graphcore: refusals at the limits, and Sage mode's numbers", () => {
  assert.equal(run(`
import numpy as np
from sagebrush import graphcore as gc
most = 2 ** 31 - 1
g = gc.EdgeList(3, [[0, 1], [1, 2]])
print(gc.EdgeList(most), gc.EdgeList(most, [[most - 1, 0]]).edges.tolist())
for f in (lambda: gc.EdgeList(-1), lambda: gc.EdgeList(most + 1), lambda: gc.EdgeList(2.0), lambda: gc.EdgeList(3, [[-1, 0]]), lambda: gc.EdgeList(3, [[0, -1]]),
          lambda: gc.EdgeList(3, [[False, True]]), lambda: gc.EdgeList(3, np.array([[2 ** 40, 1]], dtype=np.uint64)),
          lambda: gc.permute(g, [0, 1]), lambda: gc.permute(g, [0, 1, 3]), lambda: gc.permute(g, [0, 1, -1]), lambda: gc.induced_subgraph(g, [3]),
          lambda: gc.induced_subgraph(g, [True, False, True]), lambda: gc.complement(gc.EdgeList(70000)), lambda: gc.join(gc.EdgeList(50000), gc.EdgeList(50000)),
          lambda: gc.disjoint_union(gc.EdgeList(most), gc.EdgeList(1))):
    try:
        print("answered", f())
    except Exception as e:
        print(type(e).__name__ + ":", e)
`), `Undirected graph with 2147483647 vertices and 0 edges [[0, 2147483646]]
ValueError: the number of vertices must be from 0 to 2^31 - 1
ValueError: the number of vertices must be from 0 to 2^31 - 1
TypeError: 'float' object cannot be interpreted as an integer
ValueError: a vertex is not one of 0, ..., n - 1
ValueError: a vertex is not one of 0, ..., n - 1
TypeError: the ends of the edges must be whole numbers
ValueError: a vertex is not one of 0, ..., n - 1
ValueError: the new names must be 0, ..., n - 1, each once
ValueError: a vertex is not one of 0, ..., n - 1
ValueError: a vertex is not one of 0, ..., n - 1
ValueError: a vertex is not one of 0, ..., n - 1
TypeError: the vertices must be whole numbers
OverflowError: the result would have more than 2^31 - 1 edges
OverflowError: the result would have more than 2^31 - 1 edges
OverflowError: the result would have more than 2^31 - 1 vertices or edges`);
  assert.equal(run(`
from sagebrush import graphcore as gc
square = gc.EdgeList(4, [[0, 1], [1, 2], [2, 3], [3, 0]], weights=[1/4, 2^60, 3, 1.5])
print(square, square.weights.tolist())
print(gc.complement(square).edges.tolist(), gc.permute(square, [3, 2, 1, 0]).edges.tolist(), gc.permute(square, [0..3]).edges.tolist())
print(gc.product(square, square, "strong"), gc.induced_subgraph(square, [0, 1, 2])[1].tolist())
print(gc.EdgeList(3, matrix([[0, 1], [1, 2]])).edges.tolist(), gc.EdgeList(3, [[0, 1], [1, 2]], weights=vector([1, 2])).weights.tolist())
for f in (lambda: gc.EdgeList(2, [[0, 1/2]]), lambda: gc.EdgeList(2, [[0, 1]], weights=[I]), lambda: gc.EdgeList(2, [[0, 1]], weights=[2^60 + 1])):
    try:
        print("answered", f())
    except Exception as e:
        print(type(e).__name__ + ":", e)
`, "--sage"), `Undirected graph with 4 vertices and 4 edges [0.25, 1.152921504606847e+18, 3.0, 1.5]
[[0, 2], [1, 3]] [[2, 3], [1, 2], [0, 1], [0, 3]] [[0, 1], [1, 2], [2, 3], [0, 3]]
Undirected graph with 16 vertices and 64 edges [0, 1]
[[0, 1], [1, 2]] [1.0, 2.0]
TypeError: the ends of the edges must be whole numbers
TypeError: the weights must be real numbers
ValueError: a weight is kept as float64, which can't hold the integer 1152921504606846977 exactly`);
});

// (a module's memory stays as large as a call has made it, so only a process's first call shows whether that call asks for enough)
test("graphcore: large results in the first call of a process, over many sizes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "graphcore-"));
  try {
    writeFileSync(join(dir, "p.py"), `
import sys
import numpy as np
from sagebrush import graphcore as gc
name, n, m, directed = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4] == "d"
e = np.random.default_rng(n + m).integers(0, n, (m, 2))
g = gc.EdgeList(n, e, directed)
if name == "complement":
    A = np.zeros((n, n), dtype=bool)
    A[e[:, 0], e[:, 1]] = True
    if not directed:
        A |= A.T
    A = ~A
    np.fill_diagonal(A, False)
    r = gc.complement(g).edges
    B = np.zeros((n, n), dtype=bool)
    B[r[:, 0], r[:, 1]] = True
    ok = len(r) == B.sum() and np.array_equal(A, B if directed else B | B.T)
elif name == "line":
    a = np.bincount(e[:, 0], minlength=n)
    b = np.bincount(e[:, 1], minlength=n)
    ok = len(gc.line_graph(g).edges) == int((a * b).sum())     # (directed only)
else:
    ok = len(gc.join(g, g).edges) == 2 * m + n * n * (1 + directed)
print("right" if ok else "WRONG")
`);
    const jobs: string[][] = [];
    for (const [n, m] of [[300, 9000], [700, 14000], [1100, 44000], [1500, 120000], [1500, 30000], [1900, 76000], [2200, 11000], [2500, 100000], [2500, 200000]])
      for (const d of ["u", "d"]) jobs.push(["complement", String(n), String(m), d]);
    jobs.push(["line", "3000", "60000", "d"], ["line", "1000", "40000", "d"], ["join", "900", "50000", "u"], ["join", "1300", "20000", "d"]);
    const bad: string[] = [];
    const worker = async () => {
      for (let job = jobs.pop(); job; job = jobs.pop()) {
        const args = job;
        const got = await new Promise<string>((done) => {
          const p = spawn(process.execPath, [CLI, join(dir, "p.py"), ...args], { timeout: 120000 });
          let text = "";
          p.stdout.on("data", (x) => (text += x));
          p.stderr.on("data", (x) => (text += x));
          p.on("close", () => done(text.trim()));
        });
        if (got !== "right") bad.push(args.join(" ") + ": " + got.slice(-300));
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    assert.deepEqual(bad, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
