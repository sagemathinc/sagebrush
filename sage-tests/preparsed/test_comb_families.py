# Generated from ../test_comb_families.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_4 = Integer(4); _sage_const_3 = Integer(3); _sage_const_10 = Integer(10); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_5 = Integer(5); _sage_const_9 = Integer(9); _sage_const_12 = Integer(12); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_14 = Integer(14); _sage_const_8 = Integer(8); _sage_const_20 = Integer(20); _sage_const_30 = Integer(30); _sage_const_40 = Integer(40); _sage_const_2p5 = RealNumber('2.5')# Sage 10.10. Compare random elements by membership and round trip.
import sys
sys.tracebacklimit = int(_sage_const_0 )


def row(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)


def protocol(P):
    xs = P.list()
    return (P.cardinality(), P.an_element(), len(xs), xs == list(P),
            all(P.rank(x) == i and P.unrank(i) == x for i, x in enumerate(xs)),
            all(x in P and P.unrank(P.rank(x)) == x for x in
                [P.random_element() for i in range(_sage_const_4 )]))


row(lambda: (BinaryTree(), BinaryTree([]), BinaryTree([None, [[], None]])))
row(lambda: BinaryTree([None]))
row(lambda: protocol(BinaryTrees(_sage_const_3 )))
row(lambda: BinaryTrees(_sage_const_3 ).list())
row(lambda: BinaryTrees(_sage_const_10 ).cardinality())
row(lambda: SetPartitions([_sage_const_2 , _sage_const_3 , _sage_const_1 ]).list())
row(lambda: protocol(SetPartitions(_sage_const_4 )))
row(lambda: SetPartitions(_sage_const_4 , _sage_const_2 ).list())
row(lambda: list(OrderedSetPartitions(_sage_const_3 )))
row(lambda: protocol(OrderedSetPartitions(_sage_const_3 , _sage_const_2 )))
row(lambda: OrderedSetPartitions(_sage_const_4 , [_sage_const_1 , _sage_const_2 , _sage_const_1 ]).unrank(_sage_const_5 ))
row(lambda: (SetPartitions(_sage_const_0 ).list(), OrderedSetPartitions(_sage_const_0 ).list()))
row(lambda: IntegerVectors(_sage_const_3 , _sage_const_3 ).list())
row(lambda: protocol(IntegerVectors(_sage_const_4 , _sage_const_3 )))
row(lambda: IntegerVectors(_sage_const_4 , _sage_const_3 ).rank([_sage_const_1 , _sage_const_2 , _sage_const_1 ]))
row(lambda: IntegerVectors(_sage_const_9 , _sage_const_3 , min_part=_sage_const_1 , max_part=_sage_const_4 , inner=[_sage_const_2 , _sage_const_3 , _sage_const_1 ]).list())
row(lambda: IntegerVectors(_sage_const_4 , _sage_const_3 , outer=[_sage_const_2 , _sage_const_1 , _sage_const_2 ]).list())
row(lambda: IntegerVectors(_sage_const_5 , _sage_const_3 , min_part=_sage_const_2 ).list())
# Direct indexing before the canonical parent materializes its list.
row(lambda: IntegerVectors(_sage_const_0 , _sage_const_0 ).unrank(_sage_const_0 ))
row(lambda: IntegerVectors(_sage_const_0 , _sage_const_0 )[_sage_const_0 ])
row(lambda: IntegerVectors(_sage_const_0 , _sage_const_0 ).list())
row(lambda: [(P.rank(P.unrank(_sage_const_9 )), P.unrank(_sage_const_9 )) for P in (IntegerVectors(_sage_const_0 ), IntegerVectors(_sage_const_3 ))])
row(lambda: [list(P.first()) in P for P in (IntegerListsLex(_sage_const_4 , length=_sage_const_2 ),
                                            WeightedIntegerVectors(_sage_const_4 , [_sage_const_1 , _sage_const_2 ]), IntegerVectors(_sage_const_4 , _sage_const_2 ))])
row(lambda: WeightedIntegerVectors(_sage_const_12 , [_sage_const_2 , _sage_const_3 , _sage_const_5 ]).list())
row(lambda: WeightedIntegerVectors(_sage_const_4 , [_sage_const_1 , _sage_const_2 , _sage_const_1 ]).list())
row(lambda: protocol(WeightedIntegerVectors(_sage_const_6 , [_sage_const_2 , _sage_const_1 , _sage_const_3 ])))
row(lambda: IntegerListsLex(_sage_const_7 , length=_sage_const_3 , min_part=_sage_const_1 , max_part=_sage_const_4 , floor=[_sage_const_1 , _sage_const_3 , _sage_const_1 ]).list())
row(lambda: IntegerListsLex(_sage_const_2 , max_length=_sage_const_3 ).list())
row(lambda: IntegerListsLex(_sage_const_0 , length=_sage_const_2 ).list())
row(lambda: protocol(IntegerListsLex(_sage_const_5 , min_part=_sage_const_1 , max_slope=-_sage_const_1 )))
row(lambda: StandardTableaux([_sage_const_3 , _sage_const_2 ]).list())
row(lambda: protocol(StandardTableaux([_sage_const_3 , _sage_const_2 , _sage_const_1 ])))
row(lambda: protocol(StandardTableaux(_sage_const_4 )))
row(lambda: [AlternatingSignMatrices(i).cardinality() for i in range(_sage_const_6 )])
row(lambda: protocol(AlternatingSignMatrices(_sage_const_3 )))
row(lambda: [m.to_matrix().list() for m in AlternatingSignMatrices(_sage_const_3 )])
row(lambda: AlternatingSignMatrices(_sage_const_4 ).unrank(_sage_const_14 ))
row(lambda: [(P.cardinality(), len(list(P))) for P in [Posets(i) for i in range(_sage_const_6 )]])
row(lambda: protocol(Posets(_sage_const_3 )))
row(lambda: (Posets(_sage_const_8 ), Posets(_sage_const_8 ).cardinality(), Posets(_sage_const_8 ).unrank(_sage_const_20 )))


def qfacts():
    try:
        from sage.combinat.q_analogues import q_factorial
    except ModuleNotFoundError:
        # Plain CPython does not install the sage.* import shim.
        from _sage_families import q_factorial
    return q_factorial(_sage_const_0 ).parent(), q_factorial(_sage_const_4 ), [q_factorial(_sage_const_5 , i) for i in [-_sage_const_1 , _sage_const_0 , _sage_const_1 , _sage_const_2 , _sage_const_3 ]]


def powersums():
    p = SymmetricFunctions(QQ).powersum()
    f = (p.sum_of_terms([(Partition([_sage_const_2 ]), _sage_const_1 ), (Partition([_sage_const_1 , _sage_const_1 ]), _sage_const_1 )]) / _sage_const_2 )
    return p, f, f.expand(_sage_const_2 ), f.expand(_sage_const_2 )(x0=_sage_const_2 , x1=_sage_const_3 )


def pair_action(n):
    pairs = Subsets(range(_sage_const_1 , n + _sage_const_1 ), _sage_const_2 )
    def images(g):
        return [Set(g(i) for i in e) for e in pairs]
    S = SymmetricGroup(n)
    G = PermutationGroup([images(g) for g in S.gens()], domain=pairs)
    p = SymmetricFunctions(QQ).powersum()
    z = p.sum_of_terms((G(images(c.representative())).cycle_type(), c.cardinality())
                       for c in S.conjugacy_classes()) / factorial(n)
    a, b = QQ['a,b'].gens()
    f = z.expand(_sage_const_2 , [a, b])
    return f, f(a=_sage_const_1 , b=_sage_const_1 )


row(qfacts)
row(powersums)
row(lambda: pair_action(_sage_const_5 ))


# Construction, membership and rank need not accept the same inputs.
P = IntegerListsLex(_sage_const_3 , min_part=_sage_const_1 )
A = cartesian_product([P])
row(lambda: (P.rank(P([_sage_const_1 , _sage_const_2 ])), P([_sage_const_1 , _sage_const_2 ]) == P.unrank(_sage_const_2 )))
row(lambda: P([_sage_const_0 , _sage_const_3 ]))
row(lambda: A == cartesian_product([IntegerListsLex(_sage_const_3 , min_part=_sage_const_1 )]))
row(lambda: A.rank(A(([_sage_const_3 ],))))
row(lambda: IntegerListsLex(_sage_const_2 , min_part=_sage_const_1 , length=-_sage_const_1 ).list())
row(lambda: IntegerListsLex(_sage_const_2 , min_part=_sage_const_1 , min_length=-_sage_const_1 ).list())
row(lambda: IntegerVectors(_sage_const_2 , max_part=_sage_const_1 ).unrank(_sage_const_3 ))
row(lambda: IntegerVectors(_sage_const_2 , max_slope=_sage_const_0 ).cardinality())
row(lambda: IntegerVectors(_sage_const_0 , _sage_const_0 ).unrank(_sage_const_0 ))
row(lambda: IntegerVectors(_sage_const_0 , _sage_const_0 )[_sage_const_0 ])
V = IntegerVectors(_sage_const_3 , _sage_const_2 , max_part=_sage_const_2 )
W = WeightedIntegerVectors(_sage_const_2 , [_sage_const_1 , _sage_const_1 ])
row(lambda: (V.rank(V([_sage_const_2 , _sage_const_1 ])), W.rank(W([_sage_const_2 , _sage_const_0 ]))))
I = IntegerVectors(_sage_const_2 , _sage_const_2 )
L = IntegerListsLex(_sage_const_2 , length=_sage_const_2 )
row(lambda: (I.first() == L.first(), L.rank(I.first()), W.rank(I.first())))
row(lambda: [_sage_const_2 , _sage_const_0 , _sage_const_0 ] in IntegerListsLex(_sage_const_2 , max_slope=_sage_const_0 ))
row(lambda: IntegerListsLex(_sage_const_2 , max_part=_sage_const_0 ).list())
row(lambda: OrderedSetPartitions([_sage_const_10 , _sage_const_20 , _sage_const_30 , _sage_const_40 ], [_sage_const_1 , _sage_const_3 ]).first()[_sage_const_0 ])
row(lambda: BinaryTrees(_sage_const_1 )([]))
row(lambda: SetPartitions(_sage_const_3 )([[_sage_const_3 ], [_sage_const_1 , _sage_const_2 ]]))
row(lambda: OrderedSetPartitions(_sage_const_3 , _sage_const_2 )([[_sage_const_1 , _sage_const_2 ], [_sage_const_3 ]]))
T = StandardTableaux([_sage_const_2 , _sage_const_1 ])
row(lambda: T.first().parent() == T)
row(lambda: T.rank([[_sage_const_1 , _sage_const_3 ], [_sage_const_2 ]]))
M = AlternatingSignMatrices(_sage_const_2 )
row(lambda: M.first().to_matrix() in M)
row(lambda: [[_sage_const_1 , _sage_const_0 ], [_sage_const_0 , _sage_const_1 ]] in M)
row(lambda: Poset(([_sage_const_0 , _sage_const_1 ], [(_sage_const_0 , _sage_const_1 )])) in Posets(_sage_const_2 ))
row(lambda: len(set(Posets(_sage_const_3 ))))
row(lambda: (BinaryTree([]).parent() == BinaryTrees(), SetPartitions(_sage_const_3 ) == SetPartitions(_sage_const_3 ),
             IntegerVectors(_sage_const_2 , _sage_const_2 ) == IntegerVectors(_sage_const_2 , _sage_const_2 )))
p = SymmetricFunctions(QQ).powersum()
f = p.sum_of_terms([(Partition([_sage_const_2 ]), _sage_const_1 )])
row(lambda: f.expand(_sage_const_2 , 'a,b')(a=_sage_const_1 , b=_sage_const_2 ))
row(lambda: f.expand(_sage_const_2 , 'ab'))
row(lambda: f.expand(_sage_const_1 , 'z'))
row(lambda: (f / _sage_const_1  == f, p.sum_of_terms([]) == _sage_const_0 ))
row(lambda: f.expand(_sage_const_2 , ['a', 'a']))

row(lambda: (P([_sage_const_0 , _sage_const_3 ]) in P, P.rank([_sage_const_1 , _sage_const_2 ]), P([_sage_const_1 , _sage_const_2 ]).parent() == P))
row(lambda: IntegerListsLex(_sage_const_2 , length=_sage_const_2 ) == IntegerListsLex(_sage_const_2 , min_length=_sage_const_2 , max_length=_sage_const_2 ))
row(lambda: IntegerListsLex(_sage_const_2 , length=_sage_const_2 ) == IntegerListsLex(_sage_const_2 , length=_sage_const_2 , max_part=_sage_const_2 ))
row(lambda: ([_sage_const_2 , _sage_const_0 , _sage_const_0 ] in IntegerListsLex(_sage_const_2 , max_slope=_sage_const_0 , max_length=_sage_const_2 ),
             IntegerListsLex(_sage_const_2 , max_slope=_sage_const_0 ).list()))
U = IntegerVectors(_sage_const_2 , max_part=_sage_const_1 )
row(lambda: (U[:_sage_const_4 ], U.rank(U[_sage_const_3 ])))
row(lambda: IntegerVectors(_sage_const_2 , max_slope=_sage_const_0 )[:_sage_const_4 ])
row(lambda: IntegerVectors(_sage_const_2 , max_part=_sage_const_0 )[:_sage_const_2 ])
row(lambda: IntegerVectors(_sage_const_0 , _sage_const_0 , max_part=_sage_const_1 )[_sage_const_0 ])
row(lambda: (V.rank([_sage_const_2 , _sage_const_1 ]), W.rank([_sage_const_2 , _sage_const_0 ]), W([_sage_const_2 , _sage_const_0 ]).parent() == W))
row(lambda: BinaryTrees(_sage_const_2 )([]))
row(lambda: SetPartitions(_sage_const_3 )([[_sage_const_1 , _sage_const_2 ], [_sage_const_2 , _sage_const_3 ]]))
row(lambda: OrderedSetPartitions([_sage_const_10 , _sage_const_20 , _sage_const_30 , _sage_const_40 ], [_sage_const_1 , _sage_const_3 ]).list())
row(lambda: OrderedSetPartitions(_sage_const_3 , [_sage_const_1 , _sage_const_2 ])([[_sage_const_1 , _sage_const_2 ], [_sage_const_3 ]]))
row(lambda: (T.first() == [[_sage_const_1 , _sage_const_3 ], [_sage_const_2 ]], T.rank(Tableau([[_sage_const_1 , _sage_const_3 ], [_sage_const_2 ]])),
             StandardTableaux(_sage_const_3 ).unrank(_sage_const_1 ).parent() == T))
row(lambda: [x in M for x in ([[_sage_const_1 , _sage_const_1 ], [_sage_const_0 , _sage_const_0 ]], [[_sage_const_1 ]], [[_sage_const_2 , -_sage_const_1 ], [-_sage_const_1 , _sage_const_2 ]], [_sage_const_1 , _sage_const_0 , _sage_const_0 , _sage_const_1 ])])
row(lambda: all(m.to_matrix() in AlternatingSignMatrices(_sage_const_3 ) for m in AlternatingSignMatrices(_sage_const_3 )))
row(lambda: (Poset() in Posets(_sage_const_2 ), Posets(_sage_const_3 ).first() in Posets(_sage_const_2 )))
row(lambda: (len({P, IntegerListsLex(_sage_const_3 , min_part=_sage_const_1 )}), V == IntegerVectors(_sage_const_3 , _sage_const_2 ),
             SetPartitions(_sage_const_3 ) == OrderedSetPartitions(_sage_const_3 )))
row(lambda: (f.expand(_sage_const_2 , 'a, b'), f.expand(_sage_const_2 , 'aa'), f.expand(_sage_const_2 , 'xyz')))
row(lambda: (f == _sage_const_0 , f / _sage_const_2  == f, p.sum_of_terms([(Partition([]), _sage_const_2 )]) == _sage_const_2 ))
row(lambda: f.expand(_sage_const_2 , 'a,a'))

# Coercion and membership are separate from element equality.
row(lambda: W([_sage_const_2p5 , _sage_const_0 ]))
row(lambda: W(['2', _sage_const_0 ]))
row(lambda: [x in T for x in ([[_sage_const_1 , _sage_const_3 ], [_sage_const_2 ]], [(_sage_const_1 , _sage_const_3 ), (_sage_const_2 ,)], [[_sage_const_2 , _sage_const_3 ], [_sage_const_1 ]],
                              [[_sage_const_1 , _sage_const_2 ], [_sage_const_2 ]], [[_sage_const_1 , _sage_const_2 , _sage_const_3 ]])])
row(lambda: (T([[_sage_const_1 , _sage_const_3 ], [_sage_const_2 ]]).parent() == T, T.rank(T([[_sage_const_1 , _sage_const_3 ], [_sage_const_2 ]]))))
row(lambda: T([[_sage_const_2 , _sage_const_1 ], [_sage_const_3 ]]))
row(lambda: [x in OrderedSetPartitions(_sage_const_3 , _sage_const_2 ) for x in
             ([[_sage_const_1 ], [_sage_const_2 , _sage_const_3 ]], [frozenset([_sage_const_1 ]), frozenset([_sage_const_2 , _sage_const_3 ])], [{_sage_const_1 , _sage_const_2 }, {_sage_const_2 , _sage_const_3 }])])


# Subset labels must survive conversion to engine coordinates and back.
D = Subsets(_sage_const_3 , _sage_const_2 )
a, b, c = D
G = PermutationGroup([[b, c, a]], domain=D)
g = G.gen()
row(lambda: (G.is_transitive(D), G.is_primitive(D), g.tuple()))
row(lambda: G.stabilizer(a).order())
u = SymmetricGroup(_sage_const_3 )('(1,2,3)')
row(lambda: (g == u, u in G))
row(lambda: G([(a, b, c)]) == g)
row(lambda: G.subgroup([g]).gen()(a))
row(lambda: (g * PermutationGroup([[b, a, c]], domain=D).gen())(a))
row(lambda: (g.domain(), g.dict()[a], set(G.orbit(a)) == set(D), g(_sage_const_1 )))
row(lambda: (g in SymmetricGroup(_sage_const_3 ), G.identity() == SymmetricGroup(_sage_const_3 ).identity()))
row(lambda: (G((a, b, c)) == g, G([b, c, a]) == g, G.subgroup([g]) == G))
row(lambda: (G.stabilizer(a).identity()(b), (g * g.inverse())(b)))
H = PermutationGroup([[(a, b, c)]], domain=Subsets([_sage_const_3 , _sage_const_2 , _sage_const_1 ], _sage_const_2 ))
row(lambda: (H.gen() == g, g in H, (g * H.gen())(a)))

# Rank compares the tableau's tuple rows, while construction accepts lists too.
x = list(T.first())
row(lambda: (x in T, T.rank(x), T.rank(T(x))))
row(lambda: (T.rank(list(T[_sage_const_1 ])), T.rank(tuple(x)), T.rank([list(r) for r in x])))
y = [[_sage_const_1 , _sage_const_0 ], [_sage_const_0 , _sage_const_1 ]]
row(lambda: (y in M, M(y) == M.first(), M.rank(M(y))))
row(lambda: (M(y).parent() == M, M.rank(y), M([_sage_const_1 , _sage_const_0 , _sage_const_0 , _sage_const_1 ]) == M(M.first().to_matrix())))
row(lambda: M([[_sage_const_1 , _sage_const_1 ], [_sage_const_0 , _sage_const_0 ]]))

# A vector must be nonnegative even when construction skips the bounds.
row(lambda: IntegerVectors(_sage_const_3 , _sage_const_2 , max_part=_sage_const_2 )([-_sage_const_1 , _sage_const_4 ]))
row(lambda: IntegerVectors(_sage_const_3 , _sage_const_2 , max_part=_sage_const_2 )([_sage_const_0 , _sage_const_3 ]))
row(lambda: IntegerVectors(_sage_const_3 , min_part=_sage_const_2 )[:_sage_const_4 ])
row(lambda: IntegerVectors(_sage_const_3 , min_part=_sage_const_2 )[_sage_const_0 :_sage_const_4 ])
row(lambda: IntegerVectors(_sage_const_3 , _sage_const_2 , max_part=_sage_const_2 )[:_sage_const_4 ])
row(lambda: IntegerVectors(_sage_const_3 , max_part=_sage_const_0 ).unrank(_sage_const_1 ))
V = IntegerVectors(_sage_const_3 , _sage_const_2 , max_part=_sage_const_0 )
row(lambda: V.unrank(_sage_const_1 ))
row(lambda: V.list())
row(lambda: V.unrank(_sage_const_1 ))
row(lambda: [_sage_const_2 , _sage_const_1 ] in IntegerVectors(_sage_const_3 , outer=[_sage_const_2 , _sage_const_2 ]))
row(lambda: [_sage_const_2 , _sage_const_1 ] in IntegerVectors(_sage_const_3 , inner=[_sage_const_1 , _sage_const_1 ]))
V = IntegerVectors(_sage_const_3 , _sage_const_2 , inner=[_sage_const_1 , _sage_const_1 ])
row(lambda: ([_sage_const_1 ] in V, V.first() in V, V.rank(V.first())))

row(lambda: len({f, f / _sage_const_1 }))
row(lambda: len({f, f / _sage_const_2 , p.sum_of_terms([(Partition([_sage_const_2 ]), _sage_const_1 )])}))
row(lambda: f.expand(_sage_const_3 , ['z']))
row(lambda: f.expand(_sage_const_2 , ('z',)))
row(lambda: f.expand(_sage_const_3 , 'z'))

# Equality of groups, membership of generators and the product parent
# use different information about the domain and ambient group.
F = PermutationGroup([[(a, b, c)], [(a, b)]], domain=D)
G = PermutationGroup([[b, c, a]], domain=D)
h = F.stabilizer(a).gen()
row(lambda: (F.order(), (F.identity() * h).parent().order(), (h * F.identity()).parent().order()))
row(lambda: ((F.identity() * h).parent() is F, (h * F.identity()).parent() is F))
U = PermutationGroup(['(1,2,3)'])
row(lambda: (G == U, G.is_subgroup(U)))
row(lambda: (F.subgroup([G.gen()]) == G, F.subgroup([G.gen()]).gen() == G.gen()))
B = F.subgroup([G.gen()])
row(lambda: (G == B, B == F.subgroup([G.gen()**_sage_const_2 ]), G.subgroup([G.gen()]) == G))
row(lambda: (G.orbit(a), G.orbits()))
J = PermutationGroup([[b, c, a]], domain=D)
row(lambda: (J.orbit(a), J.orbit(b), J.orbits()))
row(lambda: (J.stabilizer(b).order(), J.orbit(c), J.orbit(a)))
row(lambda: G.gen()(Set([_sage_const_1 , _sage_const_4 ])))
row(lambda: (G.gen()(_sage_const_1 ), G.gen()('abcd'), G.gen()([_sage_const_1 , _sage_const_2 , _sage_const_3 ])))
row(lambda: G([a, b]))
row(lambda: (F([b, a])(c), F([b, a])(a)))
row(lambda: G([b, c]))
row(lambda: U.identity() * G.gen())
row(lambda: G.gen() * U.identity() == G.gen())

# A composite cycle distinguishes coercion from a point stabilizer.
D4 = Subsets(_sage_const_4 , _sage_const_1 )
i, j, k, l = D4
P4 = PermutationGroup([[(i, j, k, l)], [(i, j)]], domain=D4)
Q4 = PermutationGroup([[j, k, l, i]], domain=D4)
row(lambda: (P4.subgroup([Q4.gen()]) == Q4, Q4.orbit(i)))
row(lambda: (Q4.stabilizer(i).order(), Q4.orbit(j)))
row(lambda: len({p.sum_of_terms([]), _sage_const_0 }))

# A commutator compares by the group it generates, including within a series.
S = SymmetricGroup(_sage_const_3 )
row(lambda: (S.commutator() == U, U == S.commutator(), F.commutator() == G))
row(lambda: (S == PermutationGroup([(_sage_const_1 , _sage_const_2 , _sage_const_3 ), (_sage_const_1 , _sage_const_2 )]), S.subgroup(S.gens()) == S))
for K in (S, SymmetricGroup(_sage_const_4 ), AlternatingGroup(_sage_const_4 ), DihedralGroup(_sage_const_4 ), F):
    L = K.derived_series()
    row(lambda: [X.commutator() == Y for X, Y in zip(L, L[_sage_const_1 :])])

# Equal elements from different parents occupy one set entry.
A = PermutationGroup([(_sage_const_1 , _sage_const_3 )])
q = S('(1,3)')
row(lambda: (A.gen() in S, A.is_subgroup(S), q in A, S.is_subgroup(A)))
row(lambda: (A == S.stabilizer(_sage_const_2 ), A == S.subgroup([q]), A == S.stabilizer(_sage_const_1 )))
for K in (A, S.subgroup([q]), S.stabilizer(_sage_const_2 ), S.commutator()):
    t = K.gen()
    row(lambda: (t in S, K.is_subgroup(S), t == S(t), hash(t) == hash(S(t)), len({t, S(t)})))
row(lambda: (A.gen() == q, len({A.gen(), q, SymmetricGroup(_sage_const_4 )('(1,3)')})))

# Permutation-group equality is decided by the left operand, as in Sage:
# a subgroup compares its ambient, an ordinary group compares permutations.
# Row a == column b, both orders, 1 for True.
_S4 = SymmetricGroup(_sage_const_4 ); _A4 = AlternatingGroup(_sage_const_4 ); _S3 = SymmetricGroup(_sage_const_3 )
_eq = [
    _S4.subgroup([_S4('(1,2,3)')]), _A4.subgroup([_A4('(1,2,3)')]),
    PermutationGroup(['(1,2,3)']), PermutationGroup(['(1,2,3)'], domain=[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ]),
    _S3.commutator(), _S3.subgroup([_S3('(1,2,3)')]), _S4.stabilizer(_sage_const_4 ), _S3,
    _S4.stabilizer(_sage_const_2 ), _A4, _S4.derived_series()[_sage_const_1 ], PermutationGroup([(_sage_const_1 ,_sage_const_3 )]),
    _S3.subgroup([_S3('(1,3)')]), _S3.stabilizer(_sage_const_2 )]
for _a in _eq:
    print(''.join('1' if _a == _b else '.' for _b in _eq), ''.join('1' if _a != _b else '.' for _b in _eq))