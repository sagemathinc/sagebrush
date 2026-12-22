# Generated from ../test_b71_p1.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_6 = Integer(6)# Sage 10.10 oracle rows for combinatorics and permutation groups.
import sys
sys.tracebacklimit = _sage_const_0


def show(item, probe):
    try:
        print(item, repr(probe()))
    except Exception as e:
        print(item, type(e).__name__, str(e))


show("01", lambda: [catalan_number(n) for n in (-_sage_const_3 , -_sage_const_2 , -_sage_const_1 , _sage_const_0 , _sage_const_3 )])
show("02", lambda: (Subsets([_sage_const_2 , _sage_const_1 ], _sage_const_1 ).list(), Subsets(iter([_sage_const_3 , _sage_const_1 , _sage_const_3 , _sage_const_2 ]), _sage_const_2 ).list()))
show("03", lambda: [x in Subsets([]) for x in ([], (), set(), Set([]))])
show("04", lambda: [x in Partitions(_sage_const_0 ) for x in (iter([]), [], (), Partition([]), [_sage_const_0 , _sage_const_0 ])])
show("05", lambda: ([x in Compositions(_sage_const_0 ) for x in ([_sage_const_0 ], [_sage_const_0 , _sage_const_0 ], [], (), [_sage_const_1 , -_sage_const_1 ])],
                    [x in Compositions(_sage_const_2 ) for x in ([_sage_const_2 , _sage_const_0 ], [_sage_const_1 , _sage_const_1 ], (_sage_const_2 ,), [-_sage_const_1 , _sage_const_3 ])]))
show("06", lambda: [Word("abc")[i] for i in (slice(_sage_const_0 , _sage_const_1 ), slice(None, None, -_sage_const_1 ), slice(_sage_const_1 , _sage_const_1 ), _sage_const_0 )])
show("07", lambda: (Word("") == [], Partition([]) == (), Permutation([]) == (),
                    PermutationGroupElement("()") == "()", Partition([_sage_const_2 ]) == [_sage_const_2 ],
                    Permutation([_sage_const_2 , _sage_const_1 ]) == [_sage_const_2 , _sage_const_1 ],
                    PermutationGroupElement("(1,2)") == SymmetricGroup(_sage_const_3 )("(1,2)")))


def product_parents():
    transposition = SymmetricGroup(_sage_const_2 )("(1,2)")
    identity = SymmetricGroup(_sage_const_3 ).identity()
    disjoint = PermutationGroup(["(3,4)"]).gen()
    return [(str(g * h), (g * h).parent().order()) for g, h in
            ((transposition, identity), (identity, transposition), (transposition, disjoint))]


show("08", product_parents)
show("08", lambda: (SymmetricGroup(_sage_const_0 ).identity() * SymmetricGroup(_sage_const_1 ).identity()).parent().degree())
show("09", lambda: SymmetricGroup(_sage_const_1 ).is_transitive([_sage_const_1 , _sage_const_1 ]))
show("09", lambda: [SymmetricGroup(_sage_const_2 ).is_transitive(d) for d in
                    ([], [_sage_const_1 , _sage_const_1 , _sage_const_2 ], [_sage_const_1 , _sage_const_1 ], [_sage_const_1 , _sage_const_2 , _sage_const_3 ])])
show("10", lambda: [G.degree() for G in
                    (PermutationGroup([]), PermutationGroup(["()"]),
                     PermutationGroup([], domain=[]), PermutationGroup(["(3)"]))])
show("11", lambda: (SymmetricGroup(_sage_const_1 ) == AlternatingGroup(_sage_const_2 ),
                    hash(SymmetricGroup(_sage_const_1 )) == hash(AlternatingGroup(_sage_const_2 )),
                    SymmetricGroup(_sage_const_3 ) == CyclicPermutationGroup(_sage_const_6 )))
