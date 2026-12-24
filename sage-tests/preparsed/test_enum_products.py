# Generated from ../test_enum_products.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_6 = Integer(6); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_2 = Integer(2); _sage_const_7 = Integer(7); _sage_const_5 = Integer(5); _sage_const_12 = Integer(12); _sage_const_24 = Integer(24); _sage_const_14 = Integer(14); _sage_const_8 = Integer(8); _sage_const_9 = Integer(9); _sage_const_100 = Integer(100); _sage_const_37 = Integer(37); _sage_const_18 = Integer(18); _sage_const_10 = Integer(10); _sage_const_22 = Integer(22)# Sage 10.10. Check random draws by parent, membership and rank.
import sys
import itertools
sys.tracebacklimit = int(_sage_const_0 )


def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)


def check(P):
    xs = P.list()
    return (P.cardinality(), P.first(), P.an_element(), P[-_sage_const_1 ],
            xs == list(P), all(P.rank(x) == i and P.unrank(i) == x
                               for i, x in enumerate(xs)),
            all(x in P and P.unrank(P.rank(x)) == x
                for x in [P.random_element() for _ in range(_sage_const_6 )]))


def element(P):
    x = P.unrank(_sage_const_3 )
    return (x, x.parent() is P, x.value, x.cartesian_projection(_sage_const_1 ),
            x == tuple(x), tuple(x) in P, list(x) in P, isinstance(x, tuple))


def lazy():
    calls = []
    def square(i):
        calls.append(i)
        return i*i
    F = Family([_sage_const_4 , _sage_const_1 ], square)
    G = Family(range(_sage_const_4 ), square)
    H = Family([_sage_const_2 , _sage_const_7 ], square, lazy=True)
    return (list(calls), F[_sage_const_1 ], G[_sage_const_2 ], H[_sage_const_7 ], H[_sage_const_7 ], calls)


def union(facade, keepkey):
    U = DisjointUnionEnumeratedSets([IntegerRange(_sage_const_2 ), IntegerRange(_sage_const_3 , _sage_const_5 )],
                                    facade=facade, keepkey=keepkey)
    x = U.unrank(_sage_const_2 )
    return (U.list(), x in U, U.rank(x), _sage_const_3  in U, (_sage_const_1 , _sage_const_3 ) in U,
            U.rank(_sage_const_3 ), U.rank((_sage_const_1 , _sage_const_3 )), facade or x.parent() is U)


def grid():
    A = Graph([(_sage_const_1 , _sage_const_2 , 'a')])
    A.add_vertex(_sage_const_4 )
    P = A.cartesian_product(graphs.PathGraph(_sage_const_2 ))
    return (P, P.vertices(sort=True), P.edges(sort=True))


show(lambda: FiniteEnumeratedSet([_sage_const_5 , _sage_const_1 , _sage_const_5 , _sage_const_3 ]))
show(lambda: check(FiniteEnumeratedSet(['z', 'x', 'y'])))
show(lambda: FiniteEnumeratedSet([_sage_const_3 , _sage_const_1 , _sage_const_3 ]).rank(_sage_const_3 ))
show(lambda: FiniteEnumeratedSet([_sage_const_1 ]).rank(_sage_const_0 ))
show(lambda: FiniteEnumeratedSet([_sage_const_1 ]).unrank(_sage_const_1 ))
show(lambda: FiniteEnumeratedSet([]).random_element())
show(lambda: FiniteEnumeratedSet([[_sage_const_1 ]]))
show(lambda: [IntegerRange(n) for n in (_sage_const_0 , _sage_const_1 , _sage_const_5 , _sage_const_6 )])
show(lambda: (IntegerRange(_sage_const_12 , -_sage_const_6 , -_sage_const_3 ), IntegerRange(_sage_const_2 , _sage_const_24 , _sage_const_4 ).list()))
show(lambda: check(IntegerRange(_sage_const_14 , -_sage_const_5 , -_sage_const_4 )))
show(lambda: IntegerRange(_sage_const_8 , _sage_const_1 , -_sage_const_2 ).rank(_sage_const_3 ))
show(lambda: IntegerRange(_sage_const_2 , _sage_const_9 , _sage_const_0 ))
show(lambda: IntegerRange(_sage_const_5 ).unrank(-_sage_const_6 ))
show(lambda: IntegerRange(_sage_const_5 )[:_sage_const_2 ])
show(lambda: (IntegerRange(_sage_const_7 , oo, _sage_const_3 ), IntegerRange(_sage_const_7 , oo, _sage_const_3 ).cardinality(),
              IntegerRange(_sage_const_7 , oo, _sage_const_3 ).rank(_sage_const_100 ), IntegerRange(_sage_const_7 , oo, _sage_const_3 ).an_element()))
show(lambda: list(itertools.islice(IntegerRange(_sage_const_5 , -oo, -_sage_const_2 ), _sage_const_5 )))
show(lambda: IntegerRange(oo).list())
show(lambda: IntegerRange(oo).unrank(-_sage_const_1 ))
show(lambda: (Family((_sage_const_4 , _sage_const_7 )), Family([_sage_const_3 , _sage_const_1 ]).keys(), Family([])))
show(lambda: (Family({'z': _sage_const_1 , 'a': _sage_const_2 }), Family({'z': _sage_const_1 , 'a': _sage_const_2 }).keys(),
              Family({'z': _sage_const_1 , 'a': _sage_const_2 }).list()))
show(lambda: Family([_sage_const_3 , _sage_const_1 ], lambda i: i + _sage_const_1 ))
show(lambda: Family([_sage_const_3 , _sage_const_1 ], lambda i: i + _sage_const_1 )[_sage_const_0 ])
show(lambda: Family(range(_sage_const_4 ), lambda i: i + _sage_const_1 ))
show(lazy)
show(lambda: Family(NonNegativeIntegers(), Permutations))
show(lambda: Family(NonNegativeIntegers(), Permutations)[_sage_const_37 ])
show(lambda: [union(f, k) for f in (False, True) for k in (False, True)])
show(lambda: DisjointUnionEnumeratedSets({'z': IntegerRange(_sage_const_1 ), 'a': IntegerRange(_sage_const_2 )}, keepkey=True).list())
show(lambda: check(DisjointUnionEnumeratedSets([Compositions(_sage_const_3 ), Permutations(_sage_const_2 )], keepkey=True)))
show(lambda: DisjointUnionEnumeratedSets(Family(NonNegativeIntegers(), Permutations)).cardinality())
show(lambda: DisjointUnionEnumeratedSets(Family(NonNegativeIntegers(), Permutations)).list())
show(lambda: (Permutations(), list(itertools.islice(Permutations(), _sage_const_6 ))))
show(lambda: Arrangements([_sage_const_3 , _sage_const_1 , _sage_const_3 ], _sage_const_2 ).list())
show(lambda: cartesian_product([[_sage_const_4 , _sage_const_2 ], range(_sage_const_3 )]).list())
show(lambda: cartesian_product([range(_sage_const_2 )] * _sage_const_3 ))
show(lambda: cartesian_product([QQ, QQ]))
show(lambda: list(itertools.islice(cartesian_product([QQ, QQ]), _sage_const_6 )))
show(lambda: check(cartesian_product([IntegerRange(_sage_const_2 , _sage_const_8 , _sage_const_2 ), ['x', 'y']])))
show(lambda: check(cartesian_product([Subsets(_sage_const_3 , _sage_const_1 ), Permutations(_sage_const_3 )])))
show(lambda: check(cartesian_product([Compositions(_sage_const_3 ), Partitions(_sage_const_4 )])))
show(lambda: check(cartesian_product([Set([_sage_const_1 , _sage_const_3 ]), {_sage_const_4 , _sage_const_5 }])))
show(lambda: element(cartesian_product([[_sage_const_3 , _sage_const_7 ], range(_sage_const_3 )])))
show(lambda: cartesian_product([range(_sage_const_2 ), range(_sage_const_3 )]).rank((_sage_const_1 , _sage_const_2 )))
show(lambda: cartesian_product([range(_sage_const_2 ), range(_sage_const_3 )]).rank((_sage_const_1 , _sage_const_3 )))
show(lambda: cartesian_product([[_sage_const_1 ]]).unrank(-_sage_const_1 ))
show(lambda: cartesian_product([[_sage_const_1 ]]).unrank(_sage_const_1 ))
show(lambda: cartesian_product([[_sage_const_1 ], []]).first())
show(lambda: cartesian_product([[_sage_const_1 ], []]).random_element())
show(lambda: cartesian_product([[_sage_const_1 ], []]).list())
show(lambda: list(cartesian_product([])))
show(lambda: list(itertools.islice(cartesian_product([IntegerRange(oo)] * _sage_const_2 ), _sage_const_8 )))
show(lambda: cartesian_product([DihedralGroup(_sage_const_3 )] * _sage_const_2 ).cardinality())
show(lambda: cartesian_product([Permutations(_sage_const_18 ), Compositions(_sage_const_9 )]).cardinality())
show(lambda: cartesian_product([Arrangements([_sage_const_5 , _sage_const_7 , _sage_const_4 ], _sage_const_2 ), IntegerRange(_sage_const_3 )]).first())
show(lambda: Subsets(cartesian_product([range(_sage_const_4 ), range(_sage_const_3 )]), _sage_const_3 ).cardinality())
show(grid)
show(lambda: graphs.PathGraph(_sage_const_3 ).cartesian_product(graphs.PathGraph(_sage_const_2 )).is_isomorphic(graphs.GridGraph([_sage_const_3 , _sage_const_2 ])))
show(lambda: DiGraph(_sage_const_2 ).cartesian_product(Graph(_sage_const_3 )))
show(lambda: list(itertools.islice(cartesian_product([IntegerRange(oo), range(_sage_const_3 )]), _sage_const_6 )))
show(lambda: list(itertools.islice(cartesian_product([range(_sage_const_3 ), IntegerRange(oo)]), _sage_const_6 )))
show(lambda: cartesian_product([Permutations(_sage_const_3 ), Permutations(_sage_const_3 )]))
show(lambda: cartesian_product([Compositions(_sage_const_3 ), Permutations(_sage_const_2 )]).rank(([_sage_const_1 , _sage_const_2 ], [_sage_const_2 , _sage_const_1 ])))
show(lambda: Subsets(FiniteEnumeratedSet([_sage_const_1 , _sage_const_1 , _sage_const_2 ]), _sage_const_1 ).list())
show(lambda: Subsets(cartesian_product([[_sage_const_3 , _sage_const_1 ], [_sage_const_4 , _sage_const_7 ]]), _sage_const_2 ))
show(lambda: Subsets(cartesian_product([[_sage_const_3 , _sage_const_1 ], [_sage_const_4 , _sage_const_7 ]]), _sage_const_2 ).rank(Set([(_sage_const_3 , _sage_const_1 ), (_sage_const_3 , _sage_const_4 )])))
show(lambda: NonNegativeIntegers()[:_sage_const_4 ])
show(lambda: Family(ZZ, lambda i: i + _sage_const_2 ).cardinality())
show(lambda: DisjointUnionEnumeratedSets([IntegerRange(_sage_const_3 )], keepkey=True)((_sage_const_0 , _sage_const_1 )))
show(lambda: FiniteEnumeratedSet([_sage_const_4 , _sage_const_5 ])[-_sage_const_3 ])
show(lambda: Family(IntegerRange(_sage_const_2 ), lambda i: i + _sage_const_1 , name="successor"))
show(lambda: DisjointUnionEnumeratedSets([]))
show(lambda: DisjointUnionEnumeratedSets([FiniteEnumeratedSet([])]).random_element())
show(lambda: IntegerRange(_sage_const_4 ).unrank("1"))
show(lambda: cartesian_product([IntegerRange(_sage_const_2 ), Permutations(_sage_const_3 )]).rank((_sage_const_1 , [_sage_const_3 , _sage_const_2 , _sage_const_1 ])))
show(lambda: list(itertools.islice(cartesian_product([IntegerRange(oo), []]), _sage_const_2 )))
show(lambda: cartesian_product([IntegerRange(_sage_const_10 **_sage_const_12 ), range(_sage_const_3 )]).unrank(_sage_const_3 *_sage_const_10 **_sage_const_12  - _sage_const_1 ))
show(lambda: IntegerRange(_sage_const_4 , oo, _sage_const_5 ).unrank(_sage_const_10 **_sage_const_22 ))
show(lambda: DiGraph([(_sage_const_1 , _sage_const_2 )]).cartesian_product(DiGraph([(_sage_const_3 , _sage_const_4 )])).edges(sort=True))
show(lambda: [cartesian_product([DihedralGroup(i)] * _sage_const_2 ).an_element() for i in range(_sage_const_1 , _sage_const_7 )])
show(lambda: [cartesian_product([DihedralGroup(i), [_sage_const_0 ]]).list() for i in (_sage_const_1 , _sage_const_2 , _sage_const_4 )])
show(lambda: [x[_sage_const_0 ](_sage_const_1 ) for x in cartesian_product([DihedralGroup(_sage_const_12 ), [_sage_const_0 ]])])
show(lambda: check(cartesian_product([DihedralGroup(_sage_const_4 ), [_sage_const_1 , _sage_const_2 ]])))


def copies():
    from copy import copy, deepcopy
    import pickle
    P = Permutations(_sage_const_3 )
    return (copy(P).cardinality(), deepcopy(P).cardinality(),
            pickle.loads(pickle.dumps(P)).cardinality())


def interleaved():
    J = IntegerRange(oo)
    B = IntegerRange(_sage_const_5 , _sage_const_7 )
    V = DisjointUnionEnumeratedSets([J, B], keepkey=True)
    W = DisjointUnionEnumeratedSets([J, B, J], keepkey=True)
    return (list(itertools.islice(V, _sage_const_4 )), V.rank((_sage_const_1 , _sage_const_5 )), V.rank((_sage_const_0 , _sage_const_4 )),
            list(itertools.islice(W, _sage_const_8 )))


def tagged_product():
    U = DisjointUnionEnumeratedSets([IntegerRange(_sage_const_2 ), IntegerRange(_sage_const_5 , _sage_const_7 )], keepkey=True)
    return cartesian_product([U, IntegerRange(_sage_const_2 )])


def wrapped_union():
    return DisjointUnionEnumeratedSets([IntegerRange(_sage_const_2 ), IntegerRange(_sage_const_5 , _sage_const_7 )], facade=False)


def wrapped_pair(X, Y):
    x = X.first()
    return (X == Y, x == Y.first(), x in Y, Y.rank(x))


def family_copy(F):
    G = Family(F)
    return (G is F, G.keys(), G.list(), G == Family({'a': _sage_const_2 , 'b': _sage_const_5 }))


def pop_key(F):
    keys = F.keys()
    keys.pop()
    return (keys, F.keys(), F.list())


def repeated_keys(F):
    return (F.cardinality(), len(F), F.keys(), F.list())


def product_pair(P, Q):
    x, y = P.first(), Q.unrank(_sage_const_1 )
    return (P == Q, x.parent() is Q, x == Q.first(), x in Q,
            x < y, y > x, x <= Q.first(), y >= (_sage_const_0 , _sage_const_6 ))


show(copies)
show(interleaved)
show(lambda: (Family(ZZ).cardinality(), Family(ZZ)[_sage_const_3 ], list(itertools.islice(Family(ZZ), _sage_const_5 ))))
show(lambda: tagged_product().rank(tagged_product().unrank(_sage_const_5 )))
show(lambda: wrapped_pair(wrapped_union(), wrapped_union()))
show(lambda: family_copy(Family({'a': _sage_const_2 , 'b': _sage_const_5 })))
show(lambda: pop_key(Family({'a': _sage_const_2 , 'b': _sage_const_5 })))
show(lambda: repeated_keys(Family([_sage_const_5 , _sage_const_1 , _sage_const_5 ], lambda i: i + _sage_const_4 )))
show(lambda: (parent(IntegerRange(_sage_const_5 )(QQ(_sage_const_2 ))), parent(FiniteEnumeratedSet([_sage_const_2 ])(QQ(_sage_const_2 ))),
              parent(FiniteEnumeratedSet([QQ(_sage_const_3 )])(_sage_const_3 ))))
show(lambda: product_pair(cartesian_product([IntegerRange(_sage_const_2 ), IntegerRange(_sage_const_5 , _sage_const_7 )]),
                          cartesian_product([IntegerRange(_sage_const_2 ), IntegerRange(_sage_const_5 , _sage_const_7 )])))
show(lambda: (cartesian_product([ZZ, IntegerRange(_sage_const_2 )]).first(),
              cartesian_product([IntegerRange(_sage_const_2 ), ZZ]).first()))
show(lambda: (isinstance(Permutations()([_sage_const_2 , _sage_const_1 ]), Permutation), Permutations()([_sage_const_2 , _sage_const_1 ]).inverse()))
show(lambda: Permutations()([_sage_const_1 , _sage_const_1 ]))
show(lambda: (cartesian_product([Permutations(_sage_const_3 ), Subsets(_sage_const_3 )]) is
              cartesian_product([Permutations(_sage_const_3 ), Subsets(_sage_const_3 )]),
              cartesian_product([IntegerRange(_sage_const_2 )]) == cartesian_product([IntegerRange(_sage_const_3 )]),
              wrapped_union() == DisjointUnionEnumeratedSets([IntegerRange(_sage_const_2 ), IntegerRange(_sage_const_5 , _sage_const_7 )])))
show(lambda: list(itertools.islice(DisjointUnionEnumeratedSets(
    Family(NonNegativeIntegers(), lambda i: IntegerRange(oo)), keepkey=True), _sage_const_6 )))


def layers(name=None):
    return Family([_sage_const_1 , _sage_const_2 , _sage_const_3 ], lambda i: IntegerRange(i), lazy=True, name=name)


def wrapped(parts):
    return DisjointUnionEnumeratedSets(parts, keepkey=True, facade=False)


def products_equal(A, B):
    R = IntegerRange(_sage_const_2 )
    return cartesian_product([A, R]) == cartesian_product([B, R])


def dict_unions(a, b):
    A, B = IntegerRange(_sage_const_2 ), IntegerRange(_sage_const_5 , _sage_const_7 )
    X = DisjointUnionEnumeratedSets({a: A, b: B}, keepkey=True)
    Y = DisjointUnionEnumeratedSets({b: B, a: A}, keepkey=True)
    return (X == Y, X is Y, Y.first(), Y.rank(X.first()), list(Y),
            [X.rank(y) for y in Y], [Y.unrank(i) for i in range(_sage_const_4 )])


def convert_union():
    X = DisjointUnionEnumeratedSets([IntegerRange(_sage_const_2 )], facade=False)
    Y = DisjointUnionEnumeratedSets([IntegerRange(_sage_const_2 )], facade=False)
    Z = DisjointUnionEnumeratedSets([IntegerRange(_sage_const_3 )], facade=False)
    x = X.first()
    return (Y(x).parent() is Y, x in Z, Z(x) == Z.first(), Z.rank(x), Z.unrank(_sage_const_2 ) in X)


def family_ranks(P):
    F = Family(P)
    return (F[_sage_const_1 ], [F[i] for i in F.keys()] == list(F))


show(lambda: (layers() == layers(), hash(layers()) == hash(layers()),
              layers("a") == layers("b"), layers() == Family([_sage_const_1 , _sage_const_2 , _sage_const_3 ], IntegerRange)))
show(lambda: wrapped_pair(wrapped(layers()), wrapped(layers())))
show(lambda: (Family([_sage_const_1 , _sage_const_2 ], ZZ) == Family([_sage_const_1 , _sage_const_2 ], QQ),
              Family({'x': _sage_const_1 }) == Family({'x': QQ(_sage_const_1 )}),
              Family([_sage_const_1 ]) == Family([QQ(_sage_const_1 )]), Family({'x': _sage_const_1 }) == Family({'x': QQ(_sage_const_2 )})))
show(lambda: (products_equal(Family([_sage_const_1 , _sage_const_2 ], ZZ), Family([_sage_const_1 , _sage_const_2 ], QQ)),
              products_equal(Family({'x': _sage_const_1 }), Family({'x': QQ(_sage_const_1 )}))))
show(lambda: (products_equal(Subsets(_sage_const_3 ), Subsets(IntegerRange(_sage_const_1 , _sage_const_4 ))),
              products_equal(Subsets(_sage_const_3 , _sage_const_2 ), Subsets(IntegerRange(_sage_const_1 , _sage_const_4 ), _sage_const_2 )),
              products_equal(Subsets(_sage_const_3 ), Subsets([_sage_const_1 , _sage_const_2 , _sage_const_3 ])),
              products_equal(Subsets(_sage_const_3 ), Subsets(_sage_const_3 , _sage_const_2 ))))
show(lambda: wrapped_pair(wrapped([Subsets(_sage_const_3 )]), wrapped([Subsets(IntegerRange(_sage_const_1 , _sage_const_4 ))])))
show(lambda: dict_unions('a', 'b'))
show(lambda: dict_unions(_sage_const_5 , _sage_const_2 ))
show(lambda: [Family(P)[_sage_const_2 ] for P in (GF(_sage_const_5 ), Integers(_sage_const_5 ), Zmod(_sage_const_6 ), GF(_sage_const_7 ))])
show(lambda: [parent(Family(P)[_sage_const_2 ]) for P in (GF(_sage_const_5 ), Integers(_sage_const_5 ), Zmod(_sage_const_6 ))])
show(lambda: Family(GF(_sage_const_5 ))[_sage_const_5 ])
show(lambda: family_ranks(TransitiveGroups(_sage_const_3 )))
show(lambda: Family(TransitiveGroups(_sage_const_3 ))[_sage_const_2 ])
show(lambda: [family_ranks(P) for P in (Partitions(_sage_const_4 ), Permutations(_sage_const_3 ), GF(_sage_const_7 ), IntegerRange(_sage_const_2 , _sage_const_9 ))])
show(lambda: Family(Partitions(_sage_const_4 ))[-_sage_const_1 ])
show(lambda: Family(Permutations(_sage_const_3 ))[-_sage_const_1 ])
show(lambda: (Family(IntegerRange(_sage_const_2 , _sage_const_9 ))[-_sage_const_1 ], Family(FiniteEnumeratedSet([_sage_const_1 , _sage_const_2 ]))[:_sage_const_2 ]))
show(lambda: (family_ranks(SymmetricGroup(_sage_const_3 )), list(Family(SymmetricGroup(_sage_const_3 )))))
show(lambda: products_equal(Partitions(_sage_const_4 ), Partitions(_sage_const_4 , min_part=_sage_const_1 )))
show(convert_union)
show(lambda: wrapped_pair(wrapped([Family([_sage_const_1 , _sage_const_2 ], Permutations)]),
                          wrapped([Family([_sage_const_1 , _sage_const_2 ], Permutations)])))
show(lambda: wrapped_union()(DisjointUnionEnumeratedSets([IntegerRange(_sage_const_8 , _sage_const_9 )], facade=False).first()))


def independent_families():
    A = Family(IntegerRange(_sage_const_3 ), lambda i: i + _sage_const_1 )
    B = Family(IntegerRange(_sage_const_3 ), lambda i: i + _sage_const_2 )
    X, Y = cartesian_product([A]), cartesian_product([B])
    U = DisjointUnionEnumeratedSets(Family(IntegerRange(_sage_const_2 ), lambda i: IntegerRange(i + _sage_const_1 )))
    V = DisjointUnionEnumeratedSets(Family(IntegerRange(_sage_const_2 ), lambda i: IntegerRange(i + _sage_const_2 )))
    return X.list(), Y.list(), U.list(), V.list()


def repeated_access():
    F = Family([_sage_const_3 , _sage_const_1 , _sage_const_3 ], lambda i: i*i)
    return (F.cardinality(), F.first(), F.last(), F.unrank(_sage_const_2 ), F.rank(_sage_const_1 ),
            F.values(), list(F.items()), F.list(), F.last(), F.unrank(-_sage_const_1 ),
            F.cardinality(), len(F))


show(independent_families)
show(repeated_access)
show(lambda: Family([_sage_const_3 , _sage_const_1 , _sage_const_3 ], lambda i: i*i).unrank(-_sage_const_1 ))