# Generated from ../test_enum_methods.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_8 = Integer(8); _sage_const_7 = Integer(7); _sage_const_5 = Integer(5); _sage_const_4 = Integer(4); _sage_const_3 = Integer(3); _sage_const_6 = Integer(6); _sage_const_1703 = Integer(1703); _sage_const_12000000 = Integer(12000000); _sage_const_10 = Integer(10); _sage_const_30 = Integer(30); _sage_const_1p5 = RealNumber('1.5'); _sage_const_9 = Integer(9); _sage_const_17 = Integer(17); _sage_const_25 = Integer(25); _sage_const_1p0 = RealNumber('1.0'); _sage_const_4p0 = RealNumber('4.0')# Sage 10.10. For random draws compare the element kind and membership.
import sys
import itertools
sys.tracebacklimit = int(_sage_const_0 )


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
show(lambda: [Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ]).rank(x) for x in Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ])])
show(lambda: Subsets([_sage_const_6 , _sage_const_3 , _sage_const_8 , _sage_const_1 , _sage_const_0 ], _sage_const_3 ).list())
show(lambda: [Subsets([_sage_const_9 , _sage_const_1 , _sage_const_17 , _sage_const_25 ], _sage_const_2 ).unrank(i) for i in range(_sage_const_6 )])

# Ordering and sequence operations on the elements returned by enumeration.
show(lambda: sorted(Compositions(_sage_const_2 ))[_sage_const_0 ])
show(lambda: sorted(Permutations(_sage_const_3 , _sage_const_2 ))[_sage_const_0 ])
show(lambda: [(a < b, a <= b, b > a, b >= a, a <= a) for a, b in
              [(Compositions(_sage_const_3 )[_sage_const_1 ], [_sage_const_2 , _sage_const_1 ]), (Permutations(_sage_const_3 , _sage_const_2 )[_sage_const_0 ], Permutations(_sage_const_3 , _sage_const_2 )[_sage_const_1 ])]])
show(lambda: next(iter(Compositions(_sage_const_4 ))).count(_sage_const_1 ))
show(lambda: next(iter(Permutations(_sage_const_3 , _sage_const_2 ))).index(_sage_const_2 ))
show(lambda: list(Compositions(_sage_const_2 ))[_sage_const_0 ] + [_sage_const_1 ])
show(lambda: (Compositions(_sage_const_3 )[_sage_const_1 ].index(_sage_const_2 ), Permutations(_sage_const_3 , _sage_const_2 )[_sage_const_0 ].count(_sage_const_1 ),
              Permutations(_sage_const_3 , _sage_const_2 )[_sage_const_0 ].index(_sage_const_2 , _sage_const_1 ), (Compositions(_sage_const_2 )[_sage_const_0 ] + (_sage_const_1 ,)).count(_sage_const_1 )))
show(lambda: Permutations(_sage_const_3 , _sage_const_2 )[_sage_const_0 ].index(_sage_const_3 ))
show(lambda: Compositions(_sage_const_2 )[_sage_const_0 ] + [-_sage_const_1 ])

# Equality, membership and rank use different rules for the same entries.
show(lambda: list(Compositions(_sage_const_3 ))[_sage_const_2 ] == Partition([_sage_const_2 , _sage_const_1 ]))
show(lambda: list(Compositions(_sage_const_3 ))[_sage_const_1 ] in Permutations(_sage_const_2 ))
show(lambda: Partition([_sage_const_2 , _sage_const_1 ]) in Permutations([_sage_const_2 , _sage_const_1 ]))
show(lambda: [(x == Partition([_sage_const_2 , _sage_const_1 ]), Permutation([_sage_const_2 , _sage_const_1 ]) == x,
               x in Compositions(_sage_const_3 ), x in Partitions(_sage_const_3 ), x in Permutations(_sage_const_2 ))
              for x in (Compositions(_sage_const_3 )[_sage_const_2 ], Partition([_sage_const_2 , _sage_const_1 ]), Permutation([_sage_const_2 , _sage_const_1 ]),
                        Permutations(_sage_const_3 , _sage_const_2 )[_sage_const_2 ], (_sage_const_2 , _sage_const_1 ))])
show(lambda: Partitions(_sage_const_4 )(iter([_sage_const_3 , _sage_const_1 ])))
show(lambda: Partitions(_sage_const_4 )(Compositions(_sage_const_4 )([_sage_const_3 , _sage_const_1 ])))
show(lambda: Partitions(_sage_const_4 , max_slope=-_sage_const_1 )([_sage_const_2 , _sage_const_2 ]))
show(lambda: [_sage_const_2 , _sage_const_2 ] in Partitions(_sage_const_4 , max_slope=-_sage_const_1 ))
show(lambda: Partitions(_sage_const_4 )(iter([_sage_const_1 , _sage_const_3 ])))
show(lambda: Partitions(_sage_const_4 ).rank(Compositions(_sage_const_4 )([_sage_const_3 , _sage_const_1 ])))
show(lambda: Compositions(_sage_const_4 ).rank(Partition([_sage_const_3 , _sage_const_1 ])))
show(lambda: Permutations(_sage_const_2 ).rank(Partition([_sage_const_2 , _sage_const_1 ])))
show(lambda: [P.rank(Permutation([_sage_const_2 , _sage_const_1 ])) for P in (Partitions(_sage_const_3 ), Compositions(_sage_const_3 ), Compositions(_sage_const_3 , length=_sage_const_2 ))])
show(lambda: Permutations(_sage_const_3 , _sage_const_2 )[_sage_const_0 ] == Permutations(_sage_const_4 , _sage_const_2 )[_sage_const_0 ])
show(lambda: Permutations(_sage_const_3 , _sage_const_2 ).rank(Permutations(_sage_const_4 , _sage_const_2 )[_sage_const_0 ]))
show(lambda: Permutations(_sage_const_3 , _sage_const_2 )[_sage_const_0 ] < Permutations(_sage_const_4 , _sage_const_2 )[_sage_const_0 ])
show(lambda: [(Permutations(_sage_const_3 , _sage_const_2 )[_sage_const_0 ] == x, Permutations(_sage_const_3 , _sage_const_2 ).rank(x)) for x in
              (Permutations([_sage_const_1 , _sage_const_2 , _sage_const_3 ], _sage_const_2 )[_sage_const_0 ], Permutations([_sage_const_1 , _sage_const_2 , _sage_const_4 ], _sage_const_2 )[_sage_const_0 ], [_sage_const_1 , _sage_const_2 ])])
show(lambda: type(Permutations(_sage_const_3 , _sage_const_2 ).random_element()) == type(Permutations([_sage_const_1 , _sage_const_3 , _sage_const_4 ], _sage_const_2 ).random_element()))
show(lambda: [draw(P) for P in (Permutations([_sage_const_1 , _sage_const_3 , _sage_const_4 ], _sage_const_2 ), Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ]), Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_2 ))])
show(lambda: Compositions(_sage_const_4 , length=_sage_const_2 )([-_sage_const_1 , _sage_const_5 ]))
show(lambda: (Compositions(_sage_const_4 , length=_sage_const_2 )([_sage_const_0 , _sage_const_4 ]), Compositions(_sage_const_4 , length=_sage_const_2 )([_sage_const_4 ])))
show(lambda: IntegerListsLex(_sage_const_3 , min_part=_sage_const_1 , length=_sage_const_2 ).rank([_sage_const_2 , _sage_const_1 ]))
show(lambda: IntegerListsLex(_sage_const_3 , min_part=_sage_const_1 , length=_sage_const_2 )[_sage_const_0 ] == [_sage_const_2 , _sage_const_1 ])
show(lambda: [(x == y, x in P, P.rank(x)) for P in [IntegerListsLex(_sage_const_3 , min_part=_sage_const_1 , length=_sage_const_2 )]
              for y in [P[_sage_const_0 ]] for x in (P([_sage_const_2 , _sage_const_1 ]), IntegerListsLex(_sage_const_3 , min_part=_sage_const_1 , max_part=_sage_const_2 )[_sage_const_0 ],
                                         Compositions(_sage_const_3 , length=_sage_const_2 )[_sage_const_0 ])])
show(lambda: Partitions(_sage_const_4 , min_length=_sage_const_2 , max_length=_sage_const_3 ).list())
show(lambda: Partitions(_sage_const_4 , min_slope=-_sage_const_1 ).list())
show(lambda: protocol(Partitions(_sage_const_7 , min_length=_sage_const_2 , max_length=_sage_const_3 , min_slope=-_sage_const_2 , max_slope=-_sage_const_1 )))
show(lambda: Partitions(_sage_const_4 , length=_sage_const_2 , min_length=_sage_const_1 ))
show(lambda: Partitions(_sage_const_4 , min_slope=_sage_const_1 ))

# Brackets coerce the index before calling the family's unrank.
show(lambda: Permutations(_sage_const_3 )[-_sage_const_7 ])
show(lambda: Partitions(_sage_const_4 )[-_sage_const_6 ])
show(lambda: Compositions(_sage_const_4 )[-_sage_const_9 ])
show(lambda: [P[-P.cardinality()] for P in (Permutations(_sage_const_3 ), Partitions(_sage_const_4 ), Compositions(_sage_const_4 ))])
show(lambda: Subsets(_sage_const_3 ).unrank(_sage_const_1p0 ))
show(lambda: Subsets(_sage_const_3 , _sage_const_2 )[_sage_const_1p0 ])
show(lambda: Subsets(_sage_const_3 , _sage_const_2 ).unrank(_sage_const_1p0 ))
show(lambda: Subsets(_sage_const_3 ).unrank(_sage_const_1p5 ))
show(lambda: Subsets(_sage_const_3 )(_sage_const_1 ))
show(lambda: Subsets(_sage_const_3 ).rank(iter([_sage_const_1 , _sage_const_2 ])))
show(lambda: Subsets(_sage_const_3 , _sage_const_2 ).rank(iter([_sage_const_1 , _sage_const_2 ])))
show(lambda: Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ]).unrank(_sage_const_1p0 ))
show(lambda: (Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ])[_sage_const_1p0 ], Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_2 ).unrank(_sage_const_1p0 )))
show(lambda: attrcall('count', _sage_const_1 ) == attrcall('count', _sage_const_1 ))
show(lambda: [attrcall('count', _sage_const_1 ) == f for f in
              (attrcall('index', _sage_const_1 ), attrcall('count', _sage_const_2 ), attrcall('count', _sage_const_1 , x=_sage_const_2 ))])
show(lambda: SymmetricGroup(_sage_const_3 ).conjugacy_classes()[_sage_const_1 ] == SymmetricGroup(_sage_const_3 ).conjugacy_classes()[_sage_const_1 ])
show(lambda: SymmetricGroup(_sage_const_3 ).conjugacy_classes()[_sage_const_1 ] == SymmetricGroup(_sage_const_3 ).conjugacy_classes()[_sage_const_2 ])
# list(P) traverses without populating Sage 10.10's P.list() cache.
# For [2,1,1], after P.list(), Sage 10.10 brackets -3..2 repeat
# [2,1,1], [1,2,1], [1,1,2]. Sagebrush repeats [1,1,2], [1,2,1], [2,1,1].
P = Permutations([_sage_const_2 , _sage_const_1 , _sage_const_1 ])
xs = list(P)
show(lambda: [Permutations([_sage_const_2 , _sage_const_1 , _sage_const_1 ])[i] for i in range(-_sage_const_3 , _sage_const_3 )])
show(lambda: Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_2 ).unrank(_sage_const_1p5 ))
show(lambda: Subsets(_sage_const_3 , _sage_const_2 ).unrank(_sage_const_4p0 ))
show(lambda: Compositions(_sage_const_3 )([_sage_const_1p0 , _sage_const_2 ]))
show(lambda: Compositions(_sage_const_3 , length=_sage_const_2 )([_sage_const_1p0 , _sage_const_2 ]))

# After P.list() the next two rows in Sage 10.10 give
# ([2,1,1], [2,1,1], [2,1,1]) and [1,1,2]. Sagebrush keeps the fresh
# ([2,1,1], [1,1,2], [1,1,2]) and ValueError, independent of that cache.
show(lambda: (xs[_sage_const_0 ], P[_sage_const_0 ], P.unrank(_sage_const_0 )))
show(lambda: P.unrank(-_sage_const_1 ))
show(lambda: Permutations([_sage_const_3 , _sage_const_1 , _sage_const_1 ])[-_sage_const_2 :])
# P[:] fills the same cache as P.list() in Sage 10.10. Read scalar
# positions first. After either call the results are
#                              Sage 10.10               Sagebrush
# P.unrank(0), P[0]            [2,2,1]                  [1,2,2]
# P[-1]                        [1,2,2]                  [2,2,1]
# P.unrank(-1)                 [1,2,2]                  ValueError
# [P.rank(x) for x in P]       [2,1,0]                  [2,1,0]
# Keeping fresh ranks and positions preserves both inverse identities.


def multiset_access(P):
    xs = list(P)
    n = len(xs)
    positions = all(P[i] == P.unrank(i % n) for i in range(-n, n))
    inverse = all(P.rank(P.unrank(i)) == i and P.unrank(P.rank(x)) == x
                  for i, x in enumerate(xs))
    return (P.list() == xs, P[::-_sage_const_2 ] == xs[::-_sage_const_2 ], positions and inverse)


# A fresh parent for each constructor. With an explicit length even k=n
# uses iteration order for rank and unrank. After P.list() the k=2 negative
# unrank gives [1,2] in Sage 10.10 vs ValueError in Sagebrush.
def access_rows(P):
    show(lambda: ([P.rank(x) for x in P], [P.unrank(i) for i in range(_sage_const_3 )]))
    show(lambda: (P.first(), P.last(), P[-_sage_const_3 ], P[-_sage_const_1 ], P[_sage_const_0 ], P[:_sage_const_2 ]))
    show(lambda: P[-_sage_const_4 ])
    show(lambda: P[_sage_const_3 ])
    show(lambda: P.unrank(-_sage_const_1 ))
    show(lambda: P.unrank(-_sage_const_3 ))
    show(lambda: P.unrank(_sage_const_3 ))
    show(lambda: P.unrank(_sage_const_4p0 ))
    show(lambda: P.unrank(float(_sage_const_4 )))


P = Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ])
access_rows(P)
access_rows(Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_2 ))
show(lambda: Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ]).unrank(_sage_const_0 ))
show(lambda: (P[_sage_const_0 ], P[-_sage_const_1 ], P[::-_sage_const_1 ], P[::_sage_const_2 ]))
show(lambda: P[:])
show(lambda: (P.list(), list(P), [P.rank(x) for x in P]))
show(lambda: multiset_access(Permutations([_sage_const_3 , _sage_const_1 , _sage_const_3 , _sage_const_2 , _sage_const_1 ])))
show(lambda: multiset_access(Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_2 )))
show(lambda: Permutations([_sage_const_3 , _sage_const_1 , _sage_const_3 , _sage_const_2 , _sage_const_1 ])[_sage_const_1 ::_sage_const_7 ])
show(lambda: Permutations([_sage_const_2 , 'x', _sage_const_2 ]).unrank(_sage_const_0 ))
show(lambda: Permutations([_sage_const_2 , 'x', _sage_const_2 ]).unrank(float(_sage_const_4 )))
show(lambda: Permutations([_sage_const_2 , 'x', _sage_const_2 ])[:])
show(lambda: Permutations([_sage_const_2 , 'x', _sage_const_2 ], _sage_const_3 ).unrank(_sage_const_0 ))
show(lambda: multiset_access(Permutations([_sage_const_3 , _sage_const_1 , _sage_const_3 , _sage_const_2 , _sage_const_1 ], _sage_const_3 )))
show(lambda: multiset_access(Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_3 )))
show(lambda: multiset_access(Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_0 )))
show(lambda: Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_4 ).first())
show(lambda: Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_4 ).last())
show(lambda: Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_4 ).unrank(_sage_const_0 ))
show(lambda: Permutations(['z', 'a', 'z']).unrank(_sage_const_0 ))
show(lambda: [(Q.first(), Q.last()) for Q in
              (Permutations(_sage_const_0 ), Permutations(_sage_const_3 ), Permutations([_sage_const_3 , _sage_const_1 , _sage_const_4 ], _sage_const_2 ),
               Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_0 ), Permutations([_sage_const_3 , _sage_const_1 , _sage_const_3 , _sage_const_2 , _sage_const_1 ], _sage_const_3 ))])


# Run the cached inputs too. Pin each side of the deliberate difference
# without asking the fresh Sage stdout rows to depend on a warmed parent.
try:
    import sage_all
    using_sagebrush = True
except ImportError:
    using_sagebrush = False


def after_listing(f, sage, sagebrush):
    try:
        result = f()
    except Exception as e:
        result = type(e).__name__
    print(result == (sagebrush if using_sagebrush else sage))


def listed_access(P):
    xs = P.list()
    return (list(P) == xs, P[::-_sage_const_2 ] == xs[::-_sage_const_2 ],
            all(P[i] == P.unrank(i) == xs[i] for i in range(-len(xs), len(xs))))


P = Permutations([_sage_const_2 , _sage_const_1 , _sage_const_1 ])
xs = P.list()
after_listing(lambda: [Permutations([_sage_const_2 , _sage_const_1 , _sage_const_1 ])[i] for i in range(-_sage_const_3 , _sage_const_3 )],
              xs * _sage_const_2 , xs[::-_sage_const_1 ] * _sage_const_2 )
after_listing(lambda: (xs[_sage_const_0 ], P[_sage_const_0 ], P.unrank(_sage_const_0 )),
              (xs[_sage_const_0 ], xs[_sage_const_0 ], xs[_sage_const_0 ]), (xs[_sage_const_0 ], xs[-_sage_const_1 ], xs[-_sage_const_1 ]))
after_listing(lambda: P.unrank(-_sage_const_1 ), xs[-_sage_const_1 ], 'ValueError')
P = Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ])
xs = P[:]
after_listing(lambda: Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ]).unrank(_sage_const_0 ), xs[_sage_const_0 ], xs[-_sage_const_1 ])
after_listing(lambda: (P[_sage_const_0 ], P[-_sage_const_1 ], P[::-_sage_const_1 ], P[::_sage_const_2 ]),
              (xs[_sage_const_0 ], xs[-_sage_const_1 ], xs[::-_sage_const_1 ], xs[::_sage_const_2 ]), (xs[-_sage_const_1 ], xs[_sage_const_0 ], xs[::-_sage_const_1 ], xs[::_sage_const_2 ]))
after_listing(lambda: listed_access(Permutations([_sage_const_3 , _sage_const_1 , _sage_const_3 , _sage_const_2 , _sage_const_1 ])), (True, True, True), 'ValueError')
after_listing(lambda: listed_access(Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_2 )), (True, True, True), 'ValueError')

# Range and slope constraints share the guarded iterator in both directions.
show(lambda: [(P, P.first(), P.last()) for P in
              (Partitions(_sage_const_6 , min_length=_sage_const_2 , max_length=_sage_const_3 ), Partitions(_sage_const_6 , min_length=_sage_const_2 , max_length=_sage_const_4 , min_slope=-_sage_const_1 ),
               Partitions(_sage_const_6 , min_length=_sage_const_1 , max_length=_sage_const_4 , min_part=_sage_const_2 , max_part=_sage_const_3 ))])
show(lambda: (Partitions(_sage_const_5 , min_length=_sage_const_2 , max_length=_sage_const_2 ), Partitions(_sage_const_5 , max_length=_sage_const_0 ),
              Partitions(_sage_const_5 , min_length=_sage_const_6 ).last(), Partitions(_sage_const_0 , min_length=_sage_const_1 )))
show(lambda: (Partitions(_sage_const_5 , min_slope=-_sage_const_1 ) is Partitions(_sage_const_5 , min_slope=-_sage_const_1 ),
              Partitions(_sage_const_5 , max_slope=_sage_const_0 ) is Partitions(_sage_const_5 )))
show(lambda: [(P([_sage_const_4 , _sage_const_1 ]), [_sage_const_4 , _sage_const_1 ] in P, [_sage_const_3 , _sage_const_2 ] in P, [_sage_const_2 , _sage_const_2 , _sage_const_1 ] in P)
              for P in [Partitions(_sage_const_5 , min_slope=-_sage_const_1 , max_length=_sage_const_2 )]])
show(lambda: Partitions(_sage_const_5 , parts_in=[_sage_const_2 , _sage_const_3 ], min_length=_sage_const_1 ))
show(lambda: Partitions(_sage_const_5 , parts_in=[_sage_const_2 , _sage_const_3 ])([_sage_const_4 , _sage_const_1 ]))

# Element operations keep the right parent and distinguish foreign arrangements.
show(lambda: [(c.parent(), c.reversed().parent(), c == Partition([_sage_const_3 , _sage_const_1 ]), (c + [_sage_const_1 ]).parent())
              for c in [Compositions(_sage_const_4 , length=_sage_const_2 )([_sage_const_3 , _sage_const_1 ])]])
show(lambda: [P[_sage_const_0 ].parent() is P for P in (Permutations(_sage_const_3 , _sage_const_2 ), Permutations([_sage_const_1 , _sage_const_3 , _sage_const_4 ], _sage_const_2 ),
                                           Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ]), Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_2 ))])
show(lambda: Permutations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_3 ).rank(Permutations([_sage_const_1 , _sage_const_2 , _sage_const_2 ], _sage_const_3 )[_sage_const_0 ]))

# Set partitions compare across parents: B's elements are elements of A.
A = SetPartitions(_sage_const_3 ); B = SetPartitions(_sage_const_3 , _sage_const_2 )
print(len(set(A) & set(B)), B.first() in A, A.rank(B.first()))

# Feasible part and length ranges at zero share the unrestricted parent.
print(Partitions(_sage_const_0 , max_length=_sage_const_2 ) == Partitions(_sage_const_0 ))
print([P is Partitions(_sage_const_0 ) for P in (Partitions(_sage_const_0 , max_length=_sage_const_0 ), Partitions(_sage_const_0 , min_part=_sage_const_2 ),
                                    Partitions(_sage_const_0 , length=_sage_const_0 , max_part=_sage_const_1 ), Partitions(_sage_const_0 , min_length=_sage_const_1 ),
                                    Partitions(_sage_const_0 , length=_sage_const_0 ), Partitions(_sage_const_0 , parts_in=[_sage_const_1 ]),
                                    Partitions(_sage_const_0 , max_length=_sage_const_2 , min_slope=-_sage_const_1 ))])
print(Partitions(_sage_const_2 , max_length=_sage_const_2 ) == Partitions(_sage_const_2 ))