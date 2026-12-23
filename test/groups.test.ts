import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("permutation groups (engine/group): Sage's API, exact orders, blocks, derived series", () => {
  const out = cli("--sage", "-c", `
G = PermutationGroup(['(1,2,3)(4,5)', '(1,4)'])
print(G, G.order(), G.is_transitive(), G.is_primitive())
g, h = G.gens()
print(g*h, h*g, g^-1, g.order(), g.cycle_type(), g.sign(), g(1))
print(SymmetricGroup(5), AlternatingGroup(5).is_solvable(), SymmetricGroup(4).is_solvable())
print([H.order() for H in SymmetricGroup(4).derived_series()])
M = MathieuGroup(24); print(M, M.transitivity())
print(MathieuGroup(23).order(), MathieuGroup(22).order(), MathieuGroup(12).order(), MathieuGroup(11).order())
D = DihedralGroup(6); print(D.blocks_all(), D.is_primitive(), D.blocks_all(representatives=False)[0])
print('(1,2)' in AlternatingGroup(4), '(1,2,3)' in AlternatingGroup(4), AlternatingGroup(4).is_normal(SymmetricGroup(4)))
print(sorted(MathieuGroup(11).cycle_type_counts().values()))
print(PSL(2, 7).order(), SymmetricGroup(30).order() == factorial(30), SymmetricGroup(6).stabilizer(3).order())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "Permutation Group with generators [(1,2,3)(4,5), (1,4)] 120 True True",
    "(1,2,3,4,5) (1,5,4,2,3) (1,3,2)(4,5) 6 [3, 2] -1 2",
    "Symmetric group of order 5! as a permutation group False True",
    "[24, 12, 4, 1]",
    "Mathieu group of degree 24 and order 244823040 as a permutation group 5",
    "10200960 443520 95040 7920",
    "[[1, 4], [1, 3, 5]] False [[1, 4], [2, 5], [3, 6]]",
    "False True True",
    "[1, 165, 440, 990, 1320, 1440, 1584, 1980]",
    "168 True 120",
  ]);
});

test("is_primitive(domain) takes the points is_transitive(domain) takes: p-adic and mixed orbits (#4613)", () => {
  const out = cli("--sage", "-c", `
G = PermutationGroup(['(2,3)'])
print([(G.is_transitive(d), G.is_primitive(d)) for d in [[Zp(5)(2), Zp(5)(3)], [Qp(5)(2), Qp(5)(3)], [Zp(7)(2), 3], [2.0, 3.0], [2, 3]]])
# (p-adic units only: Sage hashes a non-unit such as Zp(3)(6) apart from the 6 it equals)
H = PermutationGroup(['(1,2)(3,4)', '(1,3)(2,4)', '(5,6)'])
print(H.is_primitive([Zp(5)(1), 2, 3, 4]), H.is_primitive([5, Zp(7)(6)]), H.is_primitive([Zp(5)(1), 2]))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[(True, True), (True, True), (True, True), (True, True), (True, True)]",
    "False True False",
  ]);
});

test("Galois groups (engine/galois): f.galois_group(), NumberField, TransitiveGroup", () => {
  const out = cli("--sage", "-c", `
R.<x> = QQ[]
print([f.galois_group().transitive_label() for f in [x^2 + 1, x^3 - 2, x^4 - 2, x^5 - x - 1, x^6 + x^5 + x^4 + x^3 + x^2 + x + 1]])
G = (x^5 - 2).galois_group(); print(G, G.order(), G.name(), G.proven)
K.<a> = NumberField(x^4 - 10*x^2 + 1); print(K.galois_group(), K.is_galois())
print([g.transitive_label() for g in [sum(x^i for i in range(13)).galois_group(), (x^12 - 2).galois_group(), ((x^4 - 2)(x^3 - 3*x + 1)).galois_group()]])
print((x^3 + x/2 + 1/3).galois_group().transitive_label())
print([TransitiveGroups(n).cardinality() for n in range(1, 13)], TransitiveGroup(12, 295).name(), TransitiveGroup(12, 295).order())
try:
    (x^4 - 1).galois_group()
except ValueError as e:
    print(e)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "['2T1', '3T2', '4T3', '5T5', '6T1']",
    "Transitive group number 3 of degree 5 20 F(5) = 5:4 True",
    "Galois group 4T2 (2[x]2) with order 4 of x^4 - 10*x^2 + 1 True",
    "['12T1', '12T28', '12T274']",
    "3T2",
    "[1, 1, 2, 5, 5, 16, 7, 50, 34, 45, 8, 301] M(12) 95040",
    "the polynomial must be irreducible",
  ]);
});

test("number-field group invariants stay cheap when the regular action exceeds the heap share", () => {
  const out = cli("--sage", "-c", `
import _capacity
x = polygen(QQ, 'x')
G = NumberField(x^5-x-1, 'a').galois_group()
_capacity.heap_figure = lambda: 4096
print(G.degree(), G.order(), G.is_abelian())
for build in [G.one, G.domain, G.gens, G.list]:
    try:
        build()
    except MemoryError as e:
        print(type(e).__name__)
`);
  assert.equal(out, "120 120 False\n" + "SagebrushMemoryError\n".repeat(4));
});

test("elliptic curves (lib/_sage_ec.py): Tate's algorithm, torsion, periods, L_ratio, Sha", () => {
  const out = cli("--sage", "-c", `
E = EllipticCurve('11a1')
print(E.conductor(), E.tamagawa_numbers(), E.kodaira_symbol(11), E.torsion_order(), E.root_number(), E.analytic_rank())
print(E.lseries().L_ratio(), E.sha().an(), round(float(E.period_lattice().omega()), 10))
F = EllipticCurve([1,1,0,-1154,-15345])
print(F.conductor(), F.tamagawa_product(), F.torsion_order(), F.lseries().L_ratio(), F.sha().an())
K = EllipticCurve([0,0,0,-192,512])
print(K.is_minimal(), K.minimal_model().a_invariants(), K.conductor(), K.kodaira_symbol(2), K.kodaira_symbol(3))
H = EllipticCurve('37a1')
print(H.root_number(), H.analytic_rank())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "11 [5] I5 5 1 0",
    "1/5 1 1.2692093043",
    "681 4 4 9/4 9",
    "False (0, 0, 0, -12, 8) 5184 I0* II",
    "-1 1",
  ]);
});

test("elliptic curves: points, canonical heights, regulators, Sha in rank 1", () => {
  const out = cli("--sage", "-c", `
E = EllipticCurve('37a1')
P = E(0, 0)
print(P, 2*P, -P, P.order(), round(float(P.height()), 12))
print(E.gens(), round(float(E.regulator()), 12), E.sha().an())
print(EllipticCurve('11a1').torsion_points())
G = EllipticCurve('389a1')
print(round(float(G.regulator_of_points([G(-1,1), G(0,0)])), 12))
print([EllipticCurve(l).sha().an() for l in ['43a1', '53a1', '58a1', '61a1']])
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(0 : 0 : 1) (1 : 0 : 1) (0 : -1 : 1) +Infinity 0.05111140824",
    "[(0 : -1 : 1)] 0.05111140824 1",
    "[(0 : 1 : 0), (5 : -6 : 1), (5 : 5 : 1), (16 : -61 : 1), (16 : 60 : 1)]",
    "0.152460177943",
    "[1, 1, 1, 1]",
  ]);
});

test("elliptic curves: descent via 2-isogeny and ranks", () => {
  const out = cli("--sage", "-c", `
E = EllipticCurve([0,1,0,-21504,-1220940])
print(E.two_descent_by_two_isogeny(), E.rank(), E.sha().an())
F = EllipticCurve([0,0,0,-36,0])
print(F.two_descent_by_two_isogeny(), F.rank(), F.sha().an())
H = EllipticCurve([0,0,0,-1681,0])
print(H.two_descent_by_two_isogeny(), H.rank())
`);
  assert.deepEqual(out.trim().split("\n"), ["(0, 2) 0 4", "(1, 1) 1 1", "(2, 2) 2"]);
});

test("elliptic curves: general 2-descent (no rational 2-torsion)", () => {
  const out = cli("--sage", "-c", `
for ai in [[0,1,1,-2,0], [0,0,1,-7,6], [0,-1,1,-929,-10595]]:
    E = EllipticCurve(ai)
    print(E.two_descent(), E.selmer_rank(), E.rank_bounds())
`);
  // 389a1 rank 2, 5077a1 rank 3; 571a1 has Sha = (Z/2)^2, so 2-descent cannot
  // decide (Sage 10.10's rank_bounds() is (0, 2)); 4-descent proves that no
  // nontrivial 2-covering lifts, so rank_bounds() is (0, 0) here (recorded in
  // sage-tests/test_ec_rank_ord.deviations.md)
  assert.deepEqual(out.trim().split("\n"), ["True 2 (2, 2)", "True 3 (3, 3)", "False 2 (0, 0)"]);
});

test("elliptic curves: 4-descent only when every bad prime of the quartic is at most 2048", () => {
  const out = cli("--sage", "-c", `
import _sage_ec, _sage_ec_four as f4
print(_sage_ec._FOUR_PRIME)
def full(g):
    return max([2] + f4._factor_small(g[4]) + f4._factor_small(f4._disc_quartic(g)))
gs = [[-916, -68, 104, 4, -3], [-379, -88, 98, 12, -7], [1, 0, 0, 0, 2053], [3, 1, 0, 0, 4099], [2, 0, 0, 0, 1], [5, -2, 7, 1, 2048]]
print(all(f4._bad_primes_at_most(g, B) == (full(g) <= B) for g in gs for B in (2, 3, 50, 2047, 2048, 2053, 4099, 5000)))
calls = []
orig = f4.four_descent
f4.four_descent = lambda *a, **k: calls.append(a[0]) or orig(*a, **k)
print(EllipticCurve('571a1').rank_bounds(), len(calls) > 0)
del calls[:]
for a in [[0, 0, 0, -1040, -10160], [1, 1, 0, -100, -2490]]:
    print(EllipticCurve(a).rank_bounds(), len(calls))
E = EllipticCurve([0, 0, 0, -1040, -10160])
print(E.rank())
E._proven_analytic_rank = lambda: None
try:
    print(E.rank())
except NotImplementedError as e:
    print(str(e).split(":")[0])
`);
  // the two curves' bad primes 267557 and 2194993: the 4-descent's local
  // images go through every residue mod p (533 s for the first), so the
  // 2-descent's bounds stand, as Sage 10.10's (0, 2)
  // rank() never picks one of two bounds: the certified analytic rank decides
  // (0), and without it rank() is refused
  assert.deepEqual(out.trim().split("\n"), ["2048", "True", "(0, 0) True", "(0, 2) 0", "(0, 2) 0", "0", "rank bounds 0 <= r <= 2"]);
});

test("elliptic curves: generators in rank >= 2 (saturation)", () => {
  const out = cli("--sage", "-c", `
E = EllipticCurve('389a1')
G = E.gens()
print(G, round(float(E.regulator_of_points(G)), 10))
P, Q = G
S, n, R = E.saturation([P + Q, 3*Q])
print(n, round(float(R), 10))
E = EllipticCurve('37a1')
print(E.saturation([5*E(0, 0)])[:2])
`);
  // the regulators are Cremona's: 389a1 0.152460177943144
  assert.deepEqual(out.trim().split("\n"), ["[(0 : -1 : 1), (1 : -1 : 1)] 0.1524601779", "3 0.1524601779", "([(0 : 0 : 1)], 5)"]);
});

test("elliptic curves: 2-descent through the cubic field", () => {
  const out = cli("--sage", "-c", `
for lab in ['11a1', '37a1', '389a1', '5077a1', '571a1']:
    E = EllipticCurve([0, 0, 1, -7, 6] if lab == '5077a1' else lab)
    E.two_descent(algorithm="cubic")
    print(lab, E.selmer_rank(), E.rank_bounds())
E = EllipticCurve([1,-1,0,-79,289])
E.two_descent(algorithm="cubic")
print(E.selmer_rank())
# 9709b3: |j| ~ 4e20, the quartic search's floating-point bounds lose half
# the Selmer group; the cubic field's count corrects the upper bound
E = EllipticCurve([0,1,1,-3145717,-2148521298])
print(E.rank_bounds(), E.descent_assumptions())
`);
  // Selmer ranks: Sha(571a1)[2] = (Z/2)^2; 234446a1 has rank 4.
  assert.deepEqual(out.trim().split("\n"), [
    "11a1 0 (0, 0)", "37a1 1 (1, 1)", "389a1 2 (2, 2)", "5077a1 3 (3, 3)", "571a1 2 (0, 2)", "4",
    "(0, 2) []",
  ]);
});

test("elliptic curves: GRH alone proves the descent bound", () => {
  // Sage 10.10, comparing regulators since generators can differ by a
  // change of basis (gens(algorithm="pari", proof=True) for 8255g2).
  const out = cli("--sage", "-c", `
for lab, model in [('11a1', '11a1'), ('37a1', '37a1'), ('389a1', '389a1'),
                   ('5077a1', [0,0,1,-7,6]), ('8255g2', [0,1,1,-169525,179243204])]:
    E = EllipticCurve(model)
    # Exercise the class group even where low rank or the table suffices.
    E.two_descent()
    print(lab, E._two_descent["algorithm"], E.descent_assumptions(), E.selmer_rank())
    for opts in ({}, {"proof": True}):
        G = E.gens(**opts)
        print(E.rank(**opts), len(G), round(float(E.regulator_of_points(G)), 10) if G else 1)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "11a1 quartic [] 0", "0 0 1", "0 0 1",
    "37a1 quartic [] 1", "1 1 0.0511114082", "1 1 0.0511114082",
    "389a1 quartic [] 2", "2 2 0.1524601779", "2 2 0.1524601779",
    "5077a1 quartic [] 3", "3 3 0.4171435588", "3 3 0.4171435588",
    "8255g2 cubic [] 2", "2 2 0.1828870257", "2 2 0.1828870257",
  ]);
});

test("elliptic curves: extra descent assumptions still block proof", () => {
  // Inject failures at the relation boundary on 5077a1 (Sage 10.10
  // rank and Selmer rank 3), leaving the actual point search intact.
  // 5077a1 is also a bundled Cremona row, whose rank rank() returns
  // directly; drop that row so the 2-descent path is the one tested.
  const out = cli("--sage", "-c", `
import _sage_modular
_sage_modular._EXTRA_CURVES = ""
_sage_modular._CREMONA = None
import _sagebrush_lib._engine as engine
original = engine.call
def relations(op, **kw):
    if op == "bnf_relations" and reason == "floating point":
        raise NotImplementedError("no cubic cross-check")
    d = original(op, **kw)
    if op == "bnf_relations":
        if reason != "uncertified stopping estimate":
            d["assumes"].append(reason)
        d["certified"] = "estimate" not in reason
    return d
engine.call = relations
def refused(f, **kw):
    try:
        f(**kw)
    except NotImplementedError:
        return True
    return False
for reason in ["floating point", "h R is near its estimate (uncertified stopping rule)",
               "559214439402128615888602808274787300496943708407782643850777127 is prime (Baillie-PSW)", "uncertified stopping estimate"]:
    E = EllipticCurve([0,0,1,-7,6])
    if "estimate" in reason:
        E._general_two_descent(algorithm="cubic")
    print(E.rank_bounds(), E.rank(proof=False), len(E.gens(proof=False)))
    a = E.descent_assumptions()
    print(len(a) == 1 and reason in a[0], refused(E.selmer_rank), refused(E.two_descent))
    for f in (E.rank, E.gens):
        print(refused(f), refused(f, proof=True))
`);
  const refused = ["(3, 3) 3 3", "True True True", "True True", "True True"];
  assert.deepEqual(out.trim().split("\n"), [...refused, ...refused, ...refused, ...refused]);
});

test("elliptic curves: the CPS height bound proves generators (5510b1)", () => {
  const out = cli("--sage", "-c", `
print(round(float(EllipticCurve('11a1').CPS_height_bound()), 4), round(float(EllipticCurve('37a1').CPS_height_bound()), 3))
E = EllipticCurve([1,1,0,-6308,170512])
print(round(float(E.regulator_of_points(E.gens(proof=False))), 10))
print(E.rank(), round(float(E.regulator_of_points(E.gens())), 10))
`);
  // 11a1: 6/5 log 11 = 2.8775 (split I5 at 11; the archimedean term is a
  // certified lower bound, EC-F10), sharper than Sage/Magma's 4/3 log 11;
  // 37a1 as Magma's SiksekBound.  5510b1 needed a search to naive height
  // 18.1 with Silverman's bound: Cremona's regulator 0.394907586803796.
  assert.deepEqual(out.trim().split("\n"), ["2.8775 0.164", "0.3949075868", "2 0.3949075868"]);
});

test("elliptic curves: analytic rank (numerical; proof=True the certified rank, equal to it)", () => {
  const out = cli("--sage", "-c", `
for ai in [[0,0,1,-1,0], [0,1,1,-2,0], [0,0,1,-7,6]]:
    E = EllipticCurve(ai)
    r, lc = E.analytic_rank(leading_coefficient=True)
    try:
        p = E.analytic_rank(proof=True)
    except NotImplementedError:
        p = "-"
    print(r, round(float(lc), 5), p, E.rank(proof=False))
`);
  // L'(37a,1), L''(389a,1), L'''(5077a,1), as Sage's analytic_rank(leading_coefficient=True)
  assert.deepEqual(out.trim().split("\n"), ["1 0.306 1 1", "2 1.51863 2 2", "3 10.3911 3 3"]);
});

test("Sage 10.10 generator canonicalization and quadratic character orbit order", () => {
  const out = cli("--sage", "-c", `
gs = ['(1,2,3)(4,5)', '(3,4)', '(3,4)']
print(PermutationGroup(gs))
print(PermutationGroup(gs, canonicalize=False).gens())
print(SymmetricGroup(4).gens(), SymmetricGroup(2).gens())
for m in (15,21):
    print([len(x) for x in DirichletGroup(m).galois_orbits()])
`);
  assert.deepEqual(out.trim().split("\n"), [
    "Permutation Group with generators [(3,4), (1,2,3)(4,5)]",
    "((1,2,3)(4,5), (3,4), (3,4))",
    "((1,2,3,4), (1,2)) ((1,2),)",
    "[1, 2, 1, 1, 2, 1]",
    "[1, 2, 2, 1, 1, 2, 2, 1]",
  ]);
});

test("Sage 10.10 abelian factors, products and classical group orders", () => {
  const out = cli("--sage", "-c", `
A = AbelianGroup([5,5,7,8,9], names="abcde")
a,b,c,d,e = A.gens()
print(A.order(), c^10 * d * b^7, a^5)
print(AbelianGroup(3,[2,3]), AbelianGroup(5).order())
print(AbelianGroup([2,3], names="xy"))
print(AbelianGroup(3,[2]*3))
print(GL(3,2), GL(3,2).order(), GL(5,3).cardinality())
H = Sp(4,7)
print(H, H.cardinality())
for f in (lambda: Sp(3,7), lambda: AbelianGroup([-1,2])):
    try:
        f()
    except ValueError as exc:
        print(type(exc).__name__)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "12600 b^2*c^3*d 1",
    "Multiplicative Abelian group isomorphic to Z x C2 x C3 +Infinity",
    "Multiplicative Abelian group isomorphic to C2 x C3",
    "Multiplicative Abelian group isomorphic to C2 x C2 x C2",
    "General Linear Group of degree 3 over Finite Field of size 2 168 475566474240",
    "Symplectic Group of degree 4 over Finite Field of size 7 276595200",
    "ValueError", "ValueError",
  ]);
});

test("Sage 10.10 matrix subgroup membership, GL iteration and SL conjugacy representatives", () => {
  const out = cli("--sage", "-c", `
K = GF(11)
D = diagonal_matrix(K,[1,2])
H = MatrixGroup(D, matrix(K,[[0,1],[1,0]]))
print(H.order(), identity_matrix(K,2) in H, matrix(K,[[1,1],[0,1]]) in H)
for g in GL(2,GF(2)):
    print(g)
F = GF(7)
H = MatrixGroup([matrix(F,[[1,1],[0,1]]), matrix(F,[[1,0],[1,1]])])
from sage_all import _side_by_side
print(_side_by_side(H.conjugacy_classes_representatives()))
`);
  assert.equal(out.trim(), `200 True False
[1 0]
[0 1]
[0 1]
[1 0]
[0 1]
[1 1]
[1 1]
[0 1]
[1 1]
[1 0]
[1 0]
[1 1]
(
[1 0]  [0 6]  [0 4]  [6 0]  [0 6]  [0 4]  [0 6]  [0 6]  [0 6]  [4 0]
[0 1], [1 5], [5 5], [0 6], [1 2], [5 2], [1 0], [1 4], [1 3], [0 2],

[5 0]
[0 3]
)`);
});

test("Sage 10.10 permutation centers, catalogue ID and A4 characters", () => {
  const out = cli("--sage", "-c", `
G = PermutationGroup([(3,4), [(1,2,3),(4,5)]])
print(G.center(), G.group_id())
print(DihedralGroup(4).center())
A = PermutationGroup([(1,2,3), [(1,2),(3,4)]])
print(A.conjugacy_classes_representatives())
print(A.character_table())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "Subgroup generated by [()] of (Permutation Group with generators [(3,4), (1,2,3)(4,5)]) [120, 34]",
    "Subgroup generated by [(1,3)(2,4)] of (Dihedral group of order 8 as a permutation group)",
    "[(), (2,3,4), (2,4,3), (1,2)(3,4)]",
    "[         1          1          1          1]",
    "[         3          0          0         -1]",
    "[         1      zeta3 -zeta3 - 1          1]",
    "[         1 -zeta3 - 1      zeta3          1]",
  ]);
});

test("Sage 10.10 cycle indices on points and unordered pairs", () => {
  const out = cli("--sage", "-c", `
print(DihedralGroup(4).cycle_index())
print(SymmetricGroup(['a','b','c']).gens())
print(SymmetricGroup(range(4)).an_element())
u,v = QQ['u,v'].gens()
for vertices in (list(range(1,5)), range(1,11)):
    edges = Subsets(vertices,2)
    generators = [[Set(map(g,e)) for e in edges] for g in SymmetricGroup(vertices).gens()]
    index = PermutationGroup(generators,domain=edges).cycle_index()
    f = index.expand(2,[u,v])
    if len(vertices) == 4:
        print(index)
        print(f)
    print(f(u=1,v=1))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "1/8*p[1, 1, 1, 1] + 1/4*p[2, 1, 1] + 3/8*p[2, 2] + 1/4*p[4]",
    "(('a','b','c'), ('a','b'))", "(1,2,3)",
    "1/24*p[1, 1, 1, 1, 1, 1] + 3/8*p[2, 2, 1, 1] + 1/3*p[3, 3] + 1/4*p[4, 2]",
    "u^6 + u^5*v + 2*u^4*v^2 + 3*u^3*v^3 + 2*u^2*v^4 + u*v^5 + v^6",
    "11", "12005168",
  ]);
});

test("Sage 10.10 explicit generators and stabilizers", () => {
  const out = cli("--sage", "-c", `
S = SymmetricGroup(4)
H = S.subgroup([S((1,2)), S((3,4)), S((1,2))])
print(H.gen(0), H.ngens(), H.gens())
print(S.stabilizer(1).gens())
print(PermutationGroup([(1,2,3),(1,2)]).list()[1])
print(PermutationGroup([(1,2),(3,4),(1,2)], canonicalize=False).gens())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(1,2) 3 ((1,2), (3,4), (1,2))",
    "((2,3,4), (2,3))",
    "(1,2,3)",
    "((1,2), (3,4), (1,2))",
  ]);
});

test("Sage 10.10 labelled stabilizers, subgroups and blocks", () => {
  const out = cli("--sage", "-c", `
S = SymmetricGroup(range(4))
print(all(g(1)==1 for g in S.stabilizer(1).gens()), S.stabilizer(0).order())
print(S.stabilizer(1).gens(), S.subgroup([S((0,1))]).gens())
P = PermutationGroup([(0,1,2,3)], domain=range(4))
print(P.blocks_all(), P.blocks_all(False))
print(S((1,2)) == SymmetricGroup(4)((1,2)), S((0,1)) * SymmetricGroup(4)((1,2)))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "True 6",
    "((0,2,3), (0,2)) ((0,1),)",
    "[[0, 2]] [[[0, 2], [1, 3]]]",
    "True (0,2,1)",
  ]);
});

test("Sage 10.10 permutations on reordered and disjoint domains", () => {
  const out = cli("--sage", "-c", `
G = SymmetricGroup(['a','b','c'])
H = SymmetricGroup(['b','c','a'])
a = G(('a','b'))
b = H(('a','b'))
c = SymmetricGroup(['x','y','z'])(('x','y'))
print(a == b, a*b, G(b), hash(a) == hash(b))
print(c in G, a == c, a*c, a*H(('b','c')))
print(G(str(a)), G((('a','b'),)), PermutationGroup([a]).gens())
print(G("('a','c')('b')"), PermutationGroup([b]).gens())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "True () ('a','b') True",
    "False False ('a','b')('x','y') ('a','c','b')",
    "('a','b') ('a','b') (('a','b'),)",
    "('a','c') (('a','b'),)",
  ]);
});

test("Sage 10.10 cycle index equality and rational coefficients", () => {
  const out = cli("--sage", "-c", `
x,y = GF(2)['x,y'].gens()
f = CyclicPermutationGroup(5).cycle_index().expand(2,[x,y])
print(f)
print(f(1,1), f.parent())
idx = SymmetricGroup(3).cycle_index()
print(idx == SymmetricGroup(3).cycle_index(), idx == CyclicPermutationGroup(3).cycle_index())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "x^5 + x^4*y + 2*x^3*y^2 + 2*x^2*y^3 + x*y^4 + y^5",
    "8 Multivariate Polynomial Ring in x, y over Rational Field",
    "True False",
  ]);
});

test("Sage 10.10 abelian parents and generator names", () => {
  const out = cli("--sage", "-c", `
u = AbelianGroup([3]).gen()
v = AbelianGroup([3]).gen()
print(u == v, u*v, u == AbelianGroup([3], names='x').gen())
print(AbelianGroup([2,3], names='aa').gens(), AbelianGroup([2,3], names='xy').gens())
print(AbelianGroup([2,3,4], names='aba').gens())
for names in ('a,a', ['a','a']):
    try:
        print(AbelianGroup([2,3], names=names).gens())
    except ValueError as e:
        print(type(e).__name__, str(e))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "True f^2 False",
    "(aa0, aa1) (x, y)",
    "(aba0, aba1, aba2)",
    "ValueError variable name 'a' appears more than once",
    "ValueError variable name 'a' appears more than once",
  ]);
});

test("Sage 10.10 matrix group elements and parents", () => {
  const out = cli("--sage", "-c", `
G = GL(2,2)
print([g.order() for g in G])
print([g.parent() == G for g in G])
M = identity_matrix(GF(3),2)
P = MatrixGroup(M)
Q = Sp(4,5)
print(P.gen(0).parent() == P, P.gens()[0].parent() == P, Q.random_element().parent() == Q)
print(P.one().order(), P.gen(0).matrix() == M, (G.gen(0)*G.gen(1)).parent() == G)
print(G == GL(2,2), Q == Sp(4,5), P == MatrixGroup(M))
N = matrix(GF(3), [[1,1],[0,1]])
print(G == GL(2,3), Q == Sp(4,7), P == MatrixGroup(N), MatrixGroup(M,N) == MatrixGroup(N,M))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[1, 2, 3, 2, 3, 2]",
    "[True, True, True, True, True, True]",
    "True True True",
    "1 True True",
    "True True True",
    "False False False False",
  ]);
});

test("Sage 10.10 centers and labelled orbit traversal", () => {
  const out = cli("--sage", "-c", `
Z = PermutationGroup([(1,2,3),(1,3,2)]).center()
print(Z.ngens(), Z.gens())
print(PermutationGroup([[(1,3),(2,4)],(1,2,3,4)]).center().gens())
print(PermutationGroup([('a','b','c')], domain=['a','b','c']).orbit('c'))
print(PermutationGroup([('a','b','c'),('c','d')], domain=['a','b','c','d']).orbit('c'))
print(SymmetricGroup(range(5)).orbit(1))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "1 ((1,2,3),)",
    "((1,2,3,4),)",
    "('c', 'a', 'b')",
    "('c', 'd', 'a', 'b')",
    "(1, 2, 0, 3, 4)",
  ]);
});

test("Sage 10.10 symmetric group generator products and partition order", () => {
  const out = cli("--sage", "-c", `
print([(SymmetricGroup(n).gens(), SymmetricGroup(n).an_element()) for n in range(5)])
print([(c.representative(), c.cardinality()) for c in SymmetricGroup(range(4)).conjugacy_classes()])
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[((), ()), ((), ()), (((1,2),), (1,2)), (((1,2,3), (1,2)), (2,3)), (((1,2,3,4), (1,2)), (2,3,4))]",
    "[((), 1), ((0,1), 6), ((0,1)(2,3), 3), ((0,1,2), 8), ((0,1,2,3), 6)]",
  ]);
});

test("AbelianGroup with a list of too few generator names raises IndexError, as Sage 10.10", () => {
  const out = cli("--sage", "-c", `
try:
    AbelianGroup(2, [2,3], names=["x"])
except Exception as e:
    print(type(e).__name__)
print(AbelianGroup(2, [2,3], names=["x","y"]).gens())
`);
  assert.deepEqual(out.trim().split("\n"), ["IndexError", "(x, y)"]);
});

test("Sage 10.10 labelled generator order and iteration", () => {
  const out = cli("--sage", "-c", `
gs = [(0,1),(1,2),(0,1)]
P = PermutationGroup(gs, domain=range(3))
U = PermutationGroup(gs, domain=range(3), canonicalize=False)
H = SymmetricGroup(range(3)).subgroup(gs)
print((P.ngens(), P.gen(0), P.gen(0)(0)), P.gens(), P.gen(1))
print(P.list(), list(P) == P.list())
print(U.gens(), U.list(), list(U) == U.list())
print(H.gens(), H.ngens(), H.gen(0)(0), list(H) == U.list())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(2, (1,2), 0) ((1,2), (0,1)) (0,1)",
    "[(), (0,1,2), (0,2,1), (1,2), (0,1), (0,2)] True",
    "((0,1), (1,2), (0,1)) [(), (0,2,1), (0,1,2), (1,2), (0,2), (0,1)] True",
    "((0,1), (1,2), (0,1)) 3 1 True",
  ]);
});

test("Sage 10.10 letter domains and ordered subgroups", () => {
  const out = cli("--sage", "-c", `
S = SymmetricGroup(['c','b','a'])
A = S(('c','b')); B = S(('a','b'))
Q = PermutationGroup([A,B,A], domain=['c','b','a'])
print(Q.gens(), Q.ngens(), Q.gen(0)('c'), list(Q))
print(S.subgroup([A,B,A]).gens(), S.subgroup([A,B,A]).list())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(('b','a'), ('c','b')) 2 c [(), ('c','b','a'), ('c','a','b'), ('b','a'), ('c','b'), ('c','a')]",
    "(('c','b'), ('b','a'), ('c','b')) [(), ('c','a','b'), ('c','b','a'), ('b','a'), ('c','a'), ('c','b')]",
  ]);
});

test("Sage 10.10 generator order and permutation enumeration", () => {
  const out = cli("--sage", "-c", `
print(PermutationGroup([(1,2,3),(1,2)]).gens(), PermutationGroup([(1,2,3),(1,2)]).list())
S = SymmetricGroup(4)
print(S.stabilizer(1).gen(0), list(S.stabilizer(1)))
print(S.subgroup([(1,2),(3,4),(1,2)]).list(), PermutationGroup([(1,2),(3,4),(1,2)]).list())
print(PermutationGroup([(1,2,3,4),(1,2)]).list()[:5], S.list()[:5])
print(PermutationGroup([(1,2,3,4),(2,4)]).list())
print(PermutationGroup([(1,2,3),(1,2,3)]).list(), PermutationGroup([(1,2,3),(1,2,3)],canonicalize=False).list())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "((1,2), (1,2,3)) [(), (1,2,3), (1,3,2), (2,3), (1,2), (1,3)]",
    "(2,3,4) [(), (2,4,3), (2,3,4), (3,4), (2,4), (2,3)]",
    "[(), (1,2), (3,4), (1,2)(3,4)] [(), (3,4), (1,2), (1,2)(3,4)]",
    "[(), (1,4)(2,3), (1,2)(3,4), (1,3)(2,4), (2,4,3)] [(), (1,3)(2,4), (1,4)(2,3), (1,2)(3,4), (2,3,4)]",
    "[(), (2,4), (1,4,3,2), (1,4)(2,3), (1,3), (1,3)(2,4), (1,2)(3,4), (1,2,3,4)]",
    "[(), (1,2,3), (1,3,2)] [(), (1,3,2), (1,2,3)]",
  ]);
});

test("Sage 10.10 permutation group equality with fixed points", () => {
  const out = cli("--sage", "-c", `
A = PermutationGroup([(0,1)],domain=range(3))
B = PermutationGroup([(0,1)],domain=range(4))
C = PermutationGroup([(1,2)],domain=range(4))
print((A == B, A.is_subgroup(B), B.is_subgroup(A)), B == A, A == C, hash(A) == hash(B))
D = PermutationGroup([('x','y')], domain=['x','y'])
E = PermutationGroup([('x','y')], domain=['x','y','z'])
print(D == E, E == D, D == A, D.is_subgroup(A))
S = SymmetricGroup(range(3))
H = S.subgroup([(0,1)])
J = SymmetricGroup(range(4)).subgroup([(0,1)])
print(A == H, H == A, H == J, H == S.stabilizer(2))
print(H == S.subgroup([(0,1),(0,1)]), H.is_subgroup(J), J.is_subgroup(H))
T = SymmetricGroup(2)
K = SymmetricGroup(3).subgroup([(1,2)])
print(T == K, K == T)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(True, True, True) True False True",
    "True True True False",
    "True False False True",
    "True True True",
    "True False",
  ]);
});

test("Sage 10.10 matrix element parents and hashes", () => {
  const out = cli("--sage", "-c", `
M = matrix(GF(3), [[1,1],[0,1]])
a = MatrixGroup(M).gen(0)
b = MatrixGroup(M,M.transpose()).gen(0)
c = MatrixGroup(M).gen(0)
print((a == b, len({a,b})), a == c, hash(a) == hash(c), len({a,b,c}))
print(a.parent().one() == b.parent().one(), a == M, M == a, hash(a) == hash(a.matrix()))
G = GL(2,2)
print(G.one() == Sp(2,2).one(), G.gen(0) == MatrixGroup(G.gens()).gen(0), G.one() == GL(2,3).one())
print(a.parent().one() == GL(2,3).one(), b.parent().one() == Sp(2,3).one())
R = matrix(GF(3), [[0,1],[-1,0]])
print(Sp(2,3).one() == MatrixGroup(M,R).one(), Sp(2,3).one() == MatrixGroup(R,M).one())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(False, 2) True True 2",
    "False True True True",
    "True True False",
    "False False",
    "True False",
  ]);
});

test("Sage 10.10 matrix group identities and scalars", () => {
  const out = cli("--sage", "-c", `
M = matrix(GF(3), [[1,1],[0,1]])
a = MatrixGroup(M).gen(0)
print((a**3 == 1, a**3 == a.parent().one()), GL(2,2).one() == 1)
print(1 == a**3, a**3 == GF(3)(1), a**3 == identity_matrix(GF(3),2), len({a**3,1}))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(False, True) False",
    "False False True 2",
  ]);
});

test("Sage 10.10 symmetric conjugacy class equality", () => {
  const out = cli("--sage", "-c", `
G = SymmetricGroup(3)
C = G.conjugacy_classes()
print(G.conjugacy_classes() == G.conjugacy_classes(), C[1] == G.conjugacy_classes()[1])
print(C[1] == C[2], C[0] == SymmetricGroup(4).conjugacy_classes()[0], C == SymmetricGroup(range(3)).conjugacy_classes())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "True True",
    "False False True",
  ]);
});

test("Sage 10.10 image lists, abelian factors and symmetric transversals", () => {
  const out = cli("--sage", "-c", `
P = PermutationGroup([[2,1,3],[1,3,2],[2,1,3]])
print(P.gens(), list(P))
for G in (PermutationGroup([(1,2), (1,2,3,4,5)]), SymmetricGroup(5), PermutationGroup([(1,2),(2,3),(3,4),(4,5)])):
    L = G.list()
    print(L[1:3], L[5], L[-1])
print(PermutationGroup([(1,2), [(1,2),(3,4)]]).list())
print(PermutationGroup([(1,2,3,4), (1,4,3,2)]).list())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "((2,3), (1,2)) [(), (1,2,3), (1,3,2), (2,3), (1,2), (1,3)]",
    "[(1,2), (1,5,4,3,2)] (2,5,3) (1,3,4)(2,5)",
    "[(1,5,4,3,2), (1,2)] (2,5,4,3) (1,3,4,2,5)",
    "[(1,2), (1,3,2)] (2,3) (1,5)(2,4)",
    "[(), (1,2), (3,4), (1,2)(3,4)]",
    "[(), (1,3)(2,4), (1,4,3,2), (1,2,3,4)]",
  ]);
});

test("groups whose Sage enumeration order isn't modelled still list and iterate every element", () => {
  const out = cli("--sage", "-c", `
G = AlternatingGroup(5)
print(len(G.list()), len(set(G)), G.identity() in G.list())
print(len(list(PermutationGroup([(1,2,3,4,5,6,7),(1,2)]))))
`);
  assert.deepEqual(out.trim().split("\n"), ["60 60 True", "5040"]);
});

test("AlternatingGroup(3) is generated by (1,2,3) alone and lists its elements in Sage 10.10's order", () => {
  const out = cli("--sage", "-c", `
A = AlternatingGroup(3)
print(A.gens(), A.ngens(), A.list(), list(A), A.list()[1])
`);
  assert.deepEqual(out.trim().split("\n"), ["((1,2,3),) 1 [(), (1,2,3), (1,3,2)] [(), (1,2,3), (1,3,2)] (1,2,3)"]);
});

test("projective groups take labelled permutations by their labels (conversion, membership, mixed products), as Sage 10.10", () => {
  const out = cli("--sage", "-c", `
for G in (PGL(2,3), PSL(2,3)):
    h = SymmetricGroup([2,3,4])((2,3)) if G.order() == 24 else SymmetricGroup([2,3,4])((2,3,4))
    print((G(h), G(h) == h, G(h)(1)))
print(SymmetricGroup(range(4))((0,1)) in PGL(2,3), SymmetricGroup(range(4))((0,1,2)) in PSL(2,3))
G = PGL(2,3); h = SymmetricGroup([2,3,4])((2,3)); g = G((3,4))
print((g*h, h*g))
print(SymmetricGroup([2,3,4])((2,3)) in PGL(2,3), SymmetricGroup([1,2,3,4])((1,2,3)) in PSL(2,3))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "((2,3), True, 1)",
    "((2,3,4), True, 1)",
    "False False",
    "((2,3,4), (2,4,3))",
    "True True",
  ]);
});

test("a relabelled group never changes the shared standard group, and has no group algebra yet", () => {
  // Domains, equality and the first algebra line: Sage 10.10. Sage also builds the
  // algebra of a relabelled group; here it is refused, never computed on 1..n.
  const out = cli("--sage", "-c", `
S = SymmetricGroup(3)
print(S is SymmetricGroup([1,2,3]), list(SymmetricGroup([2,1,3]).domain()), list(SymmetricGroup(3).domain()))
print(S == SymmetricGroup([4,5,6]), SymmetricGroup(3) is S)
H = PermutationGroup([[(1,2)],[(3,4,5)]])
print(list(H.algebra(ZZ).basis()))
for G in (SymmetricGroup([4,5,6]), PermutationGroup([(4,5,6)], domain=[4,5,6])):
    try:
        print(G.algebra(QQ))
    except NotImplementedError as e:
        print(e)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "True [2, 1, 3] [1, 2, 3]",
    "False True",
    "[(), (3,5,4), (3,4,5), (1,2), (1,2)(3,5,4), (1,2)(3,4,5)]",
    "group algebra of a permutation group on a domain other than 1..n",
    "group algebra of a permutation group on a domain other than 1..n",
  ]);
});
