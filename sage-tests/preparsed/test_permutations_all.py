# Generated from ../test_permutations_all.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_3 = Integer(3); _sage_const_0 = Integer(0); _sage_const_5 = Integer(5); _sage_const_12 = Integer(12); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_4 = Integer(4); _sage_const_6 = Integer(6)# Permutations(), the permutations of every size: enumeration, conversion and
# parent() asked together. Recorded with Sage 10.9.
import itertools
import pickle
P = Permutations()


def row(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


def about(p):
    Q = p.parent()
    return (p, Q, Q is P, Q == P, hash(Q) == hash(P), Q.cardinality(), p in Q)


row(lambda: about(P[_sage_const_3 ]))
row(lambda: about(P[_sage_const_0 ]))
row(lambda: about(P.unrank(_sage_const_5 )))
row(lambda: about(P.first()))
row(lambda: about(P.an_element()))
row(lambda: [p.parent() is P for p in itertools.islice(P, _sage_const_12 )])
row(lambda: [(p, p.parent() is P) for p in P[_sage_const_1 :_sage_const_5 ]])
row(lambda: {p.parent() for p in P[_sage_const_0 :_sage_const_12 ]})
row(lambda: about(Permutation([_sage_const_2 , _sage_const_1 ])))
row(lambda: Permutation([_sage_const_2 , _sage_const_1 ]).parent()[_sage_const_3 ])
row(lambda: Permutation([_sage_const_2 , _sage_const_1 ]).parent().unrank(_sage_const_5 ))
row(lambda: P.rank(P[_sage_const_5 ]))
row(lambda: about(P[_sage_const_5 ].inverse()))
row(lambda: about(Permutation(P[_sage_const_3 ])))
# conversion into P forgets the parent of the element, which keeps its own
q = Permutations(_sage_const_3 )([_sage_const_2 , _sage_const_1 , _sage_const_3 ])
row(lambda: about(P(q)))
row(lambda: q.parent())
row(lambda: about(P(P[_sage_const_3 ])))
row(lambda: about(P([_sage_const_2 , _sage_const_1 , _sage_const_3 ])))
row(lambda: Permutations(_sage_const_2 )(P[_sage_const_3 ]).parent())
row(lambda: P[_sage_const_3 ].parent())
# a tuple holds the images here, and is a cycle for Permutation
row(lambda: about(P((_sage_const_1 , _sage_const_2 , _sage_const_3 ))))
row(lambda: about(P((_sage_const_2 , _sage_const_1 ))))
row(lambda: about(P(())))
row(lambda: Permutation((_sage_const_1 , _sage_const_2 , _sage_const_3 )))
row(lambda: P([(_sage_const_1 , _sage_const_3 ), (_sage_const_2 , _sage_const_4 )]))
row(lambda: P([(_sage_const_1 , _sage_const_2 )]))
row(lambda: P("(1,2)"))
row(lambda: P([_sage_const_1 , _sage_const_1 ]))
row(lambda: P([_sage_const_0 , _sage_const_1 ]))
row(lambda: P([_sage_const_1 , _sage_const_3 ]))
row(lambda: P(_sage_const_5 ))
# the permutations of one size keep their finite parent, equal elements or not
row(lambda: (Permutations(_sage_const_2 )[_sage_const_1 ], Permutations(_sage_const_2 )[_sage_const_1 ].parent(), Permutations(_sage_const_2 )[_sage_const_1 ].parent().cardinality()))
row(lambda: (P[_sage_const_3 ] == Permutations(_sage_const_2 )[_sage_const_1 ], P[_sage_const_3 ].parent() == Permutations(_sage_const_2 )[_sage_const_1 ].parent()))
row(lambda: (P[_sage_const_3 ] in Permutations(_sage_const_2 ), Permutations(_sage_const_2 )[_sage_const_1 ] in P, P[_sage_const_3 ] in Permutations(_sage_const_3 )))
row(lambda: [p.parent() for p in DisjointUnionEnumeratedSets([Permutations(_sage_const_1 ), Permutations(_sage_const_2 )])])
row(lambda: [x[_sage_const_0 ].parent() is P for x in itertools.islice(cartesian_product([P, GF(_sage_const_2 )]), _sage_const_6 )])
row(lambda: P.list())
row(lambda: P.random_element())
row(lambda: about(pickle.loads(pickle.dumps(P[_sage_const_3 ]))))
# the partitions of every size, for comparison
A = Partitions()
row(lambda: [(p, p.parent() == A) for p in A[_sage_const_0 :_sage_const_5 ]])
row(lambda: (A(Partitions(_sage_const_3 )[_sage_const_1 ]).parent() == A, Partitions(_sage_const_3 )[_sage_const_1 ].parent() == A))
row(lambda: A[_sage_const_4 ].parent().cardinality())