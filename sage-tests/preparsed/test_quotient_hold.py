# Generated from ../test_quotient_hold.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_7 = Integer(7); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_25 = Integer(25); _sage_const_2 = Integer(2); _sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_6 = Integer(6); _sage_const_125 = Integer(125); _sage_const_100 = Integer(100); _sage_const_9 = Integer(9); _sage_const_1p5 = RealNumber('1.5'); _sage_const_16 = Integer(16); _sage_const_8 = Integer(8); _sage_const_256 = Integer(256); _sage_const_60000 = Integer(60000); _sage_const_59999 = Integer(59999); _sage_const_300 = Integer(300); _sage_const_299 = Integer(299); _sage_const_3000000 = Integer(3000000)# Quotient rings, families, channels, LFSRs and KR crystals: the second round of
# the review of the audit fixes. The .out is Sage 10.10's.
def row(name, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, "->", r)

# the common parent of an LFSR's coefficients
f = GF(_sage_const_7 )(_sage_const_1 )
row("lfsr mixed", lambda: [lfsr_sequence([ZZ(_sage_const_1 ), f], [f, f], _sage_const_4 ), lfsr_sequence([f, ZZ(_sage_const_1 )], [f, f], _sage_const_4 ), lfsr_sequence([_sage_const_1 , f], [ZZ(_sage_const_1 ), ZZ(_sage_const_1 )], _sage_const_4 )])
row("lfsr parents", lambda: [parent(v) for v in lfsr_sequence([f, f], [ZZ(_sage_const_1 ), ZZ(_sage_const_1 )], _sage_const_4 )])
row("lfsr two fields", lambda: lfsr_sequence([f, GF(_sage_const_5 )(_sage_const_1 )], [f, f], _sage_const_1 ))
row("lfsr extension", lambda: lfsr_sequence([GF(_sage_const_5 )(_sage_const_1 ), GF(_sage_const_25 , 'z').gen()], [GF(_sage_const_5 )(_sage_const_1 ), GF(_sage_const_5 )(_sage_const_1 )], _sage_const_4 ))
row("lfsr QQ", lambda: lfsr_sequence([QQ(_sage_const_1 )/_sage_const_2 , f], [f, f], _sage_const_4 ))
row("lfsr ZZ", lambda: lfsr_sequence([_sage_const_1 , _sage_const_1 ], [f, f], _sage_const_4 ))
row("lfsr Zmod(4)", lambda: lfsr_sequence([Zmod(_sage_const_4 )(_sage_const_1 ), Zmod(_sage_const_4 )(_sage_const_1 )], [f, f], _sage_const_4 ))
for n in (_sage_const_0 , _sage_const_1 , _sage_const_2 , _sage_const_3 ):
    row("lfsr short key %d" % n, lambda: lfsr_sequence([f], [f, f], n))
row("lfsr long key", lambda: lfsr_sequence([f, f, f], [f, f], _sage_const_6 ))
row("lfsr no fill", lambda: lfsr_sequence([f, f], [], _sage_const_4 ))
row("lfsr no key", lambda: lfsr_sequence([], [f, f], _sage_const_1 ))
row("lfsr tuple", lambda: lfsr_sequence((f, f), (f, f), _sage_const_4 ))

# operands of a quotient ring from rings with more variables
R = PolynomialRing(QQ, 'x,y'); x, y = R.gens(); Q = R.quo([x**_sage_const_2 ]); a, b = Q.gens()
u, v, w = PolynomialRing(QQ, 'x,y,z').gens()
row("more variables", lambda: (a == u, u == a, a != u, a + u, u + a, a*(u + v), b - v, v - b, a == w - w + u, a == w, a == v))
row("more variables, x^2", lambda: (a + u**_sage_const_2 , a - a == u**_sage_const_2 ))
row("more variables ZZ", lambda: a + PolynomialRing(ZZ, 'x,y,z').gen(_sage_const_0 ))
row("more variables GF(7)", lambda: a + PolynomialRing(GF(_sage_const_7 ), 'x,y,z').gen(_sage_const_0 ))
R5 = PolynomialRing(GF(_sage_const_5 ), 'x,y'); Q5 = R5.quo([R5.gen(_sage_const_0 )**_sage_const_2 ]); a5 = Q5.gen(_sage_const_0 )
row("more variables GF(5)", lambda: (a5 == PolynomialRing(GF(_sage_const_5 ), 'x,y,z').gen(_sage_const_0 ), a5 + PolynomialRing(GF(_sage_const_5 ), 'x,y,z').gen(_sage_const_0 )))
for s in ('z,x,y', 'y,x,z', 'x,z,y', 'x,z', 'z,x', 'y,z', 'z,y', 'x,y,z,w', 'y', 'y,x', 'p,q'):
    g = PolynomialRing(QQ, s).gen(_sage_const_0 )
    row("variables " + s, lambda: (a + g, g*b))
    row("variables " + s + " ==", lambda: (a == g, g == a, b == g, g == b))

# 0/0
Z1 = R.quo([R(_sage_const_1 )])
for name, g in [("0/0", lambda: Q(_sage_const_0 )/Q(_sage_const_0 )), ("0/0 int", lambda: Q(_sage_const_0 )/_sage_const_0 ), ("0/0 left int", lambda: _sage_const_0 /Q(_sage_const_0 )), ("0/0 GF", lambda: Q5(_sage_const_0 )/Q5(_sage_const_0 )),
                ("0/x^2", lambda: Q(_sage_const_0 )/x**_sage_const_2 ), ("0/a^2", lambda: _sage_const_0 /(a*a)), ("0/0 zero ring", lambda: Z1(_sage_const_0 )/Z1(_sage_const_0 )), ("a/0", lambda: a/Q(_sage_const_0 )),
                ("0/a", lambda: Q(_sage_const_0 )/a), ("a/a", lambda: a/a), ("ab/a", lambda: a*b/a), ("~0", lambda: ~Q(_sage_const_0 )), ("0^-1", lambda: Q(_sage_const_0 )**-_sage_const_1 ), ("0^0", lambda: Q(_sage_const_0 )**_sage_const_0 )]:
    row(name, g)

# quotients of a ring with the variables in another order meet only when one ideal contains the other
S = PolynomialRing(QQ, 'y,x'); B = S.quo([S.gen(_sage_const_0 )]); same = S.quo([S.gen(_sage_const_1 )**_sage_const_2 ]); larger = S.quo([S.gen(_sage_const_1 )])
row("reordered ==", lambda: (b == B.zero(), B.zero() == b, b != B.zero(), Q(_sage_const_0 ) == B(_sage_const_0 ), Q(_sage_const_1 ) == B(_sage_const_1 )))
row("reordered +", lambda: b + B.zero())
row("reordered + rev", lambda: B.zero() + b)
row("reordered *", lambda: b*B.gen(_sage_const_1 ))
row("reordered same", lambda: (a + same.gen(_sage_const_1 ), a == same.gen(_sage_const_1 ), same.gen(_sage_const_1 ) == a, Q == same))
row("reordered larger", lambda: (a + larger.gen(_sage_const_0 ), b == larger.gen(_sage_const_0 ), larger.gen(_sage_const_0 ) == b))
row("same order", lambda: (a + R.quo([y]).gen(_sage_const_0 ), b == R.quo([y]).zero()))

# a quotient over GF(p) and the same one over GF(p^k)
z = GF(_sage_const_25 , 'z').gen(); H = PolynomialRing(GF(_sage_const_25 , 'z'), 'x,y'); b5 = Q5.gen(_sage_const_1 )
row("extension", lambda: ((a5 + z) - a5, a5 - (a5 + z), (a5 + z) - z == a5, a5 == (a5 + z) - z, Q5(_sage_const_0 ) == (a5 + z).parent()(_sage_const_0 )))
row("extension *", lambda: (a5*(a5 + z), (a5 + z)*a5, b5 + z*a5 + R5.gen(_sage_const_1 ), a5 + (z + _sage_const_1 )*b5, b5/(_sage_const_1  + z)))
row("extension hash", lambda: (hash((a5 + z) - z) == hash(a5), len({a5, (a5 + z) - z})))
row("extension parents", lambda: ((a5 + z).parent() == Q5, ((a5 + z) - a5).parent()))
row("extension polynomials", lambda: (a5 + z*H.gen(_sage_const_0 ), z*H.gen(_sage_const_0 ) + a5, a5 == H.gen(_sage_const_0 ), H.gen(_sage_const_0 ) == a5, a5 + PolynomialRing(GF(_sage_const_25 , 'z'), 'x').gen()))
row("extension quotients", lambda: (a5 + H.quo([H.gen(_sage_const_0 )]).gen(_sage_const_1 ), H.quo([H.gen(_sage_const_0 )]).gen(_sage_const_1 ) + a5))
row("extension not contained", lambda: a5 + H.quo([H.gen(_sage_const_1 )]).gen(_sage_const_0 ))
row("extension not contained ==", lambda: a5 == H.quo([H.gen(_sage_const_1 )]).gen(_sage_const_0 ))
row("two extensions", lambda: a5 + z + GF(_sage_const_125 , 't').gen())
K = NumberField(polygen(QQ)**_sage_const_2  + _sage_const_1 , 'i'); RK = PolynomialRing(K, 'x,y'); QK = RK.quo([RK.gen(_sage_const_0 )**_sage_const_2 ])
row("QQ and QQ(i)", lambda: (a == QK.gen(_sage_const_0 ), QK.gen(_sage_const_0 ) == a, a + K.gen()*QK.gen(_sage_const_1 )))
for s in ('p,q', 'z,x', 'y,x', 'x,y,z', 'y,z', 'x'):
    for base in (QQ, ZZ, K, GF(_sage_const_5 )):
        g = PolynomialRing(base, s).gen(_sage_const_0 )
        row("over QQ(i): %s over %s" % (s, base), lambda: (QK.gen(_sage_const_0 ) + g, QK.gen(_sage_const_0 ) == g, g == QK.gen(_sage_const_0 ), QK.gen(_sage_const_1 ) == g))
row("over QQ(i): ideals", lambda: (QK.ideal(QK.gen(_sage_const_0 )) == QK.gen(_sage_const_0 ), QK.ideal(QK.gen(_sage_const_0 )) == RK.gen(_sage_const_0 ), list((QK.ideal(QK.gen(_sage_const_0 ), QK.gen(_sage_const_1 ))*K.gen()).gens())))

# ideals of a quotient ring
import operator
D = Q.ideal(a); AB = Q.ideal(a, b); Z = Q.ideal(_sage_const_0 ); O = Q.ideal(_sage_const_1 )
Others = [("D", D), ("2D", Q.ideal(_sage_const_2 *a)), ("AB", AB), ("BA", Q.ideal(b, a)), ("Z", Z), ("O", O), ("other ring", R.quo([x]).ideal(_sage_const_0 )),
          ("a", a), ("b", b), ("x", x), ("0", _sage_const_0 ), ("2", _sage_const_2 ), ("1/2", QQ(_sage_const_1 )/_sage_const_2 ), ("None", None), ("str", "a"), ("list", [a])]
for n1, i1 in Others[:_sage_const_7 ]:
    for n2, i2 in Others:
        for op in ("eq", "ne", "lt", "le", "gt", "ge"):
            row("%s %s %s" % (n1, op, n2), lambda: getattr(operator, op)(i1, i2))
for n2, i2 in Others[_sage_const_7 :]:
    for op in ("eq", "ne"):
        row("%s %s D" % (n2, op), lambda: getattr(operator, op)(i2, D))
row("x <= D", lambda: (x <= D, x >= D, b <= D, a >= D))
row("ideal hash", lambda: (hash(D) == hash(Q.ideal(_sage_const_2 *a)), len({AB, Q.ideal(b, a), D})))
row("ideal bool", lambda: (bool(D), bool(Z)))
row("ideal sorted", lambda: [list(I.gens()) for I in sorted([AB, D, Z])])
for n1, i1 in [("D", D), ("AB", AB), ("Z", Z), ("O", O)]:
    for n2, i2 in [("D", D), ("AB", AB), ("Z", Z), ("a", a), ("b", b), ("x", x), ("y", y), ("2", _sage_const_2 ), ("1/2", QQ(_sage_const_1 )/_sage_const_2 )]:
        row("%s + %s" % (n1, n2), lambda: list((i1 + i2).gens()))
        row("%s * %s" % (n1, n2), lambda: list((i1*i2).gens()))
        if n2 != "2":
            row("%s + %s rev" % (n1, n2), lambda: list((i2 + i1).gens()))
        row("%s * %s rev" % (n1, n2), lambda: list((i2*i1).gens()))
    for e in (_sage_const_0 , _sage_const_1 , _sage_const_2 , _sage_const_3 , -_sage_const_1 , QQ(_sage_const_1 )/_sage_const_2 ):
        row("%s^%s" % (n1, e), lambda: list((i1**e).gens()))
row("ideal product", lambda: D*b)
row("ideal power", lambda: AB**_sage_const_2 )
row("ideal power 100", lambda: list((D**_sage_const_100 ).gens()))
row("ideal repeated", lambda: list((Q.ideal(b, b)*Q.ideal(b, _sage_const_0 , b)).gens()))
row("ideal sum", lambda: sum([D, Q.ideal(b)]))
row("ideal other ring +", lambda: D + R.quo([x]).ideal(_sage_const_0 ))
row("ideal string *", lambda: D*"a")

# channels keep the range they are given
V = VectorSpace(GF(_sage_const_7 ), _sage_const_4 )
for name, s in [("9/2", (_sage_const_1 , QQ(_sage_const_9 )/_sage_const_2 )), ("list", [_sage_const_1 , _sage_const_2 ]), ("tuple", (_sage_const_1 , _sage_const_2 )), ("list 9/2", [_sage_const_1 , QQ(_sage_const_9 )/_sage_const_2 ]), ("4", _sage_const_4 ), ("5", _sage_const_5 ), ("(0, 5)", (_sage_const_0 , _sage_const_5 )), ("1/2", (QQ(_sage_const_1 )/_sage_const_2 , _sage_const_2 )), ("one", (_sage_const_1 ,)), ("empty", ()), ("1.5", _sage_const_1p5 ), ("None", None)]:
    row("errors %s" % name, lambda: channels.ErrorErasureChannel(V, s, _sage_const_0 ).number_errors())
    row("erasures %s" % name, lambda: channels.ErrorErasureChannel(V, _sage_const_0 , s).number_erasures())
    row("static %s" % name, lambda: channels.StaticErrorRateChannel(V, s).number_errors())
row("errors and erasures", lambda: channels.ErrorErasureChannel(V, [_sage_const_1 , _sage_const_2 ], (_sage_const_1 , QQ(_sage_const_5 )/_sage_const_2 )))
row("transmit 1/2", lambda: channels.StaticErrorRateChannel(V, (QQ(_sage_const_1 )/_sage_const_2 , _sage_const_2 )).transmit(V.zero()))
row("transmit errors 1/2", lambda: channels.ErrorErasureChannel(V, (QQ(_sage_const_1 )/_sage_const_2 , _sage_const_2 ), _sage_const_0 ).transmit(V.zero()))
row("transmit erasures 3/2", lambda: channels.ErrorErasureChannel(V, _sage_const_0 , (_sage_const_1 , QQ(_sage_const_3 )/_sage_const_2 )).transmit(V.zero()))
row("transmit", lambda: channels.StaticErrorRateChannel(V, [_sage_const_4 , _sage_const_4 ]).transmit(V.zero()).hamming_weight())

# the subfield of a rank metric code
M = matrix(GF(_sage_const_16 , 'a'), [[_sage_const_1 ]])
for name, F in [("GF(2)", GF(_sage_const_2 )), ("GF(4)", GF(_sage_const_4 , 'b')), ("GF(16)", GF(_sage_const_16 , 'a')), ("GF(8)", GF(_sage_const_8 , 'b')), ("GF(3)", GF(_sage_const_3 )), ("GF(256)", GF(_sage_const_256 , 'b')),
                ("Zmod(1)", Zmod(_sage_const_1 )), ("Zmod(2)", Zmod(_sage_const_2 )), ("Zmod(4)", Zmod(_sage_const_4 )), ("Zmod(16)", Zmod(_sage_const_16 )), ("QQ", QQ), ("ZZ", ZZ), ("None", None)]:
    row("subfield " + name, lambda: codes.LinearRankMetricCode(M, F).extension_degree())
row("subfield generator ring", lambda: codes.LinearRankMetricCode(matrix(Zmod(_sage_const_4 ), [[_sage_const_1 ]]), Zmod(_sage_const_2 )))
row("subfield generator QQ", lambda: codes.LinearRankMetricCode(matrix(QQ, [[_sage_const_1 ]]), GF(_sage_const_2 )))

# families
def same(F1, F2):
    return F1 == F2, F2 == F1, F1 != F2, len({F1, F2})
C = Compositions
for k1, k2 in [(dict(length=_sage_const_2 ), dict(min_length=_sage_const_2 , max_length=_sage_const_2 )), (dict(length=_sage_const_2 , min_part=_sage_const_1 ), dict(length=_sage_const_2 )), (dict(min_part=_sage_const_1 ), dict()),
               (dict(min_part=_sage_const_1 , min_length=_sage_const_2 ), dict(min_length=_sage_const_2 )), (dict(min_length=_sage_const_1 ), dict()), (dict(min_length=_sage_const_0 ), dict()),
               (dict(min_length=_sage_const_0 , max_length=_sage_const_2 ), dict(max_length=_sage_const_2 )), (dict(min_length=_sage_const_1 , max_length=_sage_const_2 ), dict(max_length=_sage_const_2 )),
               (dict(max_part=_sage_const_4 ), dict()), (dict(length=_sage_const_2 , max_part=_sage_const_3 ), dict(length=_sage_const_2 )), (dict(length=_sage_const_2 , max_part=_sage_const_5 ), dict(length=_sage_const_2 , max_part=_sage_const_4 )),
               (dict(max_slope=_sage_const_0 ), dict()), (dict(length=_sage_const_2 , max_part=_sage_const_3 ), dict(max_part=_sage_const_3 , length=_sage_const_2 )), (dict(length=_sage_const_2 , min_length=_sage_const_2 ), dict(length=_sage_const_2 )),
               (dict(length=_sage_const_2 , max_part=_sage_const_3 ), dict(min_length=_sage_const_2 , max_length=_sage_const_2 , min_part=_sage_const_1 , max_part=_sage_const_3 ))]:
    row("compositions %s %s" % (k1, k2), lambda: same(C(_sage_const_4 , **k1), C(_sage_const_4 , **k2)))
row("compositions of 0", lambda: same(C(_sage_const_0 , length=_sage_const_0 ), C(_sage_const_0 , min_length=_sage_const_0 , max_length=_sage_const_0 )))
for name, c in [("3", lambda: Combinations(_sage_const_3 )), ("3,2", lambda: Combinations(_sage_const_3 , _sage_const_2 )), ("list", lambda: Combinations([_sage_const_1 , _sage_const_1 , _sage_const_2 ])), ("list,2", lambda: Combinations([_sage_const_1 , _sage_const_1 , _sage_const_2 ], _sage_const_2 ))]:
    row("combinations %s" % name, lambda: (c() == c(), c() != c()))
    row("combinations %s hash" % name, lambda: hash(c()))
    row("combinations %s set" % name, lambda: len({c(), c()}))
P = Partitions(_sage_const_4 , length=_sage_const_2 )
row("partition of a partition", lambda: (Partition(P[_sage_const_0 ]).parent() == P, Partition(P[_sage_const_0 ]) == P[_sage_const_0 ], Partition(Partitions(_sage_const_4 )[_sage_const_1 ]).parent()))
row("partition of a partition, all", lambda: (Partition(Partition([_sage_const_2 , _sage_const_1 ])).parent(), Partition(list(P[_sage_const_0 ])).parent(), Partitions()(P[_sage_const_0 ]).parent(), Partitions(_sage_const_4 )(P[_sage_const_0 ]).parent()))
row("partition of a composition", lambda: Partition(Compositions(_sage_const_3 )[_sage_const_0 ]).parent())

# counts with no choice, and Stirling numbers along the short side
row("stirling", lambda: stirling_number2(_sage_const_60000 , _sage_const_2 ) == _sage_const_2 **_sage_const_59999  - _sage_const_1 )
row("stirling sides", lambda: [[stirling_number2(n, k) for k in range(n + _sage_const_1 )] for n in range(_sage_const_9 )])
row("stirling large", lambda: (stirling_number2(_sage_const_300 , _sage_const_3 ) == (_sage_const_3 **_sage_const_299  - _sage_const_2 **_sage_const_300  + _sage_const_1 )//_sage_const_2 , stirling_number2(_sage_const_300 , _sage_const_299 ) == binomial(_sage_const_300 , _sage_const_2 )))
N = _sage_const_3000000 
row("one partition", lambda: [Partitions(N, length=_sage_const_1 ).cardinality(), Partitions(N, min_part=N).cardinality(), Partitions(N, max_length=_sage_const_1 ).cardinality()])
row("small shapes", lambda: [Partitions(n, min_part=i, max_part=j, min_length=k).cardinality() for n in range(_sage_const_1 , _sage_const_8 ) for i in range(_sage_const_1 , _sage_const_4 ) for j in range(i, _sage_const_4 ) for k in (_sage_const_1 , _sage_const_2 , _sage_const_3 )])
row("small shapes compositions", lambda: [Compositions(n, min_part=i, max_part=j, min_length=k).cardinality() for n in range(_sage_const_1 , _sage_const_8 ) for i in range(_sage_const_1 , _sage_const_4 ) for j in range(i, _sage_const_4 ) for k in (_sage_const_1 , _sage_const_2 , _sage_const_3 )])

# the KR crystals of type E6 whose classical components are B(0), B(Lambda_2), ...
for s in (_sage_const_1 , _sage_const_2 ):
    K = crystals.KirillovReshetikhin(['E', _sage_const_6 , _sage_const_1 ], _sage_const_2 , s)
    row("E6 2 %d" % s, lambda: (K, K.cardinality(), [g.weight() for g in K.module_generators], K.module_generator().weight()))
    row("E6 2 %d classical" % s, lambda: (K.classical_decomposition(), K.classical_decomposition().cardinality()))
K = crystals.KirillovReshetikhin(['E', _sage_const_6 , _sage_const_1 ], _sage_const_2 , _sage_const_1 )
row("E6 weights", lambda: [t.weight() for t in K.list()[:_sage_const_6 ]])
row("E6 weight sum", lambda: sum(t.weight() for t in K))

# each classical component is a crystal of its own, and its elements' parent
def par(t):
    return t.parent(), t.parent().cardinality()
for r, s in ((_sage_const_2 , _sage_const_1 ), (_sage_const_2 , _sage_const_2 ), (_sage_const_1 , _sage_const_1 ), (_sage_const_1 , _sage_const_2 ), (_sage_const_6 , _sage_const_1 )):
    K = crystals.KirillovReshetikhin(['E', _sage_const_6 , _sage_const_1 ], r, s); C = K.classical_decomposition(); G = C.module_generators; name = "E6 %d %d: " % (r, s)
    row(name + "sum", lambda: (C, C.cardinality(), len(C.list()), C.cartan_type(), C.index_set(), G))
    row(name + "component parents", lambda: [par(g) for g in G])
    row(name + "lift parents", lambda: [par(g.lift()) for g in K.module_generators])
    row(name + "lengths", lambda: [len(g) for g in G])
    row(name + "factors", lambda: [[par(t) for t in g] for g in G])
    row(name + "letters", lambda: [[[par(l) for l in t] for t in g] for g in G])
    row(name + "arrows", lambda: [[g.f(i) for i in range(_sage_const_1 , _sage_const_7 )] for g in G])
    row(name + "arrow parents", lambda: [par(g.f(i)) for g in G for i in range(_sage_const_1 , _sage_const_7 ) if g.f(i) is not None])
    row(name + "list", lambda: (C.list()[:_sage_const_5 ], C.list()[-_sage_const_1 ], C[_sage_const_1 ].parent()))
    row(name + "weights", lambda: [g.weight() for g in G])
    row(name + "highest weights", lambda: (C.highest_weight_vectors(), [g.parent().highest_weight_vectors() for g in G]))
    row(name + "equality", lambda: ([g.parent() == h.parent() for g in G for h in G], [g.parent() == C for g in G], [g == h for g in G for h in G]))
    row(name + "conversion", lambda: ([K(g) for g in G], [C(g) for g in G], [g in C for g in G], [K.retract(g) == h for g, h in zip(G, K.module_generators)]))
    row(name + "elements", lambda: [K(g).lift().parent() for g in G])
    if s == _sage_const_1 :
        row(name + "character", lambda: (C.character(WeylCharacterRing("E6")), C.digraph().order(), C.digraph().size()))
K = crystals.KirillovReshetikhin(['E', _sage_const_6 , _sage_const_1 ], _sage_const_2 , _sage_const_3 )
row("E6 2 3", lambda: [par(g)[_sage_const_1 ] for g in K.classical_decomposition().module_generators[:_sage_const_3 ]])
K = crystals.KirillovReshetikhin(['E', _sage_const_6 , _sage_const_1 ], _sage_const_1 , _sage_const_2 ); g = K.module_generators[_sage_const_0 ]
row("E6 1 2 made", lambda: (K(g), K(g) == g, K(g.lift()) == g))
K = crystals.KirillovReshetikhin(['E', _sage_const_6 , _sage_const_1 ], _sage_const_2 , _sage_const_1 ); g = K.module_generators[_sage_const_1 ]
row("E6 2 1 made", lambda: (K(g), K(g) == g, K(g.lift().f(_sage_const_2 )).parent()))