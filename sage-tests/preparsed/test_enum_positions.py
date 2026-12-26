# Generated from ../test_enum_positions.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_2 = Integer(2); _sage_const_7 = Integer(7); _sage_const_8 = Integer(8); _sage_const_6 = Integer(6); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_52 = Integer(52); _sage_const_13 = Integer(13); _sage_const_39 = Integer(39); _sage_const_9 = Integer(9)# Sage 10.10. Compare scalar access before and after explicit listing.
import sys
sys.tracebacklimit = int(_sage_const_0 )


def row(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)


def positions(C):
    return all(C.rank(tuple(x)) == i and C.unrank(i) == x for i, x in enumerate(C))


def listed_ranks(C):
    before = C.unrank(-_sage_const_1 )
    C.list()
    return before, C.unrank(-_sage_const_1 )


def fixed_rank():
    C = Combinations(_sage_const_4 , _sage_const_2 )
    C.list()
    return C.unrank(-_sage_const_1 )


row(lambda: Combinations(_sage_const_4 , _sage_const_2 ).rank((_sage_const_1 , _sage_const_2 )))
row(lambda: (positions(Combinations([_sage_const_7 , _sage_const_4 , _sage_const_8 , _sage_const_1 ])), positions(Combinations(_sage_const_6 , _sage_const_3 ))))
row(lambda: Combinations(_sage_const_4 , _sage_const_2 ).rank([_sage_const_1 , _sage_const_0 ]))
row(lambda: Combinations(_sage_const_4 ).rank((_sage_const_2 , _sage_const_2 )))
row(lambda: Combinations(_sage_const_4 , _sage_const_2 ).rank([_sage_const_1 , _sage_const_5 ]))
row(lambda: Combinations([_sage_const_2 , _sage_const_1 , _sage_const_2 ], _sage_const_2 ).rank((_sage_const_2 , _sage_const_1 )))
row(lambda: Combinations(_sage_const_52 , _sage_const_13 )[-_sage_const_1 ])
row(lambda: Combinations(_sage_const_52 , _sage_const_13 )[-_sage_const_2 ])
row(lambda: Combinations(_sage_const_52 , _sage_const_13 ).rank(tuple(range(_sage_const_39 , _sage_const_52 ))))
row(lambda: listed_ranks(Combinations(_sage_const_3 )))
row(fixed_rank)
row(lambda: (Combinations(_sage_const_4 , _sage_const_2 ).last(), Combinations(_sage_const_3 ).last(), Combinations(_sage_const_3 , _sage_const_0 ).last()))
row(lambda: Combinations(_sage_const_2 , _sage_const_3 ).last())


def live_family():
    v = [_sage_const_8 , _sage_const_9 ]
    F = Family([_sage_const_0 , _sage_const_1 ], v.__getitem__, lazy=True)
    F.list()
    v[_sage_const_1 ] = int(_sage_const_7 )
    # Iteration and endpoints are live. Explicit list and unrank keep the snapshot.
    return F[_sage_const_1 ], F.last(), list(F), F.unrank(_sage_const_1 ), F.list()


def nested_product():
    F = Family([_sage_const_3 , _sage_const_1 , _sage_const_3 ], lambda i: i*i)
    P = cartesian_product([F])
    Q = cartesian_product([[_sage_const_0 , _sage_const_1 ], P])
    R = cartesian_product([[_sage_const_2 , _sage_const_3 ], Q])
    P.list()
    return Q.cardinality(), Q[_sage_const_2 ], R.cardinality(), R[_sage_const_5 ]


row(live_family)
row(nested_product)
row(lambda: Partition([_sage_const_2 , _sage_const_1 ]).centralizer_size(t=SR(_sage_const_1 ), q=SR(_sage_const_1 )))
row(lambda: Partition([_sage_const_2 , _sage_const_1 ]).centralizer_size(t=SR(-_sage_const_1 ), q=SR(-_sage_const_1 )))
row(lambda: Partition([_sage_const_3 ]).centralizer_size(t=SR(-_sage_const_1 ), q=SR(-_sage_const_1 )))
row(lambda: (Partitions(-_sage_const_2 ).first(), Partitions(-_sage_const_2 ).an_element()))
row(lambda: (Partitions(-_sage_const_7 ), Partitions(-_sage_const_7 ).cardinality(), Partitions(-_sage_const_7 ).list()))
row(lambda: Partitions(-_sage_const_2 , length=_sage_const_2 ).first())
row(lambda: Compositions(_sage_const_3 , length=_sage_const_2 ).first().parent() == Compositions(_sage_const_3 , length=_sage_const_2 ))
row(lambda: Partitions(_sage_const_5 , max_slope=-_sage_const_1 ) == Partitions(_sage_const_5 , max_slope=-_sage_const_1 ))
row(lambda: (Compositions(_sage_const_3 , length=_sage_const_2 ) == Compositions(_sage_const_3 , length=_sage_const_1 ),
             Partitions(_sage_const_5 , max_slope=-_sage_const_1 ) == Partitions(_sage_const_5 , max_slope=-_sage_const_2 )))
row(lambda: Compositions(_sage_const_3 , length=_sage_const_2 ) == Compositions(_sage_const_3 , min_length=_sage_const_2 , max_length=_sage_const_2 ))
row(lambda: Compositions(_sage_const_3 ) == Compositions(_sage_const_3 , min_part=_sage_const_1 ))