import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "../..");
const cli = (...args: string[]) =>
  execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), ...args], { encoding: "utf8", maxBuffer: 1 << 26 });
const rows = (program: string) => cli("--sage", "-c", program).trim().split("\n");

for (const name of ["test_matrix_groups"]) {
  test(`${name}: every line as Sage 10.10`, () => {
    const file = join(root, "sage-tests", name);
    assert.equal(cli("--sage", file + ".sage"), readFileSync(file + ".out", "utf8"));
  });
}

// Recorded in sage-tests/test_matrix_groups.deviations.md: Sage 10.10 answers these
// differently.
test("matrix groups: membership does not depend on the storage of a matrix", () => {
  assert.deepEqual(rows(`
D = diagonal_matrix(GF(11),[1,2]); H = MatrixGroup(D, matrix(GF(11),[[0,1],[1,0]]))
print(D in H, matrix(GF(11),[[1,0],[0,2]]) in H, matrix(GF(11),[[1,0],[0,2]],sparse=True) in H)
M = matrix(GF(3),[[1,1],[0,1]],sparse=True)
print(M in SL(2,3), M in MatrixGroup(M), diagonal_matrix(GF(3),[1,2,2,1]) in Sp(4,3))
print(diagonal_matrix(GF(3),[1,2]) in SL(2,3), diagonal_matrix(GF(3),[1,2,1,2]) in Sp(4,3))
`), ["True True True", "True True True", "False False"]);
});

test("matrix groups against the definitions: closure, element orders, centers", () => {
  assert.deepEqual(rows(`
from collections import Counter
def orders(G):
    return dict(sorted(Counter(int(g.order()) for g in G).items()))
for G in (SL(2,3), SL(2,5), GL(2,3), SL(3,2), Sp(4,2)):
    print(G.order(), orders(G))
for G in (SL(2,3), GL(2,4), SL(2,5), Sp(2,5), GL(1,9), MatrixGroup(GL(2,3).gens())):
    L = list(G); S = set(L)
    assert len(L) == len(S) == G.order() and all(~g in S for g in L) and all(g*h in S for g in L for h in G.gens())
    assert set(x.matrix() for x in G.center()) == set(x.matrix() for x in L if all(x*y == y*x for y in G.gens()))
# Schreier-Sims on the generators alone, against the order formulas.
print(all(MatrixGroup(X(n,q).gens()).order() == X(n,q).order()
          for X in (GL, SL, Sp) for n, q in ((2,2),(2,9),(2,13),(4,2),(4,3),(6,2))))
print(all(MatrixGroup(X(3,q).gens()).order() == X(3,q).order() for X in (GL, SL) for q in (2,3,4,5,7)))
`), [
    "24 {1: 1, 2: 1, 3: 8, 4: 6, 6: 8}",
    "120 {1: 1, 2: 1, 3: 20, 4: 30, 5: 24, 6: 20, 10: 24}",
    "48 {1: 1, 2: 13, 3: 8, 4: 6, 6: 8, 8: 12}",
    "168 {1: 1, 2: 21, 3: 56, 4: 42, 7: 48}",
    "720 {1: 1, 2: 75, 3: 80, 4: 180, 5: 144, 6: 240}",
    "True", "True",
  ]);
});

test("matrix groups too large to list are refused before memory runs out", () => {
  assert.deepEqual(rows(`
for f in (lambda: next(iter(SL(2,10007))), lambda: SL(2,1009).list()):
    try:
        f()
    except MemoryError as e:
        print(type(e).__name__)
print(SL(2,10007).order(), GL(30,7).random_element() in GL(30,7), SL(2,10007).center().order())
`), [
    ...Array(2).fill("SagebrushMemoryError"),
    "1002101460336 True 2",
  ]);
});

test("classical groups made in a long loop are released, and recent ones stay identical", () => {
  assert.deepEqual(rows(`
G = SL(2,3)
for n in range(1, 3000):
    for q in (2, 3, 5):
        y = SL(n,q)
print(y is SL(2999,5), G == SL(2,3), G.gen(0)*SL(2,3).gen(0) == G.gen(0)^2)
`), ["True True True"]);
});

test("isomorphism of abelian and matrix groups", () => {
  assert.deepEqual(rows(`
print(AbelianGroup([6]).is_isomorphic(GL(1,7)), AbelianGroup([2,4]).is_isomorphic(GL(1,9)))
print(AbelianGroup([6]).is_isomorphic(SL(2,2)), AbelianGroup([0]).is_isomorphic(GL(1,7)))
print(AbelianGroup([10^9+6]).is_isomorphic(GL(1,10^9+7)), AbelianGroup([2,5*10^8+3]).is_isomorphic(GL(1,10^9+7)))
D2 = MatrixGroup(matrix(GF(5),[[2,0],[0,1]]), matrix(GF(5),[[1,0],[0,2]]))
print([AbelianGroup(L).is_isomorphic(D2) for L in ([4,4], [2,8], [16], [2,2,4])])
print(AbelianGroup([5]).is_isomorphic(MatrixGroup(matrix(GF(5),[[1,1],[0,1]]))))
print(MatrixGroup(matrix(GF(10^9+7),[[5]])).order())
`), ["True False", "False False", "True True", "[True, False, False, False]", "True", "1000000006"]);
});

test("matrix groups as permutation groups: every element's action and order", () => {
  assert.deepEqual(rows(`
from collections import Counter
def checked(G):
    P = G.as_permutation_group(); n = int(G.degree())
    assert P is G.as_permutation_group()
    # the points again, from the elements themselves: the images of the unit rows' multiples by a basis of the field
    K = G.base_ring(); basis = [K.gen()**i for i in range(K.degree())]
    L = [x.matrix() for x in G]; points = {tuple(b*c for c in A.row(i)) for A in L for i in range(n) for b in basis}
    generators = set()
    for g in G.gens():
        A = g.matrix(); moved = {v: tuple(vector(G.base_ring(), v)*A) for v in points}
        assert set(moved.values()) == points
        generators.add(tuple(sorted(Counter(cycle(moved, v) for v in points).items())))
    assert generators == {tuple(sorted(Counter(cycle({i: h(i) for i in range(1, P.degree()+1)}, i) for i in range(1, P.degree()+1)).items())) for h in P.gens()}
    assert Counter(int(x.order()) for x in G) == Counter(int(x.order()) for x in P)
    return int(P.degree()), int(P.order()), len(points) == P.degree()
def cycle(f, v):
    k, w = 1, f[v]
    while w != v:
        k, w = k+1, f[w]
    return k
for G in (GL(1,2), GL(1,5), GL(2,2), GL(2,3), SL(2,5), GL(3,2), GL(2,4), MatrixGroup(matrix(GF(4),2,[1,1,0,1])), MatrixGroup(matrix(GF(3),[[1,1],[0,1]])), MatrixGroup(matrix(GF(7),2,[1,0,0,3]), matrix(GF(7),2,[2,0,0,1]))):
    print(*checked(G))
print(SL(2,2).as_permutation_group().is_isomorphic(SymmetricGroup(3)), SL(2,3).as_permutation_group().is_isomorphic(SymmetricGroup(4)))
try:
    GL(2,3).as_permutation_group('smaller')
except NotImplementedError as e:
    print(e)
`), ["1 1 True", "4 4 True", "3 6 True", "8 48 True", "24 120 True", "7 168 True", "15 180 True", "6 2 True", "4 3 True", "9 18 True", "True False",
    "as_permutation_group: algorithm must be None, not 'smaller': a smaller number of points is not looked for"]);
});

test("quotients of matrix groups against their cosets", () => {
  assert.deepEqual(rows(`
from collections import Counter
def orders(G, N):
    S, out = {x.matrix() for x in N}, Counter()
    for g in G:
        k, h = 1, g
        while h.matrix() not in S:
            k, h = k+1, h*g
        out[k] += 1
    return {k: v//len(S) for k, v in out.items()}
for G in (GL(2,3), SL(2,5), GL(2,4), Sp(2,3), GL(1,7)):
    for N in (G.center(), G, G.subgroup([]), G.subgroup([g for g in G if g.matrix().det() == 1])):
        Q = G/N
        assert Q.order()*N.order() == G.order() and Counter(int(x.order()) for x in Q) == orders(G, N), (G, N)
    print(G.quotient(G.center()).order(), end=' ')
print()
G = GL(2,3)
print((SL(2,5)/SL(2,5).center()).is_isomorphic(AlternatingGroup(5)), (G/SL(2,3)).order())
for f in (lambda: G/G.subgroup([matrix(GF(3), 2, [1,1,0,1])]), lambda: G/GL(3,3), lambda: SL(2,3)/G, lambda: G.quotient(3)):
    try:
        f()
    except (ValueError, TypeError) as e:
        print(type(e).__name__, ' '.join(str(e).split())[-60:])
`), ["24 60 60 12 1 ", "True 2",
    ...["f General Linear Group of degree 2 over Finite Field of size 3", "f General Linear Group of degree 2 over Finite Field of size 3", "f Special Linear Group of degree 2 over Finite Field of size 3"].map((e) => "ValueError " + e.slice(-60)),
    "TypeError expected a matrix group, not 3"]);
});

test("Sylow subgroups of matrix groups: matrices of the group, closed, of the right order", () => {
  assert.deepEqual(rows(`
for G in (GL(2,3), SL(2,5), GL(2,4), GL(3,2), Sp(4,2), GL(1,9), MatrixGroup(matrix(GF(4), 2, [1,1,0,1]))):
    for p in (2, 3, 5, 7):
        P = G.sylow_subgroup(p); L = [x.matrix() for x in P]; S = set(L)
        assert len(S) == P.order() == p^valuation(G.order(), p) and all(x in G for x in P), (G, p)
        assert all(x*g.matrix() in S for x in L for g in P.gens()), (G, p)
    print(G.sylow_subgroup(2).order(), end=' ')
print()
for p in (4, 1):
    try:
        GL(2,3).sylow_subgroup(p)
    except ValueError as e:
        print(e)
`), ["16 8 4 8 16 8 2 ", "p (=4) must be a prime number", "p (=1) must be a prime number"]);
});

test("matrix groups: structure against the definitions", () => {
  assert.deepEqual(rows(`
from itertools import product
class Table:
    # the multiplication table on the indices of the elements
    def __init__(self, G):
        L = [x.matrix() for x in G]; place = {x: i for i, x in enumerate(L)}
        self.G, self.n, self.one = G, len(L), place[G.one().matrix()]
        self.t = [[place[(x*y)] for y in L] for x in L]
        self.inv = [r.index(self.one) for r in self.t]
        self.gens = [place[g.matrix()] for g in G.gens()]
        self.ord = [self.order(i) for i in range(self.n)]
    def order(self, i):
        k, j = 1, i
        while j != self.one:
            j = self.t[j][i]; k += 1
        return k
    def closure(self, gens):
        seen, todo = {self.one}, [self.one]
        while todo:
            r = self.t[todo.pop()]
            for g in gens:
                if r[g] not in seen:
                    seen.add(r[g]); todo.append(r[g])
        return seen
    def derived(self, H):
        t, v = self.t, self.inv
        return self.closure({t[t[v[x]][v[y]]][t[x][y]] for x in H for y in H})
def isomorphic(A, B):
    if A.n != B.n:
        return False
    a, b = A.gens
    for x, y in product(range(B.n), repeat=2):
        if B.ord[x] != A.ord[a] or B.ord[y] != A.ord[b]:
            continue
        image, todo, good = {A.one: B.one}, [A.one], True
        while todo and good:
            u = todo.pop()
            for s, t in ((a, x), (b, y)):
                v, w = A.t[u][s], B.t[image[u]][t]
                if v not in image:
                    image[v] = w; todo.append(v)
                elif image[v] != w:
                    good = False; break
        if good and len(set(image.values())) == A.n:
            return True
    return False
groups = [Table(G) for G in (GL(2,2), SL(2,2), GL(1,7), SL(2,3), Sp(2,3),
          MatrixGroup(matrix(GF(7),[[2,0],[0,1]]), matrix(GF(7),[[0,1],[1,0]])), MatrixGroup(matrix(GF(5),[[0,1],[-1,0]]), matrix(GF(5),[[2,0],[0,3]])),
          MatrixGroup(matrix(GF(3),[[1,1],[0,1]]), matrix(GF(3),[[2,0],[0,1]])), GL(2,3), SL(2,4), SL(2,5), SL(3,2))]
print(all(A.G.is_isomorphic(B.G) == isomorphic(A, B) for A in groups for B in groups), sum(isomorphic(A, B) for A in groups for B in groups))
for T in groups:
    G, D = T.G, T.derived(range(T.n))
    assert G.exponent() == lcm(T.ord) and G.is_perfect() == (len(D) == T.n) and not G.is_trivial()
    while len(D) > 1 and len(T.derived(D)) < len(D):
        D = T.derived(D)
    assert G.is_solvable() == (len(D) == 1)
    normal = [x for x in range(T.n) if x != T.one and len(T.closure({T.t[T.t[T.inv[y]][x]][y] for y in range(T.n)})) < T.n]
    assert G.is_simple() == (not normal), G
print("done")
`), ["True 20", "done"]);
});

test("matrix groups: answers Sage 10.10 doesn't have, or gives differently", () => {
  assert.deepEqual(rows(`
def show(*rows):
    for f in rows:
        try:
            print(f())
        except Exception as e:
            print(type(e).__name__)
F4 = GF(4,"a"); C = MatrixGroup(matrix(F4,[[1,1],[0,1]])); D = MatrixGroup(matrix(F4,[[F4.gen(),0],[0,1]]))
print(SL(2,4).one() in C, SL(2,2).one() in D, SL(2,2).gen(0) in C, SL(2,2).gen(1) in C)
K = GF(9,"c",modulus=[1,0,1]); L = SL(2,81)
show(lambda: SL(2,K).gen(1) in MatrixGroup(L.gens()), lambda: SL(2,K).gen(0) in MatrixGroup(L.gens()), lambda: SL(2,K).gen(0) in L,
     lambda: L.gen(0)^10 in MatrixGroup(SL(2,9).gens()))
def less(n, q):
    g = GL(n,q).one()
    return g < g
show(lambda: less(2,2^31-1), lambda: less(2,2^31+11), lambda: less(2,2^16), lambda: less(2,2^17), lambda: less(2,3^11), lambda: less(32,4), lambda: less(33,4),
     lambda: less(64,2), lambda: less(65,2), lambda: less(4,2^10), lambda: less(5,2^10))
show(lambda: SL(2,81).is_solvable(), lambda: SL(2,23).exponent(), lambda: SL(2,59).exponent(), lambda: MatrixGroup(SL(2,4).gens()).is_simple(),
     lambda: SL(2,17).is_isomorphic(MatrixGroup(SL(2,17).gens())), lambda: SL(2,17).is_isomorphic(MatrixGroup([SL(2,17).gen(1), SL(2,17).gen(0)])),
     lambda: SL(2,3).is_isomorphic(AbelianGroup([24])), lambda: SL(2,3).is_isomorphic(None))
`), ["True True True False", "True", "NotImplementedError", "True", "True",
    "False", "NotImplementedError", "False", "NotImplementedError", "NotImplementedError", "False", "NotImplementedError",
    "False", "NotImplementedError", "False", "NotImplementedError",
    "False", "6072", "102660", "True", "True", "True", "TypeError", "TypeError"]);
});

test("conjugacy classes of matrix groups are sets: equality across groups, and what is in them", () => {
  assert.deepEqual(rows(`
G = GL(2,3); H = G.subgroup([G.gen(0)]); K = G.subgroup([G.gen(1)])
def equal(p, q): return [(i, j) for i, c in enumerate(p) for j, d in enumerate(q) if c == d]
print([equal(P.conjugacy_classes(), Q.conjugacy_classes()) for P, Q in ((G, H), (H, K), (G, SL(2,3)))])
groups = [G] + [G.subgroup(v) for v in (
    [[[0,1],[2,0]], [[1,1],[1,2]]],  # quaternion
    [[[0,1],[1,0]], [[2,0],[0,1]]],  # monomial
    [[[1,1],[0,1]], [[2,0],[0,1]], [[1,0],[0,2]]],  # upper triangular
    [[[1,1],[0,1]], [[2,0],[0,1]]], [[[1,1],[0,1]], [[2,0],[0,2]]], [[[1,0],[1,1]], [[2,0],[0,1]]])]  # the last one shares a single reflection with others
found = []
for P in groups:
    p = P.conjugacy_classes(); found.append((p, [{x.matrix() for x in P if x in c} for c in p]))
print([P.order() for P in groups], all(equal(p, q) == equal(s, t) for p, s in found for q, t in found))
print([len([1 for i, j in equal(p, q) if p[i].cardinality() > 1]) for a, (p, _) in enumerate(found) for q, _ in found[:a]])
print(sum(c != d and len(s & t) > 0 and len(s) == len(t) for p, S in found for q, T in found for c, s in zip(p, S) for d, t in zip(q, T)) > 0)
c = G.conjugacy_classes()
print([sum(M in d for d in c) for M in (matrix(GF(5),[[1,1],[0,1]]), matrix(RR,[[1,1],[0,1]]), matrix(ZZ,[[1,1],[1,1]]),
    matrix(QQ,[[1,1/3],[0,1]]), matrix(Integers(4),[[1,1],[0,1]]), 0, 1/3, 'a', None, [1], [[1,1],[1]], identity_matrix(3))])
`), ["[[(0, 0)], [(0, 0)], []]", "[48, 8, 8, 12, 6, 6, 6] True", "[0, 0, 1, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]", "True", "[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]"]);
});

test("matrix groups and matrices over other fields: what Sage 10.10 does differently, or not at all", () => {
  assert.deepEqual(rows(`
def show(*rows):
    for f in rows:
        try:
            print(f())
        except Exception as e:
            print(type(e).__name__)
S = SL(2,3); g, h = S.gens(); H, K = S.subgroup([g]), S.subgroup([h]); B = MatrixGroup(S.gens())
print(H.one() == K.one(), H.gen(0) == B.gen(0), H.gen(0) == MatrixGroup(g.matrix()).gen(0))
show(lambda: H.gen(0)*B.gen(0), lambda: vector(ZZ,[1,1])*g, lambda: matrix(ZZ,[[1,1],[0,1]])*g, lambda: Zmod(3)(1)*g)
G = GL(2,GF(9,'b',modulus=[1,0,1])); z = G.gen(0).matrix()[0,0]
print(z, z.multiplicative_order(), G.order() == MatrixGroup(G.gens()).order())
U = GL(2,GF(4)); c = GF(8).gen()
show(lambda: c*U.one(), lambda: GL(2,9).one() + identity_matrix(GF(3),2), lambda: GL(2,9).one() == identity_matrix(GF(3),2))
`), ["True True True", "TypeError", "TypeError", "TypeError", "TypeError", "b + 1 8 True", "TypeError", "TypeError", "False"]);
});
