# Generated from ../test_enum_backlog.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_6 = Integer(6); _sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_4 = Integer(4); _sage_const_28 = Integer(28); _sage_const_33 = Integer(33); _sage_const_8 = Integer(8); _sage_const_10 = Integer(10); _sage_const_11 = Integer(11); _sage_const_9 = Integer(9); _sage_const_150 = Integer(150); _sage_const_155 = Integer(155); _sage_const_20 = Integer(20)# Sage 10.10. For the marked rows, .out uses fresh Sage lookups even
# after list() or a full slice. Sage's cache can switch unrank to list
# order without switching rank. Sagebrush keeps the fresh inverse pair.
import itertools
import sys
sys.tracebacklimit = int(_sage_const_0 )


def row(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)


def attempt(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__


def multiset():
    P = Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ])
    before = list(P)
    xs = P.list()
    return before, xs, P.unrank(_sage_const_0 ), attempt(lambda: P.unrank(-_sage_const_1 ))


def roundtrip():
    P = Permutations([_sage_const_3 , _sage_const_1 , _sage_const_3 , _sage_const_2 ])
    xs = P.list()
    return (all(P.unrank(i) == x for i, x in enumerate(xs)),
            [P.rank(x) for x in xs])


def groups(n):
    G = SymmetricGroup(n)
    xs = list(G)
    return xs == G.list(), len(set(xs)), xs[:_sage_const_6 ], xs[-_sage_const_1 ]


def mapped():
    F = Family([_sage_const_3 , _sage_const_1 ], lambda i: i*i)
    G = F.map(lambda x: x+_sage_const_1 )
    return G.keys(), G.list(), Family(IntegerRange(oo)).map(lambda x: x+_sage_const_1 )[_sage_const_5 ]


def product():
    return cartesian_product([IntegerRange(_sage_const_2 ), IntegerRange(_sage_const_5 , _sage_const_7 )])


def cached():
    P = product()
    xs = P.list()
    xs.pop()
    return P.unrank(-_sage_const_1 ), P.unrank(-_sage_const_4 ), P.unrank(-_sage_const_1 ).parent() is P


def tagged():
    return DisjointUnionEnumeratedSets([IntegerRange(_sage_const_2 ), IntegerRange(_sage_const_5 , _sage_const_7 )], keepkey=True)


P = Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ])
row(lambda: (P.unrank(_sage_const_0 ), P.rank(P.unrank(_sage_const_0 ))))
row(lambda: Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ]).first())
# After P.list(), Sage 10.10 unrank(0), unrank(-1) -> [2,2,1], [1,2,2].
# Sagebrush (fresh) -> [1,2,2], ValueError. Both list [221, 212, 122].
row(multiset)
# After listing Sage gives True, Sagebrush False. Both rank by value.
row(roundtrip)
row(lambda: [Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_2 ).unrank(i) for i in range(_sage_const_3 )])
row(lambda: list(SymmetricGroup(_sage_const_3 )))
row(lambda: list(SymmetricGroup(_sage_const_4 )))
row(lambda: [groups(n) for n in (_sage_const_0 , _sage_const_1 , _sage_const_2 , _sage_const_5 )])
row(lambda: list(itertools.islice(SymmetricGroup(_sage_const_6 ), _sage_const_28 , _sage_const_33 )))
row(lambda: [CyclicPermutationGroup(n).an_element() for n in range(_sage_const_1 , _sage_const_6 )])
row(lambda: [AlternatingGroup(n).an_element() for n in range(_sage_const_8 )])
row(lambda: (IntegerListsLex(_sage_const_3 , length=_sage_const_2 ).cardinality(), IntegerListsLex(_sage_const_3 , length=_sage_const_2 ).list()))
row(lambda: Family([_sage_const_10 , _sage_const_11 ]).map(lambda i: i+_sage_const_1 ).list())
row(mapped)
row(lambda: Family([_sage_const_10 , _sage_const_11 ]).inverse_family())
row(lambda: (Family([_sage_const_1 , _sage_const_1 ]).inverse_family(), Family([_sage_const_3 , _sage_const_1 ], lambda i: i*i).inverse_family()))
row(lambda: [P.is_finite() for P in (IntegerRange(oo), IntegerRange(_sage_const_2 ), IntegerRange(_sage_const_0 ), product())])
row(lambda: (FiniteEnumeratedSet([_sage_const_1 , _sage_const_2 ]).last(), IntegerRange(_sage_const_9 , _sage_const_0 , -_sage_const_2 ).last(), product().last()))
row(lambda: FiniteEnumeratedSet([]).last())
row(lambda: product().cartesian_projection(_sage_const_1 )(product().first()))
row(lambda: product().cartesian_projection(-_sage_const_1 ))
row(lambda: product().unrank(-_sage_const_1 ))
row(cached)
row(lambda: (IntegerRange(_sage_const_0 ) == FiniteEnumeratedSet([]), IntegerRange(_sage_const_0 ) == IntegerRange(_sage_const_3 , _sage_const_3 )))
row(lambda: (Family(FiniteEnumeratedSet([_sage_const_1 , _sage_const_2 ]))[:_sage_const_2 ], FiniteEnumeratedSet([_sage_const_1 , _sage_const_2 ])[:_sage_const_2 ]))
row(lambda: Family([_sage_const_10 , _sage_const_11 ])(_sage_const_10 ))
row(lambda: ((_sage_const_1 , _sage_const_5 , _sage_const_0 ) in tagged(), (_sage_const_1 , _sage_const_0 , _sage_const_5 ) in tagged(), [_sage_const_1 , _sage_const_5 ] in tagged()))
row(lambda: (_sage_const_1 ,) in tagged())
row(lambda: cartesian_product([[], IntegerRange(oo)]).first())
row(lambda: cartesian_product([IntegerRange(oo)]*_sage_const_2 )[_sage_const_3 ])
row(lambda: Family([_sage_const_3 , _sage_const_1 ]).map(f=lambda i: _sage_const_2 *i))


def mapped_products():
    F = Family(IntegerRange(_sage_const_3 ))
    A = cartesian_product([F.map(lambda x: x+_sage_const_1 )])
    B = cartesian_product([F.map(lambda x: x+_sage_const_2 )])
    return A.list(), B.list()


def endpoints():
    P = cartesian_product([Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ]), [_sage_const_0 ]])
    return P.first(), P.last(), P.list()[-_sage_const_1 ]


def listed(P, i):
    xs = P.list()
    return xs, P.unrank(i)


row(mapped_products)
# After listing [a,1,a] for a=3,4,5, cached Sage 10.10 looks up [a,a,1]
# via P.unrank, Family(P)[0] and the first factor of C.unrank.
# Sagebrush keeps [1,a,a] for all three. The listed first stays [a,a,1].
row(lambda: (Permutations([_sage_const_3 , _sage_const_1 , _sage_const_3 ]).list()[_sage_const_0 ], Permutations([_sage_const_3 , _sage_const_1 , _sage_const_3 ]).unrank(_sage_const_0 )))
row(lambda: (Permutations([_sage_const_4 , _sage_const_1 , _sage_const_4 ]).list()[_sage_const_0 ], Family(Permutations([_sage_const_4 , _sage_const_1 , _sage_const_4 ]))[_sage_const_0 ]))
row(lambda: (Permutations([_sage_const_5 , _sage_const_1 , _sage_const_5 ]).list()[_sage_const_0 ], cartesian_product([Permutations([_sage_const_5 , _sage_const_1 , _sage_const_5 ]), [_sage_const_0 ]]).unrank(_sage_const_0 )))
row(endpoints)
row(lambda: (Permutations([_sage_const_3 , _sage_const_2 , _sage_const_3 ]).first(), Permutations([_sage_const_3 , _sage_const_2 , _sage_const_3 ]).last()))
row(lambda: Permutations([_sage_const_1 , "x", _sage_const_1 ]).unrank(_sage_const_0 ))
row(lambda: Permutations([_sage_const_1 , "x", _sage_const_1 ]).unrank(-_sage_const_1 ))
# Cached Sage 10.10 unrank -> [1,1,'x'], [1,2]. Fresh/Sagebrush ->
# TypeError (incomparable values), ValueError (negative partial rank).
row(lambda: listed(Permutations([_sage_const_1 , "x", _sage_const_1 ]), _sage_const_0 ))
row(lambda: listed(Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_2 ), -_sage_const_1 ))
row(lambda: listed(Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_2 ), -_sage_const_4 ))
row(lambda: listed(Permutations([_sage_const_3 , _sage_const_1 , _sage_const_3 ]), _sage_const_3 ))
row(lambda: listed(product(), -_sage_const_5 ))
row(lambda: Family([]).last())
row(lambda: DisjointUnionEnumeratedSets([IntegerRange(_sage_const_0 )]).last())
row(lambda: cartesian_product([Family([_sage_const_3 , _sage_const_1 , _sage_const_3 ], lambda i: i*i)]).last())
row(lambda: cartesian_product([[], [_sage_const_1 ]]).last())
row(lambda: Family(IntegerRange(oo)).last())
row(lambda: [SymmetricGroup(n).rank() for n in range(_sage_const_6 )])
row(lambda: cartesian_product([SymmetricGroup(_sage_const_3 ), [_sage_const_1 ]]).rank((SymmetricGroup(_sage_const_3 ).identity(), _sage_const_1 )))
row(lambda: cartesian_product([CyclicPermutationGroup(_sage_const_3 ), [_sage_const_1 ]]).rank((CyclicPermutationGroup(_sage_const_3 ).identity(), _sage_const_1 )))
row(lambda: list(itertools.islice(SymmetricGroup(_sage_const_8 ), _sage_const_150 , _sage_const_155 )))


def infinite_maps():
    F = Family(IntegerRange(oo))
    A, B = F.map(lambda i: i+_sage_const_1 ), F.map(lambda i: i+_sage_const_2 )
    return A == B, A[_sage_const_3 ], B[_sage_const_3 ]


def past_start(P):
    xs = P.list()
    return P[-len(xs)-_sage_const_1 ]


row(infinite_maps)
row(lambda: past_start(Permutations([_sage_const_4 , _sage_const_1 , _sage_const_4 ])))
row(lambda: past_start(Compositions(_sage_const_4 , length=_sage_const_2 )))
row(lambda: past_start(Partitions(_sage_const_5 , parts_in=[_sage_const_2 , _sage_const_3 ])))


def fresh_orders(values):
    P = Permutations(values)
    F = Family(P)
    C = cartesian_product([P, [_sage_const_0 ]])
    xs = list(P)
    fresh = [P.unrank(i) for i in range(len(xs))]
    before = (fresh, [P.rank(x) for x in fresh], P.first(), P.last(), P[-_sage_const_1 ],
              F[_sage_const_0 ], F.unrank(_sage_const_0 ), C.first(), C.last(), C[-_sage_const_1 ], C.unrank(_sage_const_0 ))
    ys = P.list()
    ys.pop()
    Q = Permutations(tuple(values))
    return (before, Q is P, attempt(lambda: Q.unrank(-_sage_const_1 )), Q.unrank(_sage_const_0 ), Q.rank(Q.unrank(_sage_const_0 )),
            Q[-_sage_const_1 ], F[_sage_const_0 ], C.unrank(_sage_const_0 ), P.unrank(_sage_const_0 ) is Q.unrank(_sage_const_0 ))


def list_product():
    P = Permutations([_sage_const_7 , _sage_const_1 , _sage_const_7 ])
    C = cartesian_product([P])
    xs = C.list()
    return C.unrank(_sage_const_0 ), P.unrank(_sage_const_0 ), xs[-_sage_const_1 ]


def inverse_snapshot():
    v = [_sage_const_8 , _sage_const_9 ]
    F = Family([_sage_const_0 , _sage_const_1 ], lambda i: v[i], lazy=True)
    old = F.inverse_family()
    v[_sage_const_0 ] = int(_sage_const_7 )
    return old is F.inverse_family(), F.inverse_family(), F[_sage_const_0 ]


def repeated_keys():
    F = Family([_sage_const_3 , _sage_const_1 , _sage_const_3 ], lambda i: i*i)
    P = cartesian_product([F])
    before = P.cardinality(), P[-_sage_const_1 ], P.last()
    return before, P.list(), P.cardinality(), P[-_sage_const_1 ]


# For [a,b,a] with a>b, after listing the tail starting at Q.unrank(-1)
# in Sage 10.10 is (baa, aab, 2, baa, aab, (aab,0), True).
# Sagebrush keeps ('ValueError', baa, 0, aab, baa, (baa,0), False).
# For [2,1,2] below the cached -1 is [1,2,2], ours raises ValueError.
row(lambda: fresh_orders([_sage_const_6 , _sage_const_1 , _sage_const_6 ]))
row(lambda: fresh_orders(["b", "a", "b"]))
row(lambda: fresh_orders([_sage_const_2 , QQ(_sage_const_1 )/_sage_const_2 , _sage_const_2 ]))
row(lambda: (Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ]).list()[_sage_const_0 ], Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ]).unrank(-_sage_const_1 )))
row(lambda: Permutations([_sage_const_6 , _sage_const_6 , _sage_const_1 ]).unrank(_sage_const_0 ))
row(lambda: Permutations([_sage_const_6 , _sage_const_1 , _sage_const_6 ], _sage_const_3 ).unrank(_sage_const_0 ))
row(lambda: Permutations([_sage_const_1 , "y", _sage_const_1 ]).unrank(_sage_const_0 ))
row(lambda: Family(Permutations([_sage_const_1 , "y", _sage_const_1 ]))[_sage_const_0 ])
row(lambda: cartesian_product([Permutations([_sage_const_1 , "y", _sage_const_1 ])]).unrank(_sage_const_0 ))
row(lambda: fresh_orders([_sage_const_1 , "y", _sage_const_1 ]))
# Cached Sage 10.10 returns ['y',1,1], fresh/Sagebrush raise ValueError.
row(lambda: listed(Permutations([_sage_const_1 , "y", _sage_const_1 ]), -_sage_const_1 ))
row(lambda: Permutations([_sage_const_1 , "y", _sage_const_1 ]).rank([_sage_const_1 , _sage_const_1 , "y"]))
# C.list() alone changes C.unrank(0) in Sage 10.10 to ([7,7,1],).
# Sagebrush keeps ([1,7,7],). P.unrank(0) stays [1,7,7] in both.
row(list_product)
row(lambda: cartesian_product([Partitions(_sage_const_5 , parts_in=[_sage_const_2 ])]).last())
row(lambda: cartesian_product([[_sage_const_3 ], Family([])]).last())
row(inverse_snapshot)
row(lambda: listed(Family([_sage_const_10 , _sage_const_20 ]), -_sage_const_1 ))
row(repeated_keys)
row(lambda: listed(Subsets(_sage_const_3 ), -_sage_const_1 ))
row(lambda: Subsets(_sage_const_3 ).unrank(-_sage_const_1 ))
row(lambda: Combinations(_sage_const_3 , _sage_const_2 ).unrank(-_sage_const_1 ))
row(lambda: Combinations(_sage_const_3 , _sage_const_2 )[-_sage_const_4 ])
row(lambda: Combinations(_sage_const_3 , _sage_const_2 )[-_sage_const_1 ])
row(lambda: cartesian_product([])[_sage_const_0 ])
row(lambda: cartesian_product([QQ, [_sage_const_1 ]])[_sage_const_0 ])
P = product()
row(lambda: P.cartesian_projection(_sage_const_1 ) is P.cartesian_projection(_sage_const_1 ))


def positions(P):
    F = Family(P)
    C = cartesian_product([P, [_sage_const_0 , _sage_const_1 ]])
    xs, ys = list(P), list(C)

    def check():
        return (attempt(lambda: all(P.rank(P.unrank(i)) == i and P.unrank(P.rank(x)) == x
                                    and P[i] == F[i] == P.unrank(i) for i, x in enumerate(xs))),
                all(F.unrank(i) == x and F.rank(x) == i for i, x in enumerate(xs)),
                attempt(lambda: all(C.unrank(i) == C[i] and C.unrank(C.rank(y)) == y
                                    for i, y in enumerate(ys))),
                attempt(lambda: F[::-_sage_const_1 ]), attempt(lambda: F[-_sage_const_1 ]),
                attempt(lambda: P.unrank(-_sage_const_1 )), attempt(lambda: F.unrank(-_sage_const_1 )),
                attempt(lambda: C.unrank(-_sage_const_1 )))

    before = check()
    slices = P[:_sage_const_2 ] == xs[:_sage_const_2 ], P[::-_sage_const_1 ] == xs[::-_sage_const_1 ], C[::-_sage_const_2 ] == ys[::-_sage_const_2 ]
    return before, slices, P.list() == F.list() == xs, C.list() == ys, check()


# After listing P, F and C, Sage 10.10 returns the reversed tuple for F[::-1]
# and the last listed entries for F[-1] and all three unrank(-1) calls.
# Sagebrush keeps TypeError, ValueError, ValueError, ValueError, IndexError.
# The full P and C inverse checks then fail in Sage (TypeError for mixed
# entries), while Sagebrush repeats the fresh results.
row(lambda: positions(Permutations([_sage_const_4 , _sage_const_2 , _sage_const_4 , _sage_const_1 , _sage_const_2 ])))
row(lambda: positions(Permutations([_sage_const_1 , "x", _sage_const_1 ])))
row(lambda: positions(Permutations([_sage_const_4 , _sage_const_2 , _sage_const_4 , _sage_const_1 , _sage_const_2 ], _sage_const_3 )))

row(lambda: positions(Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_3 )))
row(lambda: positions(Permutations([_sage_const_1 , "x", _sage_const_1 ], _sage_const_2 )))


def access(P):
    F = Family(P)
    C = cartesian_product([P, [_sage_const_0 , _sage_const_1 ]])
    return ([P.rank(x) for x in P], [P.unrank(i) for i in range(_sage_const_3 )],
            P[_sage_const_0 ], P[-_sage_const_1 ], P.first(), P.last(), F[_sage_const_0 ], F.unrank(_sage_const_0 ),
            C[_sage_const_0 ], C[-_sage_const_1 ], C.first(), C.last(), [C.rank(y) for y in C])


# Same cached split as multiset() above. After listing, Sage 10.10
# reads 221 then 122 for indices 0 and -1 in P and the product factor,
# and 221 for F[0]. Fresh/Sagebrush read 122 then 221 and 122 for F[0].
row(lambda: access(Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ])))
row(lambda: access(Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_2 )))
row(lambda: access(Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_3 )))


def bounds(P):
    F = Family(P)
    C = cartesian_product([[_sage_const_0 , _sage_const_1 ], P])
    return [(attempt(lambda: X[_sage_const_0 ]), attempt(lambda: X[-_sage_const_1 ]),
             attempt(lambda: X[-X.cardinality()-_sage_const_1 ]), attempt(lambda: X.unrank(_sage_const_0 )),
             attempt(lambda: X.unrank(-_sage_const_1 )), attempt(lambda: X.unrank(X.cardinality())))
            for X in (P, F, C)]


# Explicit zero length has one element. Oversize lengths have none.
# Cached Sage 10.10 raises ValueError for empty P[0] and F[0] after
# P.list(). Fresh Sage and Sagebrush raise UnboundLocalError.
row(lambda: bounds(Permutations([_sage_const_4 , _sage_const_2 , _sage_const_4 , _sage_const_1 , _sage_const_2 ], _sage_const_0 )))
row(lambda: bounds(Permutations([_sage_const_4 , _sage_const_2 , _sage_const_4 , _sage_const_1 , _sage_const_2 ], _sage_const_6 )))
row(lambda: bounds(Permutations([_sage_const_3 , _sage_const_3 , _sage_const_3 ])))