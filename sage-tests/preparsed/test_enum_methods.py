# Generated from ../test_enum_methods.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_8 = Integer(8); _sage_const_7 = Integer(7); _sage_const_5 = Integer(5); _sage_const_4 = Integer(4); _sage_const_3 = Integer(3); _sage_const_6 = Integer(6); _sage_const_1703 = Integer(1703); _sage_const_12000000 = Integer(12000000); _sage_const_10 = Integer(10); _sage_const_30 = Integer(30); _sage_const_1p5 = RealNumber('1.5'); _sage_const_9 = Integer(9); _sage_const_17 = Integer(17); _sage_const_25 = Integer(25)# Sage 10.10. For random draws compare the element kind and membership.
import sys
import itertools
sys.tracebacklimit = _sage_const_0


def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)


def protocol(P):
    xs = P.list()
    return (P.cardinality(), P.an_element(), P[-_sage_const_1 ], P[:_sage_const_2 ],
            all(P.rank(x) == i and P.unrank(i) == x for i, x in enumerate(xs)),
            all(P.random_element() in P for _ in range(_sage_const_8 )))


def draw(P):
    x = P.random_element()
    return (type(x) == type(next(iter(P))), x in P)


show(lambda: protocol(Subsets([_sage_const_7 , _sage_const_1 , _sage_const_5 , _sage_const_4 ])))
show(lambda: protocol(Subsets(_sage_const_5 , _sage_const_3 )))
show(lambda: [Subsets(_sage_const_6 , k).an_element() for k in range(_sage_const_7 )])
show(lambda: Subsets(_sage_const_5 , _sage_const_2 ).rank(Subsets(_sage_const_5 , _sage_const_2 )([_sage_const_5 , _sage_const_3 ])))
show(lambda: Subsets(_sage_const_4 )([_sage_const_4 , _sage_const_2 , _sage_const_2 ]))
show(lambda: Subsets(_sage_const_4 , _sage_const_2 )([_sage_const_1 ]))
show(lambda: Subsets(_sage_const_3 ).rank([_sage_const_2 , _sage_const_2 ]))
show(lambda: Subsets(_sage_const_3 , _sage_const_2 ).rank([_sage_const_1 , _sage_const_7 ]))
show(lambda: Subsets(_sage_const_5 ).unrank(-_sage_const_1 ))
show(lambda: Subsets(_sage_const_4 , _sage_const_3 ).unrank(_sage_const_4 ))
show(lambda: Subsets(_sage_const_1 , _sage_const_2 ).random_element())
show(lambda: Subsets(_sage_const_1 , _sage_const_2 ).an_element())
show(lambda: Subsets(Subsets(_sage_const_4 )).unrank(_sage_const_1703 ))
show(lambda: Subsets(Subsets(Subsets(_sage_const_4 ))).unrank(_sage_const_12000000 ))
show(lambda: protocol(Partitions(_sage_const_6 )))
show(lambda: protocol(Partitions(_sage_const_8 , max_slope=-_sage_const_1 )))
show(lambda: Partitions(_sage_const_10 , max_slope=-_sage_const_2 ).list())
show(lambda: Partitions(_sage_const_7 , length=_sage_const_3 , max_slope=-_sage_const_1 ).list())
show(lambda: Partitions(_sage_const_6 )([_sage_const_3 , _sage_const_2 , _sage_const_1 ]).conjugate())
show(lambda: Partitions(_sage_const_6 )([_sage_const_2 , _sage_const_3 , _sage_const_1 ]))
show(lambda: Partitions(_sage_const_6 ).rank([_sage_const_4 , _sage_const_1 ]))
show(lambda: Partitions(_sage_const_4 ).unrank(_sage_const_5 ))
show(lambda: Partitions(_sage_const_4 ).unrank(-_sage_const_1 ))
show(lambda: protocol(Compositions(_sage_const_5 )))
show(lambda: protocol(Compositions(_sage_const_0 )))
show(lambda: protocol(Compositions(_sage_const_7 , length=_sage_const_3 )))
show(lambda: Compositions(_sage_const_8 , length=_sage_const_3 ).cardinality)
show(lambda: Compositions(_sage_const_7 , min_length=_sage_const_2 , max_length=_sage_const_3 , max_part=_sage_const_4 ).list())
show(lambda: IntegerListsLex(_sage_const_6 , min_part=_sage_const_1 , max_length=_sage_const_3 , max_part=_sage_const_3 ).list())
show(lambda: list(Compositions(_sage_const_4 , max_length=_sage_const_2 )))
show(lambda: Compositions(_sage_const_6 , length=_sage_const_7 ).list())
show(lambda: Compositions(_sage_const_6 , length=_sage_const_0 ).cardinality())
show(lambda: Compositions(_sage_const_6 , min_part=_sage_const_0 ))
show(lambda: Compositions(_sage_const_3 ).unrank(_sage_const_4 ))
show(lambda: Compositions(_sage_const_5 , length=_sage_const_2 ).rank([_sage_const_5 ]))
show(lambda: protocol(Permutations(_sage_const_4 )))
show(lambda: protocol(Permutations([_sage_const_4 , _sage_const_7 , _sage_const_1 ], _sage_const_2 )))
show(lambda: protocol(Permutations([_sage_const_1 , _sage_const_2 , _sage_const_1 ])))
show(lambda: protocol(Permutations(_sage_const_4 , _sage_const_2 )))
show(lambda: Permutations(_sage_const_3 ).unrank(-_sage_const_1 ))
show(lambda: Permutations(_sage_const_3 ).unrank(_sage_const_6 ))
show(lambda: Permutations(_sage_const_3 ).rank([_sage_const_2 , _sage_const_2 , _sage_const_3 ]))
show(lambda: Permutations(_sage_const_4 , _sage_const_2 ).rank([_sage_const_1 , _sage_const_3 ]))
show(lambda: [draw(P) for P in (Subsets(_sage_const_4 ), Subsets(_sage_const_5 , _sage_const_2 ), Permutations(_sage_const_5 ),
                                Permutations(range(_sage_const_30 )), Partitions(_sage_const_5 ))])
show(lambda: list(map(attrcall("length"), Permutations(_sage_const_3 ))))
show(lambda: list(itertools.imap(attrcall("length"), Permutations(_sage_const_4 ))))
show(lambda: (Permutation([_sage_const_4 , _sage_const_1 , _sage_const_2 , _sage_const_3 ]).length(), Permutation([_sage_const_1 , _sage_const_2 , _sage_const_3 ]).length()))
show(lambda: (hasattr(Partition([_sage_const_2 ]), "sum_of_terms"), hasattr(Subsets(_sage_const_1 ), "gens"),
              hasattr(Subsets(_sage_const_2 ), "conjugacy_classes")))
show(lambda: [(SymmetricGroup(n).gens(), SymmetricGroup(n).an_element()) for n in range(_sage_const_5 )])
show(lambda: [SymmetricGroup([_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 ]).an_element()(i) for i in range(_sage_const_1 , _sage_const_6 )])
show(lambda: SymmetricGroup(range(_sage_const_1 , _sage_const_4 )).conjugacy_classes())
show(lambda: [(c.representative(), c.cardinality()) for c in SymmetricGroup(_sage_const_6 ).conjugacy_classes()])
show(lambda: [isinstance(P.random_element(), list) for P in
              (Compositions(_sage_const_3 ), Compositions(_sage_const_4 , length=_sage_const_2 ), Permutations(range(_sage_const_5 )), Permutations(_sage_const_5 , _sage_const_3 ))])
show(lambda: [(x == list(x), x in P, list(x) in P) for P in
              (Permutations(range(_sage_const_3 )), Compositions(_sage_const_3 ), Permutations(_sage_const_3 ), Permutations(_sage_const_3 , _sage_const_2 ))
              for x in [P.an_element()]])
show(lambda: Subsets(_sage_const_3 , _sage_const_1 ).unrank(_sage_const_1p5 ))
show(lambda: Permutations(_sage_const_3 ).unrank(_sage_const_1p5 ))
# Sage 10.10 gives [2, 1, 0]. Rank by list position to invert unrank.
show(lambda: [Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ]).rank(x) for x in Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ])])
show(lambda: Subsets([_sage_const_6 , _sage_const_3 , _sage_const_8 , _sage_const_1 , _sage_const_0 ], _sage_const_3 ).list())
show(lambda: [Subsets([_sage_const_9 , _sage_const_1 , _sage_const_17 , _sage_const_25 ], _sage_const_2 ).unrank(i) for i in range(_sage_const_6 )])