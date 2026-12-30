// sagebrush.simplicial (lib/sagebrush/simplicial.py, engine/algos-simplicial) and Sage's simplicial complexes on it
// (lib/_sage_simplicial.py), against a slow second way from the definitions and against theorems.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(__dirname, "../src/cli.js");

function run(name: string, program: string): string {
  const dir = mkdtempSync(join(tmpdir(), "simplicial-"));
  try {
    writeFileSync(join(dir, name), program);
    const r = spawnSync(process.execPath, [CLI, ...(name.endsWith(".sage") ? ["--sage"] : []), join(dir, name)], { encoding: "utf8", timeout: 240000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout.trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// All faces by dimension; the boundary matrix by columns; the diagonal of its Smith form by plain integer steps (or the rank modulo p).
const SLOW = `
import random
from itertools import combinations
from math import comb
from sagebrush import simplicial as sx
def closure(F):
    faces = {}
    for f in F:
        for k in range(len(f) + 1): faces.setdefault(k - 1, set()).update(combinations(f, k))
    return {d: sorted(s) for d, s in faces.items()}
def matrix(C, d, reduced):
    cols = C.get(d, []); rows = C.get(d - 1, []) if d > 0 or reduced else []
    at = {r: i for i, r in enumerate(rows)}
    return len(rows), [{at[c[:i] + c[i+1:]]: (-1) ** i for i in range(len(c))} if rows else {} for c in cols]
def smith(cols, p):
    """The diagonal of the Smith form by integer row and column steps; p: rank modulo p."""
    M = [{r: (x % p if p else x) for r, x in c.items()} for c in cols]; M = [{r: x for r, x in c.items() if x} for c in M]; D = []
    M = [c for c in M if c]
    while M:
        x, j, r = min((abs(x), j, r) for j, c in enumerate(M) for r, x in c.items())
        c = M[j]; piv = c[r]; clean = True
        for k, e in enumerate(M):
            if k != j and r in e:
                q = e[r] * pow(piv, -1, p) % p if p else e[r] // piv
                for rr, x in c.items():
                    v = e.get(rr, 0) - q * x
                    if p: v %= p
                    if v: e[rr] = v
                    else: e.pop(rr, None)
                clean &= r not in e
        if clean and not p:
            for rr in [rr for rr in c if rr != r]:
                q = c[rr] // piv; v = c[rr] - q * piv   # row rr minus q times row r, which is only in c now
                if v: c[rr] = v
                else: del c[rr]
            clean = len(c) == 1
        if clean: D.append(1 if p else abs(piv)); M.pop(j)
        M = [c for c in M if c]
    from math import gcd
    for i in range(len(D)):
        for j in range(i + 1, len(D)):
            g = gcd(D[i], D[j]); D[i], D[j] = g, D[i] * D[j] // g
    return D
def maximal(S):
    S = sorted({frozenset(s) for s in S}, key=len, reverse=True); out = []
    for s in S:
        if not any(s <= t for t in out): out.append(s)
    return sorted(tuple(sorted(s)) for s in out)
def groups(F, p, reduced):
    C = closure(F); top = max(C, default=-2)
    D = {d: smith(matrix(C, d, reduced)[1], p) for d in range(-1, top + 2)}
    return [(len(C.get(d, [])) - len(D[d]) - len(D[d + 1]), [x for x in D[d + 1] if x > 1] if not p else []) for d in range(-1 if reduced else 0, top + 1)]
`;

test("simplicial complexes: faces, boundaries, homology and products are those of the definitions", () => {
  assert.equal(run("p.py", SLOW + `
R, bad, torsion = random.Random(11), [], 0
def some():
    n = R.randint(0, 7)
    F = [tuple(R.sample(range(n), R.randint(0, min(n, 4)))) for _ in range(R.randint(0, 14))]
    # (now and then a surface with torsion: random triangles seldom have any)
    return F + ([(0, 1 + i, 1 + (i + 1) % 5) for i in range(5)] + [(1 + i, 1 + (i + 1) % 5, 1 + (i + 3) % 5) for i in range(5)] if R.random() < 0.2 else [])
for t in range(150):
    F = some(); C = closure([tuple(sorted(f)) for f in F]); top = max(C, default=-1)
    same = sorted(sx.facets(F)) == maximal(F) and all(sx.faces(F, d) == C.get(d, []) for d in range(-2, top + 2))
    same &= sx.f_vector(F) == [len(C[d]) for d in range(-1, top + 1) if d in C]
    for d in range(-1, top + 2):
        rows, cols = matrix(C, d, True)
        same &= sx.boundary_matrix(F, d, True) == (rows, len(cols), {(r, c): x for c, col in enumerate(cols) for r, x in col.items()})
    for p in (0, 2, 3, 2 ** 61 - 1):
        for reduced in (False, True):
            want = groups([tuple(sorted(f)) for f in F], p, reduced)
            torsion += any(g[1] for g in want)
            same &= sx.homology(F, p, reduced) == want
    if not same:
        bad.append(F)
print(bad, torsion > 20)
for t in range(25):
    F, G = [[f for f in some() if len(f) < 4][:4] for _ in "FG"]
    P = sx.product(F, G)
    # Kuenneth over a field, and the vertices
    for p in (2, 5):
        a, b, c = ([g[0] for g in sx.homology(K, p)] for K in (F, G, P))
        want = [sum(a[i] * b[n - i] for i in range(n + 1) if i < len(a) and n - i < len(b)) for n in range(len(a) + len(b) - 1)] if a and b else []
        if c != want:
            print("product", F, G, p, c, want)
    k, left = sx.collapse(F), sorted(maximal(F))
    if sx.homology(k[0], reduced=True) + [(0, [])] * 9 != (sx.homology(F, reduced=True) + [(0, [])] * 9)[:len(sx.homology(k[0], reduced=True)) + 9]:
        print("collapse", F)
`), "[] True");
});

test("simplicial complexes: known homology, names of vertices, and what is refused, in words", () => {
  assert.equal(run("p.py", `
from sagebrush import simplicial as sx
from itertools import combinations
# spheres; a circle wound 30 times round another one, filled; many points
print(all(sx.homology(list(combinations(range(n + 2), n + 1))) == ([(2, [])] if n == 0 else [(1, [])] + [(0, [])] * (n - 1) + [(1, [])]) for n in range(9)))
q = 30
disc = [t for i in range(3 * q) for t in ((i % 3, (i + 1) % 3, ("a", i)), ((i + 1) % 3, ("a", i), ("a", (i + 1) % (3 * q))), (("a", i), ("a", (i + 1) % (3 * q)), "m"))]
print(sx.homology(disc), sx.homology(disc, p=5), sx.homology(disc, p=7), sx.euler_characteristic(disc))
print(sx.homology([[i] for i in range(100000)]), sx.f_vector([range(16)]) == [1] + [__import__("math").comb(16, k) for k in range(1, 17)])
print(sx.facets([["b", "a"], ["a"], [3, "a"]]), sx.homology([]), sx.homology([], reduced=True), sx.homology([[]], reduced=True), sx.f_vector([]), sx.f_vector([[]]))
print(sx.boundary_matrix([[0, 1, 2]], 2), sx.boundary_matrix([[0, 1, 2]], 5), sx.collapse([[1, 2], [2, 3]])[0])
for f in (lambda: sx.homology([[0, 0]]), lambda: sx.homology([[0, 1]], p=4), lambda: sx.homology([[0, 1]], p=-3), lambda: sx.homology([[0, 1]], p=2 ** 64 + 13),
          lambda: sx.homology([[0, 1]], p=2 ** 64 - 1), lambda: sx.faces([[0, 1]], 0.5)):
    try:
        print("answered", f())
    except Exception as e:
        print(type(e).__name__ + ":", e)
`), `True
[(1, []), (0, [30]), (0, [])] [(1, []), (1, []), (1, [])] [(1, []), (0, []), (0, [])] 1
[(100000, [])] True
[(3, 'a'), ('a', 'b')] [] [] [(1, [])] [] [1]
(3, 1, {(0, 0): 1, (1, 0): -1, (2, 0): 1}) (0, 0, {}) [(2,)]
ValueError: the simplex (0, 0) has a vertex twice
ValueError: p must be a prime number below 2^64
ValueError: p must be 0, for the integers, or a prime number below 2^64
ValueError: p must be 0, for the integers, or a prime number below 2^64
ValueError: p must be a prime number below 2^64
TypeError: 'float' object cannot be interpreted as an integer`);
});

test("simplicial complexes: the first call of a process has the memory it needs, whatever the shape", () => {
  for (const [ask, want] of [
    ["sx.homology([[i, (i + 1) % 60000] for i in range(60000)])", "[(1, []), (1, [])]"],
    ["sx.f_vector([range(18)])[9]", "48620"],
    ["[g[0] for g in sx.homology([t for t in combinations(range(24), 3)])]", "[1, 0, 1771]"],
    ["len(sx.product([[i, i + 1] for i in range(100)], [[i, i + 1] for i in range(100)]))", "20000"],
    ["len(sx.facets([[i, i + 1, i + 2] for i in range(100000)] + [[i] for i in range(100000)]))", "100000"],
    ["len(sx.collapse([[i, i + 1, i + 2] for i in range(30000)])[1])", "60001"],
    ["len(sx.boundary_matrix([[i, i + 1, i + 2] for i in range(30000)], 2)[2])", "90000"],
  ])
    assert.equal(run("p.py", `from itertools import combinations\nfrom sagebrush import simplicial as sx\nprint(${ask})\n`), want, ask);
});

test("simplicial complexes in Sage mode: changes, new complexes, orders, and what is refused, in words", () => {
  assert.equal(run("p.sage", `
from itertools import combinations as some, permutations, product as tuples
def brute(K):
    return {frozenset(s) for f in K.facets() for k in range(len(f) + 1) for s in some(f, k)}
def made(faces):
    return SimplicialComplex([sorted(f, key=str) for f in faces])
set_random_seed(5)
bad = []
for t in range(60):
    n = randint(2, 6)
    K = SimplicialComplex([sample(range(n), randint(1, min(n, 3))) for _ in range(randint(1, 6))])
    V, F = K.vertices(), brute(K)
    s = list(choice(sorted(map(sorted, F))))
    ok = sum(K.f_vector()) == len(F) and {frozenset(f) for f in K.face_iterator()} == F
    ok = ok and brute(K.link(s)) == {f for f in F if not f & set(s) and f | set(s) in F}
    ok = ok and brute(K.star(s)) == {f for f in F if f | set(s) in F}
    if s:
        L = copy(K); L.remove_face(s); ok = ok and brute(L) == {f for f in F if not f >= set(s)}
        ok = ok and K.stellar_subdivision(s).homology() == K.homology()
    non = {frozenset(x) for k in range(len(V) + 1) for x in some(V, k)} - F
    ok = ok and {frozenset(x) for x in K.minimal_nonfaces()} == {x for x in non if not any(y < x for y in non)}
    ok = ok and brute(K.alexander_dual()) == ({frozenset(V) - x for x in non} or {frozenset()})
    ok = ok and K.barycentric_subdivision().homology() == K.homology() and K.cone().is_acyclic()
    H, S = K.homology(), K.join(SimplicialComplex([[0], [1]])).homology()
    ok = ok and all(S[d + 1] == H[d] for d in H) and K.suspension().homology() == S
    # the pair (K, L): its Euler characteristic, and universal coefficients
    L = K.n_skeleton(1).generated_subcomplex(V[:3]); P = K.homology(subcomplex=L)
    ok = ok and sum((-1)^d * P[d].invariants().count(0) for d in P) == K.euler_characteristic() - L.euler_characteristic()
    ok = ok and all(K.cohomology(d, GF(2)).dimension() == K.homology(d, GF(2)).dimension() for d in H)
    shuffled = {v: 'v%s' % w for v, w in zip(V, sample(V, len(V)))}
    M = SimplicialComplex([[shuffled[v] for v in f] for f in K.facets()])
    yes, names = K.is_isomorphic(M, certificate=True)
    ok = ok and yes and {frozenset(names[v] for v in f) for f in K.facets()} == {frozenset(f) for f in M.facets()}
    ok = ok and K.automorphism_group().order() == sum({frozenset(dict(zip(V, p))[v] for v in f) for f in F} == F for p in permutations(V))
    # shelling and colours, by trying everything
    facets = list(K.facets())
    if len(facets) < 6:
        shells = [p for p in permutations(facets) if K.is_shelling_order(p)]
        ok = ok and K.is_shellable() == bool(shells) and (not shells or K.is_shelling_order(K.is_shellable(True)))
        ok = ok and (not shells or K.is_partitionable())
    if K.is_partitionable():
        parts = K.is_partitionable(certificate=True)
        ok = ok and all(sum(set(a) <= f <= set(b) for a, b, c in parts) == 1 for f in F) and len(parts) == len(facets)
    d = K.dimension() + 1
    ok = ok and K.is_balanced() == any(all(len({c[V.index(v)] for v in f}) == len(f) for f in F) for c in tuples(range(d), repeat=len(V)))
    if not ok:
        bad.append(K)
print(bad)
S = simplicial_complexes
print([S.SurfaceOfGenus(g, False).homology(1) for g in (1, 2, 3)], S.KleinBottle().is_isomorphic(S.SurfaceOfGenus(2, orientable=False)), S.KleinBottle().is_pseudomanifold())
print(S.MatchingComplex(8).homology(2), S.ChessboardComplex(2, 3).f_vector(), S.NotIConnectedGraphs(5, 3).homology(6), S.SumComplex(16, [3, 6, 8]).homology())
print(S.FareyMap(7).euler_characteristic(), S.FareyMap(7).is_pseudomanifold(), S.FareyMap(7).automorphism_group().order(), S.RealProjectiveSpace(4).homology())
print(S.Sphere(1).product(S.RealProjectivePlane()).homology(), S.Torus().homology(2, QQ), S.Torus().homology([1, 3]), S.Torus().homology(7))
K = SimplicialComplex([[1, 2], [2, 3]], immutable=True)
print({K: 1}[SimplicialComplex([[3, 2], [1, 2], [1]], immutable=True)], K == copy(K), K * SimplicialComplex([['a']]) == K.join(SimplicialComplex([['a']])))
# (how a complex and a group are written: every line is what Sage prints for the same input)
from sage.homology.homology_group import HomologyGroup
for F in ([[i, i + 1] for i in range(6)], [[i, i + 1] for i in range(7)], [[i] for i in range(8)], [[i] for i in range(7)] + [[17]], [[0, 10^23]], [[0, 10^24]], [list(range(9))], [list(range(10))]):
    print(SimplicialComplex(F))
print([HomologyGroup(n, ZZ, [2]*n) for n in (4, 5)], HomologyGroup(7, ZZ, [0,0,0,0,0,2,4]), HomologyGroup(6, ZZ, [0]+[3]*4+[6]), HomologyGroup(7, ZZ, [0]+[3]*5+[6]))
T = S.Torus()
for f in (lambda: K.add_face([1]), lambda: hash(copy(K)), lambda: SimplicialComplex([[1, 1]]), lambda: K.link([1, 3]), lambda: SimplicialComplex([[1], ['1']]).cone(),
          lambda: T.homology(generators=True), lambda: T.fundamental_group(), lambda: T.homology(base_ring=Zmod(4)), lambda: T.homology(subcomplex=S.Sphere(2)), lambda: S.K3Surface(),
          lambda: SimplicialComplex().connected_component(), lambda: T.connected_sum(K), lambda: S.SurfaceOfGenus(0, orientable=False)):
    try:
        print("answered", f())
    except Exception as e:
        print(type(e).__name__ + ":", e)
`), `[]
[C2, Z x C2, Z x Z x C2] False True
Z^132 [1, 6, 6] Z^6 {0: 0, 1: C7 x C7 x C7 x C119, 2: 0}
-4 True 336 {0: 0, 1: C2, 2: 0, 3: C2, 4: 0}
{0: 0, 1: Z x C2, 2: C2, 3: 0} Vector space of dimension 1 over Rational Field {1: Z x Z, 2: Z, 3: 0} 0
1 True True
Simplicial complex with vertex set (0, 1, 2, 3, 4, 5, 6) and facets {(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 6)}
Simplicial complex with vertex set (0, 1, 2, 3, 4, 5, 6, 7) and 7 facets
Simplicial complex with vertex set (0, 1, 2, 3, 4, 5, 6, 7) and facets {(0,), (1,), (2,), (3,), (4,), (5,), (6,), (7,)}
Simplicial complex with vertex set (0, 1, 2, 3, 4, 5, 6, 17) and 8 facets
Simplicial complex with vertex set (0, 100000000000000000000000) and facets {(0, 100000000000000000000000)}
Simplicial complex with 2 vertices and facets {(0, 1000000000000000000000000)}
Simplicial complex with vertex set (0, 1, 2, 3, 4, 5, 6, 7, 8) and facets {(0, 1, 2, 3, 4, 5, 6, 7, 8)}
Simplicial complex with 10 vertices and facets {(0, 1, 2, 3, 4, 5, 6, 7, 8, 9)}
[C2 x C2 x C2 x C2, C2^5] Z^5 x C2 x C4 Z x C3 x C3 x C3 x C3 x C6 Z x C3^5 x C6
ValueError: this simplicial complex is not mutable
ValueError: this simplicial complex must be immutable; call set_immutable()
ValueError: the simplex (1, 1) has a vertex twice
ValueError: this simplex is not in this simplicial complex
ValueError: two vertices would both get the name 'L1'; use rename_vertices=False
NotImplementedError: generators of homology groups are not supported yet
NotImplementedError: the fundamental group of a simplicial complex is not supported yet
NotImplementedError: homology is computed over the integers or a field, not over Ring of integers modulo 4
ValueError: the subcomplex is not a subcomplex
NotImplementedError: simplicial_complexes.K3Surface is not supported yet
ValueError: the empty simplicial complex has no connected components
ValueError: complexes are not pure of the same dimension
ValueError: no such surface`);
});
