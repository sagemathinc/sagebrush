# Generated from ../test_comb_families.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_4 = Integer(4); _sage_const_3 = Integer(3); _sage_const_10 = Integer(10); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_5 = Integer(5); _sage_const_9 = Integer(9); _sage_const_12 = Integer(12); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_14 = Integer(14); _sage_const_8 = Integer(8); _sage_const_20 = Integer(20)# Sage 10.10. Compare random elements by membership and round trip.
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