# Generated from ../test_b71_p2.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_997 = Integer(997); _sage_const_6 = Integer(6); _sage_const_1000 = Integer(1000); _sage_const_4 = Integer(4); _sage_const_0p5 = RealNumber('0.5')# Sage 10.10 oracle rows for combinatorics and permutation groups.
import sys
sys.tracebacklimit = _sage_const_0


def show(item, probe):
    try:
        print(item, repr(probe()))
    except Exception as e:
        print(item, ("%s %s" % (type(e).__name__, str(e))).rstrip())


show("12", lambda: Permutation([_sage_const_1 ])(_sage_const_0 ))
show("12", lambda: Permutation([_sage_const_2 , _sage_const_1 ])(float(_sage_const_2 )))
show("12", lambda: Permutation([_sage_const_2 , _sage_const_1 ])(_sage_const_2 ))
show("13", lambda: Permutation([(_sage_const_1 , _sage_const_1 )]))
show("13", lambda: Permutation("(1,2)(2,3)"))
show("13", lambda: Permutation([(_sage_const_3 ,)]))
show("14", lambda: (SymmetricGroup(_sage_const_1 ).is_subgroup(SymmetricGroup(_sage_const_2 )),
                    SymmetricGroup(_sage_const_2 ).is_subgroup(SymmetricGroup(_sage_const_1 ))))
show("15", lambda: SymmetricGroup(_sage_const_2 ).is_normal(SymmetricGroup(_sage_const_1 )))
show("15", lambda: (AlternatingGroup(_sage_const_3 ).is_normal(SymmetricGroup(_sage_const_3 )),
                    PermutationGroup(["(1,2)"]).is_normal(SymmetricGroup(_sage_const_3 ))))
show("16", lambda: [SymmetricGroup(_sage_const_2 ).is_primitive(d) for d in ([], [_sage_const_1 ], [_sage_const_1 , _sage_const_2 , _sage_const_2 ], [_sage_const_3 ])])
show("16", lambda: PermutationGroup(["(1,2)"], domain=[_sage_const_1 , _sage_const_2 , _sage_const_3 ]).is_primitive([_sage_const_3 ]))
show("17", lambda: PermutationGroup(["(1,2)"], domain=[_sage_const_1 ]).order())
show("17", lambda: PermutationGroup(["(2)"], domain=[_sage_const_1 ]).order())
show("17", lambda: PermutationGroup([SymmetricGroup(_sage_const_2 ).identity()], domain=[_sage_const_1 ]).degree())
show("18", lambda: DihedralGroup(_sage_const_0 ).order())
show("18", lambda: DihedralGroup(-_sage_const_1 ).order())
show("18", lambda: [DihedralGroup(n).order() for n in (_sage_const_1 , _sage_const_2 , _sage_const_3 )])
show("19", lambda: Set([GF(_sage_const_2 )(_sage_const_1 ), GF(_sage_const_3 )(_sage_const_1 )]).list())
show("19", lambda: Set([GF(_sage_const_2 )(_sage_const_1 ), GF(_sage_const_3 )(_sage_const_0 ), GF(_sage_const_3 )(_sage_const_1 )]).list())
show("20", lambda: Partitions(_sage_const_997 , max_part=_sage_const_1 ).cardinality())
show("20", lambda: Partitions(_sage_const_6 , max_part=_sage_const_3 , min_part=_sage_const_2 , length=_sage_const_3 ).list())
show("21", lambda: next(iter(Combinations(_sage_const_997 , _sage_const_0 ))))
show("21", lambda: len(next(iter(Permutations(_sage_const_997 )))))
show("21", lambda: len(next(iter(Compositions(_sage_const_1000 )))))
show("21", lambda: next(iter(Combinations(list(range(_sage_const_1000 )) + [_sage_const_0 ], _sage_const_1 ))))
show("21", lambda: len(next(iter(Permutations([_sage_const_0 ] * _sage_const_1000 )))))
show("21", lambda: (Combinations([_sage_const_1 , _sage_const_2 , _sage_const_1 ], _sage_const_2 ).list(), Permutations([_sage_const_1 , _sage_const_2 , _sage_const_1 ]).list(),
                    Compositions(_sage_const_4 ).list()))


def first_partition():
    partitions = Partitions(_sage_const_1 , max_part=_sage_const_0 )
    first = partitions.first()
    return first, first in partitions, partitions.list()


show("22", first_partition)
show("22", lambda: Partitions(_sage_const_1 , length=_sage_const_2 ).first())
show("23", lambda: catalan_number(float(_sage_const_0p5 )))
show("23", lambda: catalan_number(QQ(_sage_const_1 ) / _sage_const_2 ))
show("23", lambda: catalan_number("2"))
show("24", lambda: number_of_partitions(-_sage_const_1 ))
show("24", lambda: number_of_partitions(_sage_const_0 ))
show("25", lambda: [(binomial(x, _sage_const_0 ), str(parent(binomial(x, _sage_const_0 ))))
                    for x in (float(_sage_const_0p5 ), QQ(_sage_const_1 ) / _sage_const_2 , RR("0.5"))])
show("25", lambda: [binomial(float(_sage_const_0p5 ), k) for k in (-_sage_const_1 , _sage_const_0 , _sage_const_1 , _sage_const_2 )])
show("25", lambda: binomial(float(_sage_const_0p5 ), float(_sage_const_0p5 )))
show("25", lambda: binomial(_sage_const_2 , float(_sage_const_0p5 )))
show("26", lambda: binomial(GF(_sage_const_3 )(_sage_const_1 ), _sage_const_0 ))
show("26", lambda: binomial(Zmod(_sage_const_6 )(_sage_const_2 ), _sage_const_0 ))
show("27", lambda: Word("a", alphabet="a"))
show("27", lambda: Word("z", alphabet="a"))
show("27", lambda: repr(Word("ba", alphabet="ba")[_sage_const_1 :].parent()))
show("28", lambda: [Word(s).is_lyndon() for s in ("", "a", "ab", "ba", "aa", "aab", "abab", "aba")])
show("28", lambda: [Word(s, alphabet="ba").is_lyndon() for s in ("ab", "ba")])
show("29", lambda: (repr(Poset()), Poset().cardinality(), Poset().list()))
show("29", lambda: (sorted(Poset([[_sage_const_1 , _sage_const_2 , _sage_const_3 ], [(_sage_const_1 , _sage_const_3 ), (_sage_const_2 , _sage_const_3 )]]).minimal_elements()),
                    Poset([[_sage_const_1 , _sage_const_2 , _sage_const_3 ], [(_sage_const_1 , _sage_const_3 ), (_sage_const_2 , _sage_const_3 )]]).maximal_elements()))
show("29", lambda: Poset([[_sage_const_1 , _sage_const_2 ], [(_sage_const_1 , _sage_const_2 ), (_sage_const_2 , _sage_const_1 )]]))
show("30", lambda: Tableau([[]]))
show("30", lambda: Tableau([[_sage_const_1 ], []]))
show("30", lambda: Tableau([[_sage_const_1 ], [_sage_const_2 , _sage_const_3 ]]))
show("30", lambda: Tableau([]))
show("31", lambda: Tableau([[_sage_const_2 , _sage_const_1 ]]).schuetzenberger_involution())
show("31", lambda: Tableau([[_sage_const_1 ], [_sage_const_1 ]]).schuetzenberger_involution())
show("31", lambda: Tableau([[_sage_const_1 , _sage_const_2 ], [_sage_const_3 ]]).schuetzenberger_involution(n=_sage_const_4 ))
show("32", lambda: SymmetricGroup(_sage_const_2 ).order())
