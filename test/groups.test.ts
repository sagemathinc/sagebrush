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
    "(1, 2) ['GRH']",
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
    "11a1 quartic ['GRH'] 0", "0 0 1", "0 0 1",
    "37a1 quartic ['GRH'] 1", "1 1 0.0511114082", "1 1 0.0511114082",
    "389a1 quartic ['GRH'] 2", "2 2 0.1524601779", "2 2 0.1524601779",
    "5077a1 quartic ['GRH'] 3", "3 3 0.4171435588", "3 3 0.4171435588",
    "8255g2 cubic ['GRH'] 2", "2 2 0.1828870257", "2 2 0.1828870257",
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
    a = [x for x in E.descent_assumptions() if x != "GRH"]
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

test("Sage 10.10 conjugacy classes, centralizers and normalizers", () => {
  const out = cli("--sage", "-c", `
print((SymmetricGroup(4).conjugacy_class([2,2]),SymmetricGroup(4).conjugacy_class([2,2]).cardinality()))
print([(c.representative(),c.cardinality()) for c in AlternatingGroup(5).conjugacy_classes()])
print([(c.representative(),c.cardinality()) for c in DihedralGroup(6).conjugacy_classes()])
print((SymmetricGroup(5).gen(0),AlternatingGroup(6).gen(0)))
print(sorted(SymmetricGroup(3).conjugacy_class([2,1]).list()))
print(AlternatingGroup(4)('(1,3,2)') in AlternatingGroup(4).conjugacy_class(AlternatingGroup(4)('(1,2,3)')))
print(DihedralGroup(4).center())
print(SymmetricGroup(3).center())
print((SymmetricGroup(5).centralizer(SymmetricGroup(5)('(1,2,3)')).order(),SymmetricGroup(5).normalizer(SymmetricGroup(5)('(1,2,3)')).order()))
print(SymmetricGroup(5).centralizer(AlternatingGroup(4)).order())
print([DiCyclicGroup(i).order() for i in [2,3,4,6,15]])
print(QuaternionGroup().conjugacy_classes_representatives())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(Conjugacy class of cycle type [2, 2] in Symmetric group of order 4! as a permutation group, 3)",
    "[((), 1), ((1,2)(3,4), 15), ((1,2,3), 20), ((1,2,3,4,5), 12), ((1,2,3,5,4), 12)]",
    "[((), 1), ((2,6)(3,5), 3), ((1,2)(3,6)(4,5), 3), ((1,2,3,4,5,6), 2), ((1,3,5)(2,4,6), 2), ((1,4)(2,5)(3,6), 1)]",
    "((1,2,3,4,5), (1,2,3,4,5))",
    "[(2,3), (1,2), (1,3)]",
    "False",
    "Subgroup generated by [(1,3)(2,4)] of (Dihedral group of order 8 as a permutation group)",
    "Subgroup generated by [()] of (Symmetric group of order 3! as a permutation group)",
    "(6, 12)",
    "1",
    "[8, 12, 16, 24, 60]",
    "[(), (1,2,3,4)(5,6,7,8), (1,3)(2,4)(5,7)(6,8), (1,5,3,7)(2,8,4,6), (1,6,3,8)(2,5,4,7)]",
  ]);
});

test("Sage 10.10 ordinary character tables", () => {
  const out = cli("--sage", "-c", `
print(SymmetricGroup(4).character_table())
print(AlternatingGroup(4).character_table())
print(PermutationGroup(['(1,2,3)','(1,2)(3,4)']).character_table())
print(CyclicPermutationGroup(4).character_table())
print(DihedralGroup(5).character_table())
print(DiCyclicGroup(3).character_table())
print(QuaternionGroup().character_table())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[ 1 -1  1  1 -1]",
    "[ 3 -1 -1  0  1]",
    "[ 2  0  2 -1  0]",
    "[ 3  1 -1  0 -1]",
    "[ 1  1  1  1  1]",
    "[         1          1          1          1]",
    "[         3         -1          0          0]",
    "[         1          1      zeta3 -zeta3 - 1]",
    "[         1          1 -zeta3 - 1      zeta3]",
    "[         1          1          1          1]",
    "[         3          0          0         -1]",
    "[         1      zeta3 -zeta3 - 1          1]",
    "[         1 -zeta3 - 1      zeta3          1]",
    "[     1      1      1      1]",
    "[     1     -1      1     -1]",
    "[     1  zeta4     -1 -zeta4]",
    "[     1 -zeta4     -1  zeta4]",
    "[                     1                      1                      1                      1]",
    "[                     1                     -1                      1                      1]",
    "[                     2                      0 -zeta5^3 - zeta5^2 - 1      zeta5^3 + zeta5^2]",
    "[                     2                      0      zeta5^3 + zeta5^2 -zeta5^3 - zeta5^2 - 1]",
    "[     1      1      1      1      1      1]",
    "[     1      1      1      1     -1     -1]",
    "[     1      1     -1     -1  zeta4 -zeta4]",
    "[     1      1     -1     -1 -zeta4  zeta4]",
    "[     2     -1      2     -1      0      0]",
    "[     2     -1     -2      1      0      0]",
    "[ 1  1  1  1  1]",
    "[ 1  1  1 -1 -1]",
    "[ 1 -1  1  1 -1]",
    "[ 1 -1  1 -1  1]",
    "[ 2  0 -2  0  0]",
  ]);
});

test("Sage 10.10 class functions and cyclotomic arithmetic", () => {
  const out = cli("--sage", "-c", `
print([(G.character_table().base_ring(), [x.degree() for x in G.irreducible_characters()]) for G in [SymmetricGroup(3),AlternatingGroup(5),CyclicPermutationGroup(6),DihedralGroup(8),PSL(2,7)]])
print([[(x(g),x.degree()) for x in G.irreducible_characters()] for G in [SymmetricGroup(3)] for g in G.conjugacy_classes_representatives()])
print([x.values() for x in AlternatingGroup(4).irreducible_characters()])
print([[(x*y).values(),(x+y).values(),(x-y).values(),(-x).values(),(2*x).values(),(x**2).values()] for x,y,z in [CyclicPermutationGroup(3).irreducible_characters()]])
print([[x.scalar_product(y) for y in G.irreducible_characters()] for G in [AlternatingGroup(4)] for x in G.irreducible_characters()])
print([(x.symmetric_power(2).values(),x.exterior_power(2).values(),x.determinant_character().values(),x.central_character().values()) for x in [SymmetricGroup(3).irreducible_characters()[1]]])
print([(x,x.domain(),x.norm(),x.is_irreducible(),(x*x).decompose()) for x in [ClassFunction(SymmetricGroup(3),[2,0,-1])]])
print(SymmetricGroup(3).character([1,1,0]).norm())
print(SymmetricGroup(3).trivial_character().irreducible_constituents())
print([(x.norm(),x.is_irreducible(),x.degree()) for x in [SymmetricGroup(3).trivial_character()+SymmetricGroup(3).trivial_character()]])
print(PSL(2,7).conjugacy_classes_representatives())
print(PSL(2,7).character_table())
print(CyclicPermutationGroup(6).character_table())
print(DihedralGroup(8).character_table())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[(Cyclotomic Field of order 1 and degree 1, [1, 2, 1]), (Cyclotomic Field of order 5 and degree 4, [1, 4, 5, 3, 3]), (Cyclotomic Field of order 3 and degree 2, [1, 1, 1, 1, 1, 1]), (Cyclotomic Field of order 8 and degree 4, [1, 1, 1, 1, 2, 2, 2]), (Cyclotomic Field of order 7 and degree 6, [1, 3, 3, 6, 7, 8])]",
    "[[(1, 1), (2, 2), (1, 1)], [(-1, 1), (0, 2), (1, 1)], [(1, 1), (-1, 2), (1, 1)]]",
    "[[1, 1, 1, 1], [3, -1, 0, 0], [1, 1, zeta3, -zeta3 - 1], [1, 1, -zeta3 - 1, zeta3]]",
    "[[[1, zeta3, -zeta3 - 1], [2, zeta3 + 1, -zeta3], [0, -zeta3 + 1, zeta3 + 2], [-1, -1, -1], [2, 2, 2], [1, 1, 1]]]",
    "[[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]",
    "[([3, 1, 0], [1, -1, 1], [1, -1, 1], [1, 0, -1])]",
    "[(Character of Symmetric group of order 3! as a permutation group, Symmetric group of order 3! as a permutation group, 1, True, ((1, Character of Symmetric group of order 3! as a permutation group), (1, Character of Symmetric group of order 3! as a permutation group), (1, Character of Symmetric group of order 3! as a permutation group)))]",
    "2/3",
    "(Character of Symmetric group of order 3! as a permutation group,)",
    "[(4, False, 2)]",
    "[(), (3,5,7)(4,6,8), (2,3,5,4,7,8,6), (2,4,6,5,8,3,7), (1,2)(3,4)(5,8)(6,7), (1,2,3,5)(4,8,7,6)]",
    "[                             1                              1                              1                              1                              1                              1]",
    "[                             3                              0 -zeta7^4 - zeta7^2 - zeta7 - 1      zeta7^4 + zeta7^2 + zeta7                             -1                              1]",
    "[                             3                              0      zeta7^4 + zeta7^2 + zeta7 -zeta7^4 - zeta7^2 - zeta7 - 1                             -1                              1]",
    "[                             6                              0                             -1                             -1                              2                              0]",
    "[                             7                              1                              0                              0                             -1                             -1]",
    "[                             8                             -1                              1                              1                              0                              0]",
    "[         1          1          1          1          1          1]",
    "[         1         -1          1         -1          1         -1]",
    "[         1 -zeta3 - 1      zeta3          1 -zeta3 - 1      zeta3]",
    "[         1  zeta3 + 1      zeta3         -1 -zeta3 - 1     -zeta3]",
    "[         1      zeta3 -zeta3 - 1          1      zeta3 -zeta3 - 1]",
    "[         1     -zeta3 -zeta3 - 1         -1      zeta3  zeta3 + 1]",
    "[               1                1                1                1                1                1                1]",
    "[               1               -1               -1                1                1                1                1]",
    "[               1                1               -1               -1                1               -1                1]",
    "[               1               -1                1               -1                1               -1                1]",
    "[               2                0                0                0               -2                0                2]",
    "[               2                0                0 -zeta8^3 + zeta8                0  zeta8^3 - zeta8               -2]",
    "[               2                0                0  zeta8^3 - zeta8                0 -zeta8^3 + zeta8               -2]",
  ]);
});

// Compare values at the labelled generators independently of class order.
// The engine chooses the least permutation in each class. Sage 10.10
// chose different representatives in these actions. Matching classes by
// membership gave the same sizes and character columns. Sample size orders
// for PSL(2,q), with Sage 10.10 on the left and Sagebrush on the right:
// q= 8  [1, 63, 56, 56, 56, 56, 72, 72, 72]  |  [1, 72, 72, 72, 63, 56, 56, 56, 56]
// q=11  [1, 60, 60, 55, 110, 110, 132, 132]  |  [1, 132, 132, 60, 60, 55, 110, 110]
// q=13  [1, 84, 84, 156, 156, 156, 182, 182, 91]  |  [1, 182, 182, 91, 84, 84, 156, 156, 156]
test("Sage 10.10 projective class sizes, generator stabilizers and character values", () => {
  const out = cli("--sage", "-c", `
for G in [PSL(2,4),PSL(2,8),PSL(2,9),PGL(2,5),PSL(3,2)]:
    print(sorted(c.cardinality() for c in G.conjugacy_classes()))
    print([(a.order(),G.conjugacy_class(a).cardinality(),G.centralizer(a).order(),G.normalizer(a).order()) for a in G.gens()])
    print(sorted(tuple(str(v) for v in (x.degree(),x(G.gen(0)),x(G.gen(1)))) for x in G.irreducible_characters()))
print([sorted(c.cardinality() for c in PSL(2,q).conjugacy_classes()) for q in [11,13]])
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[1, 12, 12, 15, 20]",
    "[(3, 20, 3, 6), (3, 20, 3, 6)]",
    "[('1', '1', '1'), ('3', '0', '0'), ('3', '0', '0'), ('4', '1', '1'), ('5', '-1', '-1')]",
    "[1, 56, 56, 56, 56, 63, 72, 72, 72]",
    "[(7, 72, 7, 14), (3, 56, 9, 18)]",
    "[('1', '1', '1'), ('7', '0', '-2'), ('7', '0', '1'), ('7', '0', '1'), ('7', '0', '1'), ('8', '1', '-1'), ('9', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1', '0'), ('9', 'zeta7^4 + zeta7^3', '0'), ('9', 'zeta7^5 + zeta7^2', '0')]",
    "[1, 40, 40, 45, 72, 72, 90]",
    "[(4, 90, 4, 8), (3, 40, 9, 18)]",
    "[('1', '1', '1'), ('10', '0', '1'), ('5', '-1', '-1'), ('5', '-1', '2'), ('8', '0', '-1'), ('8', '0', '-1'), ('9', '1', '0')]",
    "[1, 10, 15, 20, 20, 24, 30]",
    "[(4, 30, 4, 8), (3, 20, 6, 12)]",
    "[('1', '-1', '1'), ('1', '1', '1'), ('4', '0', '1'), ('4', '0', '1'), ('5', '-1', '-1'), ('5', '1', '-1'), ('6', '0', '0')]",
    "[1, 21, 24, 24, 42, 56]",
    "[(2, 21, 8, 8), (3, 56, 3, 6)]",
    "[('1', '1', '1'), ('3', '-1', '0'), ('3', '-1', '0'), ('6', '2', '0'), ('7', '-1', '1'), ('8', '0', '-1')]",
    "[[1, 55, 60, 60, 110, 110, 132, 132], [1, 84, 84, 91, 156, 156, 156, 182, 182]]",
  ]);
});

// Sage 10.10 returned different Mathieu class orders in fresh sessions.
// Keep both orders visible. Pin every value by evaluating Sage's irreducibles
// on the lexicographically least representatives used here, in the table's
// common field. Equal-degree rows can also permute.
test("Sage 10.10 Mathieu tables on the same class representatives", () => {
  const out = cli("--sage", "-c", `
for n in [11,12]:
    G = MathieuGroup(n)
    t = G.character_table()
    print(G.conjugacy_classes_representatives())
    print([c.cardinality() for c in G.conjugacy_classes()])
    print(sorted(tuple(str(x) for x in row) for row in t.rows()))
`);
  assert.deepEqual(out.trim().split("\n"), [
    // Sage 10.10 sample: [(), (2,9,5)(3,11,8)(6,7,10), (1,4)(3,7)(6,8)(10,11), (1,8,4,6)(3,10,7,11), (1,3,8,10,4,7,6,11)(5,9), (1,11,6,7,4,10,8,3)(5,9), (1,4)(2,10,9,6,5,7)(3,8,11), (1,6,8,7,10)(2,3,4,5,11), (1,11,8,7,4,5,9,3,2,6,10), (1,10,6,2,3,9,5,4,7,8,11)]
    "[(), (4,5,10,8)(6,9,7,11), (4,10)(5,8)(6,7)(9,11), (3,4,10)(5,11,6)(7,9,8), (2,3)(4,5,6,11,10,8,7,9), (2,3)(4,8,6,9,10,5,7,11), (2,3,4,8,7)(5,9,6,10,11), (1,2)(3,4,6,5,7,9)(8,11,10), (1,2,3,4,5,6,7,8,9,10,11), (1,2,3,4,6,10,9,8,5,11,7)]",
    // Sage 10.10 sample: [1, 440, 165, 990, 990, 990, 1320, 1584, 720, 720]
    "[1, 990, 165, 440, 990, 990, 1584, 1320, 720, 720]",
    "[('1', '1', '1', '1', '1', '1', '1', '1', '1', '1'), ('10', '0', '-2', '1', '-zeta88^33 - zeta88^11', 'zeta88^33 + zeta88^11', '0', '1', '-1', '-1'), ('10', '0', '-2', '1', 'zeta88^33 + zeta88^11', '-zeta88^33 - zeta88^11', '0', '1', '-1', '-1'), ('10', '2', '2', '1', '0', '0', '0', '-1', '-1', '-1'), ('11', '-1', '3', '2', '-1', '-1', '1', '0', '0', '0'), ('16', '0', '0', '-2', '0', '0', '1', '0', '-zeta88^36 - zeta88^20 + zeta88^16 - zeta88^12 - zeta88^4', 'zeta88^36 + zeta88^20 - zeta88^16 + zeta88^12 + zeta88^4 - 1'), ('16', '0', '0', '-2', '0', '0', '1', '0', 'zeta88^36 + zeta88^20 - zeta88^16 + zeta88^12 + zeta88^4 - 1', '-zeta88^36 - zeta88^20 + zeta88^16 - zeta88^12 - zeta88^4'), ('44', '0', '4', '-1', '0', '0', '-1', '1', '0', '0'), ('45', '1', '-3', '0', '-1', '-1', '0', '0', '1', '1'), ('55', '-1', '-1', '1', '1', '1', '0', '-1', '0', '0')]",
    // Sage 10.10 sample: [(), (1,12,7)(3,4,9)(6,11,8), (1,6)(2,5)(7,8)(11,12), (1,8,12,6,7,11)(2,5)(3,9,4), (1,9,12,5,7,10,6,8,11,4,3), (1,3,4,11,8,6,10,7,5,12,9), (1,10,5,3,9)(2,7,4,8,6), (1,7)(2,9)(3,6)(4,10)(5,8)(11,12), (1,6,10,2,5,7,3,4,9,8)(11,12), (1,9,4,7)(2,10,6,5), (1,10,9,6,4,5,7,2)(3,12), (1,4)(2,5,9,12)(3,8,7,6)(10,11), (1,10,4,11)(2,6,5,3,9,8,12,7), (1,10,11)(2,6,8)(3,5,9)(4,12,7), (1,12,10,7,11,4)(2,5,6,9,8,3)]
    "[(), (5,6,7,11)(8,10,9,12), (5,7)(6,11)(8,9)(10,12), (4,5,7)(6,8,10)(9,11,12), (3,4)(5,6,10,8,7,11,12,9), (3,4,5,8,10)(6,12,7,11,9), (2,3)(4,5,7)(6,12,10,11,8,9), (2,3,4,5,9,12,10,8,6,7,11), (2,3,4,5,12,7,6,8,9,11,10), (1,2)(3,4)(5,6)(7,11)(8,12)(9,10), (1,2)(3,4)(5,10,7,12)(6,9,11,8), (1,2)(3,4,5,6,11,8,7,10,12,9), (1,2,3)(4,5,9)(6,8,7)(10,11,12), (1,2,3,4)(5,6,9,12,7,11,8,10), (1,2,3,4,5,10)(6,11,12,7,9,8)]",
    // Sage 10.10 sample: [1, 1760, 495, 15840, 8640, 8640, 9504, 396, 9504, 2970, 11880, 2970, 11880, 2640, 7920]
    "[1, 2970, 495, 1760, 11880, 9504, 15840, 8640, 8640, 396, 2970, 9504, 2640, 11880, 7920]",
    "[('1', '1', '1', '1', '1', '1', '1', '1', '1', '1', '1', '1', '1', '1', '1'), ('11', '-1', '3', '2', '-1', '1', '0', '0', '0', '-1', '3', '-1', '-1', '1', '-1'), ('11', '3', '3', '2', '1', '1', '0', '0', '0', '-1', '-1', '-1', '-1', '-1', '-1'), ('120', '0', '-8', '3', '0', '0', '1', '-1', '-1', '0', '0', '0', '0', '0', '0'), ('144', '0', '0', '0', '0', '-1', '0', '1', '1', '4', '0', '-1', '-3', '0', '1'), ('16', '0', '0', '-2', '0', '1', '0', '-zeta11^9 - zeta11^5 - zeta11^4 - zeta11^3 - zeta11 - 1', 'zeta11^9 + zeta11^5 + zeta11^4 + zeta11^3 + zeta11', '4', '0', '-1', '1', '0', '1'), ('16', '0', '0', '-2', '0', '1', '0', 'zeta11^9 + zeta11^5 + zeta11^4 + zeta11^3 + zeta11', '-zeta11^9 - zeta11^5 - zeta11^4 - zeta11^3 - zeta11 - 1', '4', '0', '-1', '1', '0', '1'), ('176', '0', '0', '-4', '0', '1', '0', '0', '0', '-4', '0', '1', '-1', '0', '-1'), ('45', '1', '-3', '0', '-1', '0', '0', '1', '1', '5', '1', '0', '3', '-1', '-1'), ('54', '2', '6', '0', '0', '-1', '0', '-1', '-1', '6', '2', '1', '0', '0', '0'), ('55', '-1', '-1', '1', '1', '0', '-1', '0', '0', '-5', '3', '0', '1', '-1', '1'), ('55', '-1', '7', '1', '-1', '0', '1', '0', '0', '-5', '-1', '0', '1', '-1', '1'), ('55', '3', '-1', '1', '-1', '0', '-1', '0', '0', '-5', '-1', '0', '1', '1', '1'), ('66', '-2', '2', '3', '0', '1', '-1', '0', '0', '6', '-2', '1', '0', '0', '0'), ('99', '-1', '3', '0', '1', '-1', '0', '0', '0', '-1', '-1', '-1', '3', '1', '-1')]",
  ]);
});

test("Sage 10.10 split characters, cyclic normalizers and projective point labels", () => {
  const out = cli("--sage", "-c", `
print([tuple(x.values()) for x in PermutationGroup(['(1,2,3)','(1,2)(3,4)']).irreducible_characters()])
print([tuple(x.values()) for x in DihedralGroup(2).irreducible_characters()])
print([PSL(2,p).is_subgroup(PGL(2,p)) for p in [3,5,7,11,13]])
print([PSL(2,p).order() for p in [2,3,5,7,11,13]])
print([PSL(2,p).gen(0) for p in [2,3,5,7,11,13]])
print([CyclicPermutationGroup(3).irreducible_characters()[1]**2==CyclicPermutationGroup(3).irreducible_characters()[2]])
print([sorted(x.degree() for x in G.irreducible_characters()) for G in [PSL(2,13),TransitiveGroup(6,9),TransitiveGroup(8,23)]])
print(SymmetricGroup(4).centralizer(SymmetricGroup(4)('(1,2)')))
print(SymmetricGroup(4).normalizer(SymmetricGroup(4)('(1,2,3)')))
print([x.degree() for x in AlternatingGroup(7).irreducible_characters()])
print([x.degree() for x in AlternatingGroup(8).irreducible_characters()])
print([SymmetricGroup(3).character([1,1,0]).scalar_product(x) for x in SymmetricGroup(3).irreducible_characters()])
print(len(SymmetricGroup(12).conjugacy_class([2]+[1]*10).list()))
print([(x.degree(), x.values()[9]) for x in AlternatingGroup(8).irreducible_characters() if x.degree()==21])
print([x.determinant_character().values() for x in AlternatingGroup(4).irreducible_characters()])
print([x.determinant_character().values() for x in DihedralGroup(4).irreducible_characters()])
print([all(t==1 for t in x.determinant_character().values()) for x in MathieuGroup(12).irreducible_characters()])
print([SymmetricGroup(n).irreducible_characters()[1].determinant_character().values() for n in [3,4,5]])
`);
  assert.deepEqual(out.trim().split("\n"), [
    // (the order of character_table(), always; Sage 10.10 has it once the classes were listed, else the one of
    // degree 3 last: design/sage-deviations/group-classes.md)
    "[(1, 1, 1, 1), (3, 0, 0, -1), (1, zeta3, -zeta3 - 1, 1), (1, -zeta3 - 1, zeta3, 1)]",
    "[(1, 1, 1, 1), (1, 1, -1, -1), (1, -1, 1, -1), (1, -1, -1, 1)]",
    "[True, True, True, True, True]",
    "[6, 12, 60, 168, 660, 1092]",
    "[(2,3), (2,3,4), (3,5)(4,6), (3,7,5)(4,8,6), (3,11,9,7,5)(4,12,10,8,6), (3,13,11,9,7,5)(4,14,12,10,8,6)]",
    "[True]",
    "[[1, 7, 7, 12, 12, 12, 13, 14, 14], [1, 1, 1, 1, 2, 2, 2, 2, 4], [1, 1, 2, 2, 2, 3, 3, 4]]",
    "Subgroup generated by [(1,2), (3,4)] of (Symmetric group of order 4! as a permutation group)",
    "Subgroup generated by [(1,2,3), (2,3)] of (Symmetric group of order 4! as a permutation group)",
    "[1, 6, 14, 14, 15, 35, 21, 10, 10]",
    "[1, 7, 20, 28, 14, 21, 64, 70, 56, 21, 21, 35, 45, 45]",
    "[-1/3, 1/3, 2/3]",
    "66",
    "[(21, 1), (21, zeta15^7 - zeta15^5 + 2*zeta15^4 - zeta15^3 + zeta15^2 + 2*zeta15 - 2), (21, -zeta15^7 + zeta15^5 - 2*zeta15^4 + zeta15^3 - zeta15^2 - 2*zeta15 + 1)]",
    "[[1, 1, 1, 1], [1, 1, 1, 1], [1, 1, zeta3, -zeta3 - 1], [1, 1, -zeta3 - 1, zeta3]]",
    "[[1, 1, 1, 1, 1], [1, -1, -1, 1, 1], [1, 1, -1, -1, 1], [1, -1, 1, -1, 1], [1, -1, -1, 1, 1]]",
    "[True, True, True, True, True, True, True, True, True, True, True, True, True, True, True]",
    "[[1, -1, 1], [1, 1, 1, 1, 1], [1, -1, 1, 1, -1, -1, 1]]",
  ]);
});

// Sage 10.10 gave D3 degrees [1, 2, 1] in the census and [1, 1, 2]
// in a fresh session. We use partition order for a named full symmetric
// action. In the explicit A4 below, gen(0) is (1,2)(3,4) in Sage (order
// of its centralizer 4) and (1,2,3) on the base branch (centralizer 3).
// The canonicalization change is independent of the centralizer.
test("Sage 10.10 generator and catalogue ordering differences", () => {
  const out = cli("--sage", "-c", `
print([x.degree() for x in DihedralGroup(3).irreducible_characters()])
G = PermutationGroup(['(1,2,3)','(1,2)(3,4)'])
print([G.centralizer(G(s)).order() for s in ['(1,2)(3,4)','(1,2,3)']])
for G in [TransitiveGroup(5,3), TransitiveGroup(4,2)]:
    print(G.conjugacy_classes_representatives())
    print([[str(t) for t in x] for x in G.character_table().rows()])
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[1, 2, 1]",
    "[4, 3]",
    // 5T3 uses different point labels. Conjugation by (3,5) gives
    // Sage's [(), (2,3,5,4), (2,4,5,3), (2,5)(3,4), (1,2,3,4,5)]
    // after reversing columns 1..3 (zero based).
    "[(), (2,3)(4,5), (2,4,3,5), (2,5,3,4), (1,2,5,4,3)]",
    // Sage 10.10 prints this table for the group of the same points, PermutationGroup([[(1,2,5,4,3)],[(2,4,3,5)]])
    "[['1', '1', '1', '1', '1'], ['1', '1', '-1', '-1', '1'], ['1', '-1', 'zeta4', '-zeta4', '1'], ['1', '-1', '-zeta4', 'zeta4', '1'], ['4', '0', '0', '0', '-1']]",
    // 4T2 has different generators of the same Klein group, permuting the linear characters.
    "[(), (1,2)(3,4), (1,3)(2,4), (1,4)(2,3)]",
    // Sage 10.10 [['1', '1', '1', '1'], ['1', '-1', '-1', '1'], ['1', '1', '-1', '-1'], ['1', '-1', '1', '-1']]
    "[['1', '1', '1', '1'], ['1', '1', '-1', '-1'], ['1', '-1', '1', '-1'], ['1', '-1', '-1', '1']]",
  ]);
});

test("Sage 10.10 stabilizers on different permutation domains", () => {
  const out = cli("--sage", "-c", `
G = SymmetricGroup(3)
for h in [SymmetricGroup(4), SymmetricGroup(5)('(1,4,2,5)'), SymmetricGroup(5)('(4,5)')]:
    print(G.centralizer(h).order(), G.normalizer(h).order(), G.normalizer(h).degree())
`);
  assert.deepEqual(out.trim().split("\n"), ["1 6 3", "1 2 3", "6 6 3"]);
});

test("Sage 10.10 class function degrees, constituents and power domains", () => {
  const out = cli("--sage", "-c", `
G = SymmetricGroup(3)
x = G.irreducible_characters()[1]
for power in [x.symmetric_power, x.exterior_power]:
    for k in [-1,0,1]:
        try:
            print(power(k).values())
        except Exception as e:
            print(type(e).__name__)
for v in [QQ(1)/2, CyclotomicField(3).gen(), 0]:
    chi = G.character([v,0,0])
    print(chi.degree())
    try:
        print(chi.central_character().values())
    except Exception as e:
        print(type(e).__name__)
print([(m,c.values()) for m,c in G.character([2,1,1]).decompose()])
print([c.values() for c in (AlternatingGroup(4).irreducible_characters()[1]**2).irreducible_constituents()])
`);
  assert.deepEqual(out.trim().split("\n"), [
    "GAPError", "GAPError", "[2, 0, -1]", "GAPError", "GAPError", "[2, 0, -1]",
    "1/2", "[1, 0, 0]", "zeta3", "[1, 0, 0]", "0", "GAPError",
    "[(1/6, [1, -1, 1]), (7/6, [1, 1, 1]), (1/3, [2, 0, -1])]",
    "[[1, 1, 1, 1], [1, 1, -zeta3 - 1, zeta3], [1, 1, zeta3, -zeta3 - 1], [3, -1, 0, 0]]",
  ]);
});

test("Sage 10.10 determinants of virtual and symmetric group characters", () => {
  const out = cli("--sage", "-c", `
G = SymmetricGroup(3)
for v in [[0,-2,0], [-2,0,1], [3,1,0], [0,0,0], [2,-1,0]]:
    try:
        print(G.character(v).determinant_character().values())
    except Exception as e:
        print(type(e).__name__)
G = SymmetricGroup(9)
print([x.determinant_character()(G('(1,2)')) for x in G.irreducible_characters()])
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[1, -1, 1]", "[1, -1, 1]", "[1, -1, 1]", "[1, 1, 1]", "GAPError",
    "[-1, -1, -1, 1, 1, -1, 1, -1, -1, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 1, 1, -1, 1, -1, -1, 1, -1, 1, -1, 1]",
  ]);
});

test("Sage 10.10 a single symmetric conjugacy class without listing all partitions", () => {
  const out = cli("--sage", "-c", `
G = SymmetricGroup(50)
c = G.conjugacy_class([2]+[1]*48)
g = G('(3,4)')
print(c.representative(), c.cardinality(), g in c, G.one() in c)
print(G.conjugacy_class(g).representative(), G.conjugacy_class(g) == c)
for p in [[1,1,2], [4,0], [3], [2,2]]:
    try:
        print(SymmetricGroup(4).conjugacy_class(p).cardinality())
    except Exception as e:
        print(type(e).__name__)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(1,2) 1225 True False", "(3,4) True", "ValueError", "6", "ValueError", "3",
  ]);
});

test("Symmetric group table and class budgets are checked before building the list", () => {
  const out = cli("--sage", "-c", `
import _capacity
old = _capacity.heap_figure
try:
    _capacity.heap_figure = lambda: 4 * 10**6
    G = SymmetricGroup(50)
    print(G.conjugacy_class([2]+[1]*48).cardinality())
    for f in [G.character_table, G.conjugacy_classes]:
        try:
            f()
        except MemoryError as e:
            print(e.what, "classes" in G._cache)
finally:
    _capacity.heap_figure = old
`);
  assert.deepEqual(out.trim().split("\n"), ["1225", "Symmetric group classes False", "Symmetric group classes False"]);
});

// For n = 0, 1, 2 Sage 10.10 gave [0] and degrees [0, 1] on
// AlternatingGroup(n), but [1] and [1] on PermutationGroup(G.gens()).
// Keep the trivial group's single irreducible of norm one. The extra
// zero function has norm zero and cannot be an irreducible character.
test("Trivial alternating actions have the same character as their explicit group", () => {
  const out = cli("--sage", "-c", `
for n in [0,1,2]:
    G = AlternatingGroup(n)
    for H in [G, PermutationGroup(G.gens())]:
        print(H.character_table(), [x.degree() for x in H.irreducible_characters()])
`);
  assert.deepEqual(out.trim().split("\n"), Array(6).fill("[1] [1]"));
});

test("Sage 10.10 conjugation on external elements, membership and ambient groups", () => {
  const out = cli("--sage", "-c", `
def probe(f):
    try: print(f())
    except Exception as e: print(type(e).__name__)
S = SymmetricGroup(4)
A = AlternatingGroup(4)
C = CyclicPermutationGroup(4)
D = DihedralGroup(4)
p = Permutation([1,3,2,4])
print(sorted(C.conjugacy_class(S('(1,3)')).list()))
print(A.conjugacy_class(S('(1,2)')).cardinality())
print(sorted(C.conjugacy_class(SymmetricGroup(5)('(3,5)')).list()))
print((p in S.conjugacy_class([2,1,1]), 1 in A.conjugacy_class(A.one())))
print((p in S, 1 in A, p in A))
probe(lambda: S('(1,2)') in A.conjugacy_class(A.one()))
print(C.conjugacy_class(C.gen(0)**2) == D.conjugacy_class(D.gen(0)**2))
print(C.conjugacy_class(C.gen(0)) == D.conjugacy_class(D.gen(0)))
print(A.center() == S.center(), A.center() == A.subgroup([]), C.center() == C)
probe(lambda: S.conjugacy_class(SymmetricGroup(3)('(1,2)')).cardinality())
probe(lambda: S.conjugacy_class(A.gen(0)))
probe(lambda: A.conjugacy_class('(1,2,3)').cardinality())
probe(lambda: A.conjugacy_class(p))
for G in [SymmetricGroup(3), QuaternionGroup(), DiCyclicGroup(4), C]:
    probe(lambda: G.gen())
print([SymmetricGroup(i).an_element() for i in range(6)])
probe(lambda: C.conjugacy_class(S('(1,3)')) == D.conjugacy_class(S('(1,3)')))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[(2,4), (1,3)]",
    "6",
    "[(4,5), (3,5), (2,5), (1,5)]",
    "(True, True)",
    "(True, True, False)",
    "ValueError",
    "True",
    "False",
    "False True True",
    "TypeError",
    "TypeError",
    "TypeError",
    "GAPError",
    "ValueError",
    "ValueError",
    "ValueError",
    "(1,2,3,4)",
    "[(), (), (1,2), (2,3), (2,3,4), (2,3,4,5)]",
    // ({(1,3), (2,4)} in both groups; Sage 10.10: ValueError. design/sage-deviations/group-classes.md)
    "True",
  ]);
});

test("Sage 10.10 group membership respects the degree of combinatorial permutations", () => {
  const out = cli("--sage", "-c", `
S = SymmetricGroup(3)
print(Permutation([2,1,3,4]) in S)
print(sum(p in S for p in Permutations(4)))
print([Permutation(v) in S for v in ([2,1], [2,1,3], [1,2,3,4])])
print(SymmetricGroup(4)('(1,2)') in S)
`);
  assert.deepEqual(out.trim().split("\n"), ["False", "0", "[True, True, False]", "True"]);
});

test("Sage 10.10 cyclotomic character arithmetic, hashing and constituent order", () => {
  const out = cli("--sage", "-c", `
def probe(f):
    try: print(f())
    except Exception as e: print(type(e).__name__)
G = CyclicPermutationGroup(8)
g = G.gen(0)
R = G.irreducible_characters()
y = R[4]**2
print((y(g), y(g)==y.decompose()[0][1](g), G.character_table()[2,1]==R[2](g)))
print(y.values(), R[4].symmetric_power(2)(g))
print(CyclotomicField(8).gen()**2 == CyclotomicField(4).gen())
print(CyclotomicField(12).gen()**4 == CyclotomicField(3).gen())
print(CyclotomicField(8).gen() == CyclotomicField(4).gen())
H = CyclicPermutationGroup(3)
t = H.trivial_character()
z = CyclotomicField(3).gen()
print((t*z).values())
print((z*t).values())
x = H.irreducible_characters()[1]
print((x*CyclotomicField(4).gen()).values())
print((x+x**2).values()[0].parent())
K = SymmetricGroup(3)
print(len(set(K.irreducible_characters())))
print(len({y, R[2], G.character(y.values())}))
probe(lambda: H.character([True]*3).values())
probe(lambda: H.character([1,False,2]).values())
A = AlternatingGroup(4)
probe(lambda: A.trivial_character()('(1,2,3)'))
probe(lambda: A.trivial_character()(SymmetricGroup(4)('(1,2)')))
probe(lambda: (K.irreducible_characters()[1]**(-1)).values())
probe(lambda: t**QQ(2)==t)
probe(lambda: t+2)
print(x**(-2)==x)
for n in [9,12]:
    B = CyclicPermutationGroup(n)
    r = B.character([n]+[0]*(n-1))
    print([c(B.gen(0)) for c in r.irreducible_constituents()])
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(zeta4, True, True)",
    "[1, zeta4, -1, -zeta4, 1, zeta4, -1, -zeta4] zeta4",
    "True",
    "True",
    "False",
    "[zeta3, zeta3, zeta3]",
    "[zeta3, zeta3, zeta3]",
    "[zeta12^3, -zeta12, -zeta12^3 + zeta12]",
    "Cyclotomic Field of order 1 and degree 1",
    "3",
    "1",
    // (True and False are 1 and 0, an exponent of QQ that is whole is that number; Sage 10.10: GAPError twice and
    // NotImplementedError. design/sage-deviations/group-classes.md)
    "[1, 1, 1]",
    "[1, 0, 2]",
    "AttributeError",
    "GAPError",
    "TypeError",
    "True",
    "NotImplementedError",
    "True",
    "[1, -zeta3 - 1, zeta3, -zeta9^5 - zeta9^2, zeta9, -zeta9^4 - zeta9, zeta9^5, zeta9^4, zeta9^2]",
    "[-1, 1, -zeta3, zeta3 + 1, -zeta3 - 1, zeta3, -zeta4, zeta4, zeta12, zeta12^3 - zeta12, -zeta12^3 + zeta12, -zeta12]",
  ]);
});

test("a determinant of a class function that is no difference of characters is refused", () => {
  const out = cli("--sage", "-c", `
def det(G,v):
    try: print(G.character(v).determinant_character().values())
    except Exception as e: print(type(e).__name__)
S = SymmetricGroup(3)
for v in [[2,0,0], [2,-1,0], [4,0,0], [3,1,2], [-2,0,0], [2,0,QQ(1)/2]]:
    det(S,v)
z = CyclotomicField(3).gen()
det(CyclicPermutationGroup(3), [2,z,z**2])
det(CyclicPermutationGroup(4), [2,1,2,1])
det(CyclicPermutationGroup(6), [2,0,0,0,0,0])
`);
  // (Sage 10.10 prints class functions that are no characters for seven of the nine, [1, -1, zeta3] for the first:
  // design/sage-deviations/group-classes.md)
  assert.deepEqual(out.trim().split("\n"), Array(9).fill("GAPError"));
});

test("Sage 10.10 symmetric cycle classes also supply character columns", () => {
  const out = cli("--sage", "-c", `
cs = SymmetricGroup(30).conjugacy_classes()
print((len(cs), cs[0].representative(), cs[-1].representative(), cs[-1].cardinality()))
G = SymmetricGroup([1,2,3,4])
cs = G.conjugacy_classes()
print([(c.representative(),c.an_element(),len(c),c.representative().order(),G.centralizer(c.representative()).order()) for c in cs])
print([(c.an_element() in c, G.conjugacy_class(c.representative()) == c, len(c.list())) for c in cs])
print([G.character([2,3,5,7,11])(c.representative()) for c in cs])
print([[x(c.representative()) for c in cs] for x in G.irreducible_characters()])
print(G.conjugacy_classes_representatives())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(5604, (), (1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30), 8841761993739701954543616000000)",
    "[((), (), 1, 1, 24), ((1,2), (1,2), 6, 2, 4), ((1,2)(3,4), (1,2)(3,4), 3, 2, 8), ((1,2,3), (1,2,3), 8, 3, 3), ((1,2,3,4), (1,2,3,4), 6, 4, 4)]",
    "[(True, True, 1), (True, True, 6), (True, True, 3), (True, True, 8), (True, True, 6)]",
    "[2, 3, 5, 7, 11]",
    "[[1, -1, 1, 1, -1], [3, -1, -1, 0, 1], [2, 0, 2, -1, 0], [3, 1, -1, 0, -1], [1, 1, 1, 1, 1]]",
    "[(), (1,2), (1,2)(3,4), (1,2,3), (1,2,3,4)]",
  ]);
});

test("Sage 10.10 compares mixed conjugacy classes from the left", () => {
  const out = cli("--sage", "-c", `
G = SymmetricGroup(3)
H = PermutationGroup(['(1,2)','(1,2,3)'])
for c in G.conjugacy_classes():
    d = H.conjugacy_class(H(c.representative()))
    print(c == d)
    print(d == c)
`);
  assert.deepEqual(out.trim().split("\n"), ["False", "True", "False", "True", "False", "True"]);
});

// Exposing Sage's generators must leave the engine's iteration order alone.
// For S3, Sage 10.10 lists [(), (1,3,2), (1,2,3), (2,3), (1,3), (1,2)].
// Both parents list [(), (1,2), (1,3,2), (2,3), (1,2,3), (1,3)].
// Within the transposition class, Sage lists [(2,3), (1,2), (1,3)].
// The conjugation orbit here starts with its representative, giving
// [(1,2), (2,3), (1,3)]. Compare members separately from class order.
test("Sage 10.10 symmetric generators and class members", () => {
  const out = cli("--sage", "-c", `
print([SymmetricGroup(n).gens() for n in range(9)])
print([SymmetricGroup(n).an_element() for n in range(9)])
G = SymmetricGroup(3)
print(sorted(G.conjugacy_classes()[1].list()))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[(), (), ((1,2),), ((1,2,3), (1,2)), ((1,2,3,4), (1,2)), ((1,2,3,4,5), (1,2)), ((1,2,3,4,5,6), (1,2)), ((1,2,3,4,5,6,7), (1,2)), ((1,2,3,4,5,6,7,8), (1,2))]",
    "[(), (), (1,2), (2,3), (2,3,4), (2,3,4,5), (2,3,4,5,6), (2,3,4,5,6,7), (2,3,4,5,6,7,8)]",
    "[(2,3), (1,2), (1,3)]",
  ]);
});

test("copies and pickles of permutation groups, their subgroups and elements", () => {
  // The last pickle was written, with protocol 0, before generated groups
  // had a class of their own.
  const out = cli("--sage", "-c", `
import copy, pickle
S = SymmetricGroup(3)
P = PermutationGroup([(1,2,3)])
H = S.subgroup([S((1,2,3))])
named = [S, AlternatingGroup(4), DihedralGroup(4), CyclicPermutationGroup(4), KleinFourGroup(), TransitiveGroup(5, 3), MathieuGroup(11),
         PSL(2,7), PGL(2,5), PSL(3,2), NumberField(x^3 - 2, 'a').galois_group()]
subs = [K for G in named for K in [G.subgroup([G.gen(0)]), G.stabilizer(1), G.stabilizer(1).stabilizer(2)] + list(G.derived_series())]
groups = [P, H, H.subgroup([H.gen(0)])] + named + subs
def makes(x, first=0):
    return [copy.copy(x), copy.deepcopy(x)] + [pickle.loads(pickle.dumps(x, k)) for k in range(first, 5)]
print(all(type(y) is type(G) and y == G and G == y and repr(y) == repr(G) and y.order() == G.order() for G in groups for y in makes(G)))
print(all(y == G.gen(0) and y in G for G in groups for y in makes(G.gen(0))))
D = PermutationGroup([(1,2,3,4,5), (2,5), (6,7,8)])
D.conjugacy_classes(); D.list()
table = D.character_table()
print(all(y == x1 for x1 in [D, D.gen(0), D.stabilizer(1), D.stabilizer(1).gen(0)] for y in makes(x1)))
print(copy.copy(D).character_table() == table == D.character_table())
class Mine(PermutationGroup):
    pass
M = Mine([(1,2,3)])
print(all(type(y) is Mine and y == M for y in makes(M)))
class Tagged(PermutationGroup):
    __slots__ = ("tag",)
T = Tagged([(1,2,3)]); T.tag = 7
print(all(type(y) is Tagged and y == T and y.tag == 7 for y in makes(T, 2)))
# subclasses with a state or a __reduce__ of their own
E1 = type(P.gen(0))
class Slot(E1):
    __slots__ = ("tag",)
class Listed(E1):
    def __getstate__(self): return list(self._im)
    def __setstate__(self, s): self._im, self._parent = tuple(s), None
class Named(E1):
    def __getstate__(self): return {"im": self._im}
    def __setstate__(self, s): self._im, self._parent = s["im"], None
class Again(PermutationGroup):
    def __reduce__(self): return (Again, ([(1,2,3)],))
class NoCache(PermutationGroup):
    def __getstate__(self): return dict(self.__dict__, _cache=None)
    def __setstate__(self, s): self.__dict__.update(s, _cache={})
x1 = Slot([(1,2,3)]); x1.tag = 5
mine = [x1, Listed([(1,2,3)]), Named([(1,2,3)]), Again([(1,2,3)]), NoCache([(1,2,3)])]
print(all(type(y) is type(x) and y == x and getattr(y, "tag", 5) == 5 for x in mine for y in makes(x)))
# a stabilizer in PSL from a pickle that has no ambient group
K1 = PSL(2,7).stabilizer(1)
K2 = object.__new__(type(K1))
K2.__setstate__({k: v for k, v in K1.__dict__.items() if k != "_ambient"})
print(str(K2)[:33], K2.order(), K2 == K1, K1 == K2)
old = pickle.loads(b"ccopy_reg\\n_reconstructor\\n(csage_permgroup\\nPermutationGroup\\nc__builtin__\\nobject\\nNtR(dV_n\\nI3\\nsV_gens\\n(lp0\\n(I1\\nI2\\nI0\\ntasV_cache\\n(dsb.")
print(old == P, old == H, H == old, old.cayley_graph())
`);
  assert.equal(out.trimEnd(), "True\nTrue\nTrue\nTrue\nTrue\nTrue\nTrue\nPermutation Group with generators 21 True False\nTrue True False Digraph on 3 vertices");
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

test("a permutation group is iterated without making all its elements first", () => {
  const out = cli("--sage", "-c", `
G = MathieuGroup(24)
print([g for _, g in zip(range(3), PermutationGroup([tuple(range(1, 31)), (1,2)]))])
print(next(iter(G)), len({g for _, g in zip(range(1000), G)}))
D = PermutationGroup([[(i, i+1) for i in range(1, 121, 2)], tuple(range(121, 127)), (121,122)])
print(D.order(), len(set(D)), len(D.list()))
`);
  assert.deepEqual(out.trim().split("\n"), ["[(), (1,2), (1,30,29,28,27,26,25,24,23,22,21,20,19,18,17,16,15,14,13,12,11,10,9,8,7,6,5,4,3,2)]", "() 1000", "1440 1440 1440"]);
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

test("a relabelled group never changes the shared standard group, and a named one has no group algebra yet", () => {
  // Domains, equality and the algebras of the explicit groups: Sage 10.10. Sage also builds
  // the algebra of a relabelled symmetric group; here it is refused, never computed on 1..n.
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
    "group algebra of a named permutation group on a domain other than 1..n",
    "Algebra of Permutation Group with generators [(4,5,6)] over Rational Field",
  ]);
});

test("a permutation of labelled points is in a group only if the group has that permutation", () => {
  // Sage 10.10 compares such permutations by the places of the points in the two domains:
  // True, True, 2 and a KeyError, and the first algebra again for the last one (design/sage-deviations.md).
  const out = cli("--sage", "-c", `
P = PermutationGroup([[('a','c')]], domain=['a','b','c']); Q = PermutationGroup([[('b','a')]], domain=['b','c','a'])
print(Q.gen() in P, P.is_subgroup(Q), (P.gen()*Q.gen()).parent().order(), P.gen() == PermutationGroup([[(1,3)]]).gen())
g = Graph([('a','b'),('b','c')]).automorphism_group(); h = Graph([('b','c'),('c','a')]).automorphism_group()
print(h.gen() in g, g.is_subgroup(h), (g.gen()*h.gen()).parent().order())
print(P.algebra(QQ).gens(), PermutationGroup([[('x','z')]], domain=['x','y','z']).algebra(QQ).gens())
`);
  assert.equal(out, "False False 6 False\nFalse False 6\n(('a','c'),) (('x','z'),)\n");
});

test("character tables of larger groups: C240 within the default memory, each value made once, the relations between rows", () => {
  // (the work is counted, not timed; an abelian group's table needs nothing of the engine but its elements)
  const out = cli("--sage", "-c", `
import sage_permgroup, _sage_characters
asked, traces = [], []
call, trace = sage_permgroup._call, _sage_characters._trace
def counted(query, **args):
    asked.append(args.get("what"))
    return call(query, **args)
def traced(m, spectrum):
    traces.append(m)
    return trace(m, spectrum)
sage_permgroup._call, _sage_characters._trace = counted, traced
T = CyclicPermutationGroup(240).character_table()
print(T.dimensions(), T.base_ring(), ["characters"] in asked, len(traces))
z = T[1, 1]
print(z.multiplicative_order(), len(set(T.column(1))), all(r[1]*r[238] == r[239] and r[0] == 1 for r in T.rows()), len(T.str().split(chr(10))))
for G in [PSL(2, 49), MathieuGroup(22), MathieuGroup(11), PermutationGroup([[(1,2,3,4)],[(1,3)],[(5,6,7,8)],[(5,7)]])]:
    del traces[:]
    T = G.character_table(); sizes = [int(c.cardinality()) for c in G.conjugacy_classes()]; n = int(G.order())
    values = set(x for r in T.rows() for x in r); place = {x: complex(x) for x in values}; rows = [[place[x] for x in r] for r in T.rows()]
    print(len(rows), sorted(T.column(0)), len(traces) <= len(values)*len(set(g.order() for g in G.conjugacy_classes_representatives())),
          all(abs(sum(x*y.conjugate()*s for x, y, s in zip(a, b, sizes)) - (n if i == j else 0)) < 1e-6*n for i, a in enumerate(rows) for j, b in enumerate(rows)))
`);
  assert.deepEqual(out.trim().split("\n").map((line) => line.replace(/^(\d+) \[.*\] /, "$1 ")), [
    "(240, 240) Cyclotomic Field of order 240 and degree 64 False 240",
    "2 240 True 240",
    "27 True True",
    "12 True True",
    "10 True True",
    "25 True True",
  ]);
});
