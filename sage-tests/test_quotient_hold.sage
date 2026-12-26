# Quotient rings, families, channels, LFSRs and KR crystals: the second round of
# the review of the audit fixes. The .out is Sage 10.10's.
def row(name, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, "->", r)

# the common parent of an LFSR's coefficients
f = GF(7)(1)
row("lfsr mixed", lambda: [lfsr_sequence([ZZ(1), f], [f, f], 4), lfsr_sequence([f, ZZ(1)], [f, f], 4), lfsr_sequence([1, f], [ZZ(1), ZZ(1)], 4)])
row("lfsr parents", lambda: [parent(v) for v in lfsr_sequence([f, f], [ZZ(1), ZZ(1)], 4)])
row("lfsr two fields", lambda: lfsr_sequence([f, GF(5)(1)], [f, f], 1))
row("lfsr extension", lambda: lfsr_sequence([GF(5)(1), GF(25, 'z').gen()], [GF(5)(1), GF(5)(1)], 4))
row("lfsr QQ", lambda: lfsr_sequence([QQ(1)/2, f], [f, f], 4))
row("lfsr ZZ", lambda: lfsr_sequence([1, 1], [f, f], 4))
row("lfsr Zmod(4)", lambda: lfsr_sequence([Zmod(4)(1), Zmod(4)(1)], [f, f], 4))
for n in (0, 1, 2, 3):
    row("lfsr short key %d" % n, lambda: lfsr_sequence([f], [f, f], n))
row("lfsr long key", lambda: lfsr_sequence([f, f, f], [f, f], 6))
row("lfsr no fill", lambda: lfsr_sequence([f, f], [], 4))
row("lfsr no key", lambda: lfsr_sequence([], [f, f], 1))
row("lfsr tuple", lambda: lfsr_sequence((f, f), (f, f), 4))

# operands of a quotient ring from rings with more variables
R = PolynomialRing(QQ, 'x,y'); x, y = R.gens(); Q = R.quo([x**2]); a, b = Q.gens()
u, v, w = PolynomialRing(QQ, 'x,y,z').gens()
row("more variables", lambda: (a == u, u == a, a != u, a + u, u + a, a*(u + v), b - v, v - b, a == w - w + u, a == w, a == v))
row("more variables, x^2", lambda: (a + u**2, a - a == u**2))
row("more variables ZZ", lambda: a + PolynomialRing(ZZ, 'x,y,z').gen(0))
row("more variables GF(7)", lambda: a + PolynomialRing(GF(7), 'x,y,z').gen(0))
R5 = PolynomialRing(GF(5), 'x,y'); Q5 = R5.quo([R5.gen(0)**2]); a5 = Q5.gen(0)
row("more variables GF(5)", lambda: (a5 == PolynomialRing(GF(5), 'x,y,z').gen(0), a5 + PolynomialRing(GF(5), 'x,y,z').gen(0)))
for s in ('z,x,y', 'y,x,z', 'x,z,y', 'x,z', 'z,x', 'y,z', 'z,y', 'x,y,z,w', 'y', 'y,x', 'p,q'):
    g = PolynomialRing(QQ, s).gen(0)
    row("variables " + s, lambda: (a + g, g*b))
    row("variables " + s + " ==", lambda: (a == g, g == a, b == g, g == b))

# 0/0
Z1 = R.quo([R(1)])
for name, g in [("0/0", lambda: Q(0)/Q(0)), ("0/0 int", lambda: Q(0)/0), ("0/0 left int", lambda: 0/Q(0)), ("0/0 GF", lambda: Q5(0)/Q5(0)),
                ("0/x^2", lambda: Q(0)/x**2), ("0/a^2", lambda: 0/(a*a)), ("0/0 zero ring", lambda: Z1(0)/Z1(0)), ("a/0", lambda: a/Q(0)),
                ("0/a", lambda: Q(0)/a), ("a/a", lambda: a/a), ("ab/a", lambda: a*b/a), ("~0", lambda: ~Q(0)), ("0^-1", lambda: Q(0)**-1), ("0^0", lambda: Q(0)**0)]:
    row(name, g)

# quotients of a ring with the variables in another order meet only when one ideal contains the other
S = PolynomialRing(QQ, 'y,x'); B = S.quo([S.gen(0)]); same = S.quo([S.gen(1)**2]); larger = S.quo([S.gen(1)])
row("reordered ==", lambda: (b == B.zero(), B.zero() == b, b != B.zero(), Q(0) == B(0), Q(1) == B(1)))
row("reordered +", lambda: b + B.zero())
row("reordered + rev", lambda: B.zero() + b)
row("reordered *", lambda: b*B.gen(1))
row("reordered same", lambda: (a + same.gen(1), a == same.gen(1), same.gen(1) == a, Q == same))
row("reordered larger", lambda: (a + larger.gen(0), b == larger.gen(0), larger.gen(0) == b))
row("same order", lambda: (a + R.quo([y]).gen(0), b == R.quo([y]).zero()))

# a quotient over GF(p) and the same one over GF(p^k)
z = GF(25, 'z').gen(); H = PolynomialRing(GF(25, 'z'), 'x,y'); b5 = Q5.gen(1)
row("extension", lambda: ((a5 + z) - a5, a5 - (a5 + z), (a5 + z) - z == a5, a5 == (a5 + z) - z, Q5(0) == (a5 + z).parent()(0)))
row("extension *", lambda: (a5*(a5 + z), (a5 + z)*a5, b5 + z*a5 + R5.gen(1), a5 + (z + 1)*b5, b5/(1 + z)))
row("extension hash", lambda: (hash((a5 + z) - z) == hash(a5), len({a5, (a5 + z) - z})))
row("extension parents", lambda: ((a5 + z).parent() == Q5, ((a5 + z) - a5).parent()))
row("extension polynomials", lambda: (a5 + z*H.gen(0), z*H.gen(0) + a5, a5 == H.gen(0), H.gen(0) == a5, a5 + PolynomialRing(GF(25, 'z'), 'x').gen()))
row("extension quotients", lambda: (a5 + H.quo([H.gen(0)]).gen(1), H.quo([H.gen(0)]).gen(1) + a5))
row("extension not contained", lambda: a5 + H.quo([H.gen(1)]).gen(0))
row("extension not contained ==", lambda: a5 == H.quo([H.gen(1)]).gen(0))
row("two extensions", lambda: a5 + z + GF(125, 't').gen())
K = NumberField(polygen(QQ)**2 + 1, 'i'); RK = PolynomialRing(K, 'x,y'); QK = RK.quo([RK.gen(0)**2])
row("QQ and QQ(i)", lambda: (a == QK.gen(0), QK.gen(0) == a, a + K.gen()*QK.gen(1)))
for s in ('p,q', 'z,x', 'y,x', 'x,y,z', 'y,z', 'x'):
    for base in (QQ, ZZ, K, GF(5)):
        g = PolynomialRing(base, s).gen(0)
        row("over QQ(i): %s over %s" % (s, base), lambda: (QK.gen(0) + g, QK.gen(0) == g, g == QK.gen(0), QK.gen(1) == g))
row("over QQ(i): ideals", lambda: (QK.ideal(QK.gen(0)) == QK.gen(0), QK.ideal(QK.gen(0)) == RK.gen(0), list((QK.ideal(QK.gen(0), QK.gen(1))*K.gen()).gens())))

# ideals of a quotient ring
import operator
D = Q.ideal(a); AB = Q.ideal(a, b); Z = Q.ideal(0); O = Q.ideal(1)
Others = [("D", D), ("2D", Q.ideal(2*a)), ("AB", AB), ("BA", Q.ideal(b, a)), ("Z", Z), ("O", O), ("other ring", R.quo([x]).ideal(0)),
          ("a", a), ("b", b), ("x", x), ("0", 0), ("2", 2), ("1/2", QQ(1)/2), ("None", None), ("str", "a"), ("list", [a])]
for n1, i1 in Others[:7]:
    for n2, i2 in Others:
        for op in ("eq", "ne", "lt", "le", "gt", "ge"):
            row("%s %s %s" % (n1, op, n2), lambda: getattr(operator, op)(i1, i2))
for n2, i2 in Others[7:]:
    for op in ("eq", "ne"):
        row("%s %s D" % (n2, op), lambda: getattr(operator, op)(i2, D))
row("x <= D", lambda: (x <= D, x >= D, b <= D, a >= D))
row("ideal hash", lambda: (hash(D) == hash(Q.ideal(2*a)), len({AB, Q.ideal(b, a), D})))
row("ideal bool", lambda: (bool(D), bool(Z)))
row("ideal sorted", lambda: [list(I.gens()) for I in sorted([AB, D, Z])])
for n1, i1 in [("D", D), ("AB", AB), ("Z", Z), ("O", O)]:
    for n2, i2 in [("D", D), ("AB", AB), ("Z", Z), ("a", a), ("b", b), ("x", x), ("y", y), ("2", 2), ("1/2", QQ(1)/2)]:
        row("%s + %s" % (n1, n2), lambda: list((i1 + i2).gens()))
        row("%s * %s" % (n1, n2), lambda: list((i1*i2).gens()))
        if n2 != "2":
            row("%s + %s rev" % (n1, n2), lambda: list((i2 + i1).gens()))
        row("%s * %s rev" % (n1, n2), lambda: list((i2*i1).gens()))
    for e in (0, 1, 2, 3, -1, QQ(1)/2):
        row("%s^%s" % (n1, e), lambda: list((i1**e).gens()))
row("ideal product", lambda: D*b)
row("ideal power", lambda: AB**2)
row("ideal power 100", lambda: list((D**100).gens()))
row("ideal repeated", lambda: list((Q.ideal(b, b)*Q.ideal(b, 0, b)).gens()))
row("ideal sum", lambda: sum([D, Q.ideal(b)]))
row("ideal other ring +", lambda: D + R.quo([x]).ideal(0))
row("ideal string *", lambda: D*"a")

# channels keep the range they are given
V = VectorSpace(GF(7), 4)
for name, s in [("9/2", (1, QQ(9)/2)), ("list", [1, 2]), ("tuple", (1, 2)), ("list 9/2", [1, QQ(9)/2]), ("4", 4), ("5", 5), ("(0, 5)", (0, 5)), ("1/2", (QQ(1)/2, 2)), ("one", (1,)), ("empty", ()), ("1.5", 1.5), ("None", None)]:
    row("errors %s" % name, lambda: channels.ErrorErasureChannel(V, s, 0).number_errors())
    row("erasures %s" % name, lambda: channels.ErrorErasureChannel(V, 0, s).number_erasures())
    row("static %s" % name, lambda: channels.StaticErrorRateChannel(V, s).number_errors())
row("errors and erasures", lambda: channels.ErrorErasureChannel(V, [1, 2], (1, QQ(5)/2)))
row("transmit 1/2", lambda: channels.StaticErrorRateChannel(V, (QQ(1)/2, 2)).transmit(V.zero()))
row("transmit errors 1/2", lambda: channels.ErrorErasureChannel(V, (QQ(1)/2, 2), 0).transmit(V.zero()))
row("transmit erasures 3/2", lambda: channels.ErrorErasureChannel(V, 0, (1, QQ(3)/2)).transmit(V.zero()))
row("transmit", lambda: channels.StaticErrorRateChannel(V, [4, 4]).transmit(V.zero()).hamming_weight())

# the subfield of a rank metric code
M = matrix(GF(16, 'a'), [[1]])
for name, F in [("GF(2)", GF(2)), ("GF(4)", GF(4, 'b')), ("GF(16)", GF(16, 'a')), ("GF(8)", GF(8, 'b')), ("GF(3)", GF(3)), ("GF(256)", GF(256, 'b')),
                ("Zmod(1)", Zmod(1)), ("Zmod(2)", Zmod(2)), ("Zmod(4)", Zmod(4)), ("Zmod(16)", Zmod(16)), ("QQ", QQ), ("ZZ", ZZ), ("None", None)]:
    row("subfield " + name, lambda: codes.LinearRankMetricCode(M, F).extension_degree())
row("subfield generator ring", lambda: codes.LinearRankMetricCode(matrix(Zmod(4), [[1]]), Zmod(2)))
row("subfield generator QQ", lambda: codes.LinearRankMetricCode(matrix(QQ, [[1]]), GF(2)))

# families
def same(F1, F2):
    return F1 == F2, F2 == F1, F1 != F2, len({F1, F2})
C = Compositions
for k1, k2 in [(dict(length=2), dict(min_length=2, max_length=2)), (dict(length=2, min_part=1), dict(length=2)), (dict(min_part=1), dict()),
               (dict(min_part=1, min_length=2), dict(min_length=2)), (dict(min_length=1), dict()), (dict(min_length=0), dict()),
               (dict(min_length=0, max_length=2), dict(max_length=2)), (dict(min_length=1, max_length=2), dict(max_length=2)),
               (dict(max_part=4), dict()), (dict(length=2, max_part=3), dict(length=2)), (dict(length=2, max_part=5), dict(length=2, max_part=4)),
               (dict(max_slope=0), dict()), (dict(length=2, max_part=3), dict(max_part=3, length=2)), (dict(length=2, min_length=2), dict(length=2)),
               (dict(length=2, max_part=3), dict(min_length=2, max_length=2, min_part=1, max_part=3))]:
    row("compositions %s %s" % (k1, k2), lambda: same(C(4, **k1), C(4, **k2)))
row("compositions of 0", lambda: same(C(0, length=0), C(0, min_length=0, max_length=0)))
for name, c in [("3", lambda: Combinations(3)), ("3,2", lambda: Combinations(3, 2)), ("list", lambda: Combinations([1, 1, 2])), ("list,2", lambda: Combinations([1, 1, 2], 2))]:
    row("combinations %s" % name, lambda: (c() == c(), c() != c()))
    row("combinations %s hash" % name, lambda: hash(c()))
    row("combinations %s set" % name, lambda: len({c(), c()}))
P = Partitions(4, length=2)
row("partition of a partition", lambda: (Partition(P[0]).parent() == P, Partition(P[0]) == P[0], Partition(Partitions(4)[1]).parent()))
row("partition of a partition, all", lambda: (Partition(Partition([2, 1])).parent(), Partition(list(P[0])).parent(), Partitions()(P[0]).parent(), Partitions(4)(P[0]).parent()))
row("partition of a composition", lambda: Partition(Compositions(3)[0]).parent())

# counts with no choice, and Stirling numbers along the short side
row("stirling", lambda: stirling_number2(60000, 2) == 2**59999 - 1)
row("stirling sides", lambda: [[stirling_number2(n, k) for k in range(n + 1)] for n in range(9)])
row("stirling large", lambda: (stirling_number2(300, 3) == (3**299 - 2**300 + 1)//2, stirling_number2(300, 299) == binomial(300, 2)))
N = 3000000
row("one partition", lambda: [Partitions(N, length=1).cardinality(), Partitions(N, min_part=N).cardinality(), Partitions(N, max_length=1).cardinality()])
row("small shapes", lambda: [Partitions(n, min_part=i, max_part=j, min_length=k).cardinality() for n in range(1, 8) for i in range(1, 4) for j in range(i, 4) for k in (1, 2, 3)])
row("small shapes compositions", lambda: [Compositions(n, min_part=i, max_part=j, min_length=k).cardinality() for n in range(1, 8) for i in range(1, 4) for j in range(i, 4) for k in (1, 2, 3)])

# the KR crystals of type E6 whose classical components are B(0), B(Lambda_2), ...
for s in (1, 2):
    K = crystals.KirillovReshetikhin(['E', 6, 1], 2, s)
    row("E6 2 %d" % s, lambda: (K, K.cardinality(), [g.weight() for g in K.module_generators], K.module_generator().weight()))
    row("E6 2 %d classical" % s, lambda: (K.classical_decomposition(), K.classical_decomposition().cardinality()))
K = crystals.KirillovReshetikhin(['E', 6, 1], 2, 1)
row("E6 weights", lambda: [t.weight() for t in K.list()[:6]])
row("E6 weight sum", lambda: sum(t.weight() for t in K))

# each classical component is a crystal of its own, and its elements' parent
def par(t):
    return t.parent(), t.parent().cardinality()
for r, s in ((2, 1), (2, 2), (1, 1), (1, 2), (6, 1)):
    K = crystals.KirillovReshetikhin(['E', 6, 1], r, s); C = K.classical_decomposition(); G = C.module_generators; name = "E6 %d %d: " % (r, s)
    row(name + "sum", lambda: (C, C.cardinality(), len(C.list()), C.cartan_type(), C.index_set(), G))
    row(name + "component parents", lambda: [par(g) for g in G])
    row(name + "lift parents", lambda: [par(g.lift()) for g in K.module_generators])
    row(name + "lengths", lambda: [len(g) for g in G])
    row(name + "factors", lambda: [[par(t) for t in g] for g in G])
    row(name + "letters", lambda: [[[par(l) for l in t] for t in g] for g in G])
    row(name + "arrows", lambda: [[g.f(i) for i in range(1, 7)] for g in G])
    row(name + "arrow parents", lambda: [par(g.f(i)) for g in G for i in range(1, 7) if g.f(i) is not None])
    row(name + "list", lambda: (C.list()[:5], C.list()[-1], C[1].parent()))
    row(name + "weights", lambda: [g.weight() for g in G])
    row(name + "highest weights", lambda: (C.highest_weight_vectors(), [g.parent().highest_weight_vectors() for g in G]))
    row(name + "equality", lambda: ([g.parent() == h.parent() for g in G for h in G], [g.parent() == C for g in G], [g == h for g in G for h in G]))
    row(name + "conversion", lambda: ([K(g) for g in G], [C(g) for g in G], [g in C for g in G], [K.retract(g) == h for g, h in zip(G, K.module_generators)]))
    row(name + "elements", lambda: [K(g).lift().parent() for g in G])
    if s == 1:
        row(name + "character", lambda: (C.character(WeylCharacterRing("E6")), C.digraph().order(), C.digraph().size()))
K = crystals.KirillovReshetikhin(['E', 6, 1], 2, 3)
row("E6 2 3", lambda: [par(g)[1] for g in K.classical_decomposition().module_generators[:3]])
K = crystals.KirillovReshetikhin(['E', 6, 1], 1, 2); g = K.module_generators[0]
row("E6 1 2 made", lambda: (K(g), K(g) == g, K(g.lift()) == g))
K = crystals.KirillovReshetikhin(['E', 6, 1], 2, 1); g = K.module_generators[1]
row("E6 2 1 made", lambda: (K(g), K(g) == g, K(g.lift().f(2)).parent()))
