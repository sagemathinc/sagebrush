import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// The order of the rows of a polyhedron (design/sage-deviations.md): the side that was given keeps the order Sage 10.10
// gives it, the computed side is sorted and depends only on the polyhedron.

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => {
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.stderr, "");
  return r.stdout;
};

// P is written again from its own rows: shuffled, scaled by positive numbers, with redundant rows; by its vertices, rays
// and lines, and by its inequalities and equations.
const WAYS = `import random
random.seed(1); count = {}
def check(name, ok, *data):
    count[name] = count.get(name, 0) + 1
    if not ok: print('WRONG', name, *data)
def scaled(rows, c): return [[x * y for y in r] for r in rows for x in [c()]]
def mixed(rows): random.shuffle(rows); return rows
for t in range(40):
    d = 1 + t % 4; den = [1] if RING is ZZ else [1, 1, 2, 4]
    v = lambda: [QQ(random.randint(-4, 4)) / random.choice(den) for _ in range(d)]
    c = lambda: QQ(random.randint(1, 5)) / (1 if RING is ZZ else random.choice([1, 2, 3]))
    rows = lambda k: [r for r in [v() for _ in range(k)] if any(r)]
    P = Polyhedron(vertices=[v() for _ in range(random.randint(1, 7))], rays=rows(random.choice([0, 0, 1, 2])), lines=rows(0 if RING is ZZ else random.choice([0, 0, 1])), base_ring=RING)
    V, R, L, I, E = P.vertices_list(), P.rays_list(), P.lines_list(), P.inequalities_list(), P.equations_list()
    H = set(); G = set()
    for k in range(3):
        mid = [] if RING is ZZ else [[(x + y) / 2 for x, y in zip(random.choice(V), random.choice(V))]]
        A = Polyhedron(vertices=mixed(V + [random.choice(V)] + mid), rays=mixed(scaled(R, c)), lines=mixed(scaled(L, lambda: -c())), base_ring=RING)
        B = Polyhedron(ieqs=mixed(scaled(I, c) + [[1] + [0] * d] + ([[x + y for x, y in zip(I[0], random.choice(I))]] if I else [])), eqns=mixed(scaled(E, lambda: -c())), base_ring=QQ if RING is ZZ else RING)
        for X, how in ((A, 'vertices'), (B, 'inequalities')):
            check('equal by ' + how, X == P and P == X and not X != P, V, R, L)
            check('hash by ' + how, hash(X) == hash(P), V, R, L)
        H.add(str(A.Hrepresentation())); G.add(str(B.Vrepresentation()))
    if RING is not RDF:
        check('one computed H list', len(H) == 1, V, R, L)
        check('one computed V list', len(G) == 1, I, E)
print(sorted(count.items()))
`;

for (const ring of ["ZZ", "QQ", "RDF"])
  test(`a polyhedron over ${ring} given in different ways is equal, with one hash` + (ring === "RDF" ? "" : " and one computed list"), () => {
    const lists = ring === "RDF" ? "" : ", ('one computed H list', 40), ('one computed V list', 40)";
    assert.equal(run(WAYS.replace(/RING/g, ring)),
      `[('equal by inequalities', 120), ('equal by vertices', 120), ('hash by inequalities', 120), ('hash by vertices', 120)${lists}]\n`);
  });

test("the computed side is sorted, equations first; the given side keeps its order", () => {
  assert.equal(run(`P = Polyhedron(vertices=[[0, 0], [1, 0], [0, 1]])
print(P.Hrepresentation(2), P.inequalities_list(), P.vertices_list())
Q = Polyhedron(ieqs=[(0, 2, 0), (0, 0, 4), (6, -2, -2)])
print(Q.vertices_list(), Q.inequalities_list())
print(Polyhedron(vertices=[[1], [1/2]]).vertices_list(), Polyhedron(ieqs=[[-1, 2], [1, -1]]).vertices_list())
print(Polyhedron(vertices=[[1, 2, 3], [4, 5, 6], [0, 0, 1]]).Hrepresentation())
print(Polyhedron(eqns=[(1, 3, 1, 1, 1), (2, 1, 5, 1, 2)]).lines())
`), `An inequality (1, 0) x + 0 >= 0 [[1, -1, -1], [0, 0, 1], [0, 1, 0]] [[0, 0], [0, 1], [1, 0]]
[[0, 0], [0, 3], [3, 0]] [[3, -1, -1], [0, 1, 0], [0, 0, 1]]
[[1], [1/2]] [[1], [1/2]]
(An equation (0, 1, -1) x + 1 == 0, An inequality (-5, 0, 4) x - 4 >= 0, An inequality (1, 0, -1) x + 2 >= 0, An inequality (2, 0, -1) x + 1 >= 0)
(A line in the direction (0, 1, 3, -4), A line in the direction (1, 0, -5, 2))
`);
});

test("faces and incidence don't depend on row numbers", () => {
  assert.equal(run(`C = polytopes.hypercube(3); D = Polyhedron(vertices=C.vertices_list())
print(C.Hrepresentation() == D.Hrepresentation() or C.inequalities_list() == D.inequalities_list(), C.vertices_list() == D.vertices_list())
print([f.ambient_V_indices() for f in C.faces(2)])
P = Polyhedron(vertices=[[1/2, 0, 0], [0, 1/2, 0]], rays=[[1, 1, 0]], lines=[[0, 0, 1]])
print([[a.is_incident(b) for b in P.Vrepresentation()] for a in P.Vrepresentation()])
`), `True True
[(0, 1, 2, 3), (0, 1, 4, 5), (0, 2, 4, 6), (1, 3, 5, 7), (2, 3, 6, 7), (4, 5, 6, 7)]
[[True, True, True, True], [True, True, True, True], [True, True, True, True], [True, True, True, True]]
`);
});

test("RDF: the size of a body doesn't matter, and rounding that hides the faces is an error", () => {
  assert.equal(run(`from itertools import product
for s in (1e-9, 1.0, 1e9):
    cube = Polyhedron(vertices=[[s * x + 3 * s for x in v] for v in product([-1, 1], repeat=3)], base_ring=RDF)
    print(cube.f_vector(), Polyhedron(vertices=[(0, 0), (s, 0), (0, s)], base_ring=RDF).f_vector())
print(Polyhedron(vertices=[(0, 0), (1, 0), (1, 1e-5)], base_ring=RDF).dim(), Polyhedron(ieqs=[(-1, 1), (0.9999999, -1)], base_ring=RDF).is_empty())
import random; random.seed(800); prism = [[cos(2 * RDF.pi() * k / 7), sin(2 * RDF.pi() * k / 7), z] for k in range(7) for z in (-1, 1)]
print(Polyhedron(vertices=prism, base_ring=RDF).f_vector())
try: print(Polyhedron(vertices=[[float(x) + random.uniform(-1, 1) * 1e-8 for x in v] for v in prism], base_ring=RDF).f_vector())
except ValueError as x: print(x)
`), `(1, 8, 12, 6, 1) (1, 3, 3, 1)
(1, 8, 12, 6, 1) (1, 3, 3, 1)
(1, 8, 12, 6, 1) (1, 3, 3, 1)
2 True
(1, 14, 21, 9, 1)
the faces of this polyhedron can't be told from its rounded coordinates: type more digits, or use base_ring=QQ
`);
});
