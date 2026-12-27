# Generated from ../test_set_order.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_4 = Integer(4); _sage_const_16 = Integer(16); _sage_const_11 = Integer(11); _sage_const_3 = Integer(3); _sage_const_27 = Integer(27); _sage_const_19 = Integer(19); _sage_const_9 = Integer(9); _sage_const_17 = Integer(17); _sage_const_8 = Integer(8); _sage_const_42 = Integer(42); _sage_const_10 = Integer(10); _sage_const_6 = Integer(6); _sage_const_24 = Integer(24); _sage_const_5 = Integer(5); _sage_const_32 = Integer(32); _sage_const_64 = Integer(64); _sage_const_7 = Integer(7); _sage_const_0p5 = RealNumber('0.5'); _sage_const_0p0 = RealNumber('0.0'); _sage_const_100 = Integer(100); _sage_const_13 = Integer(13); _sage_const_30030 = Integer(30030); _sage_const_80 = Integer(80); _sage_const_9000000 = Integer(9000000); _sage_const_9900000 = Integer(9900000); _sage_const_9899999 = Integer(9899999); _sage_const_8999999 = Integer(8999999); _sage_const_14 = Integer(14); _sage_const_20 = Integer(20)# Finite enumeration and lazy parents, pinned with Sage 10.10.
import sys
sys.tracebacklimit = int(_sage_const_0 )


def check(probe):
    try:
        print(probe())
    except Exception as e:
        print(type(e).__name__)


def ranks(s):
    return len(s), s.cardinality(), s.list(), [s[j] for j in range(len(s))], s[-_sage_const_1 ], s[::-_sage_const_2 ]


def powers(s):
    if not s:
        return Set([s])
    tail = powers(Set(s[_sage_const_1 :]))
    return Set(t + Set([s[_sage_const_0 ]]) for t in tail) + tail


check(lambda: ranks(Set([_sage_const_4 , _sage_const_16 , _sage_const_2 , _sage_const_1 , _sage_const_4 ])))
check(lambda: Set([_sage_const_11 , _sage_const_3 , _sage_const_27 , _sage_const_19 ]))
check(lambda: Set([_sage_const_1 , _sage_const_9 , _sage_const_2 , _sage_const_17 , _sage_const_0 ]))
check(lambda: Set([_sage_const_1 , _sage_const_3 , _sage_const_2 /_sage_const_3 , _sage_const_1 ]))
check(lambda: Set([-_sage_const_1 /_sage_const_3 , _sage_const_3 /_sage_const_2 , _sage_const_1 /_sage_const_2 , -_sage_const_2 , _sage_const_8 , _sage_const_42 ]))
check(lambda: latex(Set([_sage_const_3 , _sage_const_1 /_sage_const_2 , _sage_const_1 ])))
check(lambda: Set([(_sage_const_3 ,), (_sage_const_4 ,), (_sage_const_3 , _sage_const_4 ), ()]))
check(lambda: Set(Subsets([_sage_const_3 , _sage_const_4 ])))
check(lambda: Set([_sage_const_16 , _sage_const_1 , _sage_const_2 ]).subsets(_sage_const_2 ).list())
check(lambda: powers(Set([_sage_const_1 , _sage_const_2 , _sage_const_4 ])))
check(lambda: Set(list(GF(_sage_const_9 , 'b'))))
check(lambda: Set(range(_sage_const_10 , _sage_const_1 , -_sage_const_2 )))
check(lambda: ranks(Set(range(_sage_const_6 ))))
check(lambda: Set([_sage_const_8 , _sage_const_3 , _sage_const_1 ]) + Set([_sage_const_8 , _sage_const_2 ]))
check(lambda: Set([_sage_const_8 , _sage_const_3 , _sage_const_1 ]) - Set([_sage_const_1 , _sage_const_2 ]))
check(lambda: Set([_sage_const_8 , _sage_const_3 , _sage_const_1 ]) & Set([_sage_const_1 , _sage_const_2 ]))
check(lambda: Set([_sage_const_0 , _sage_const_16 , _sage_const_4 , _sage_const_8 ]) ^ Set([_sage_const_4 , _sage_const_1 , _sage_const_17 ]))
check(lambda: Set([_sage_const_0 , _sage_const_8 , _sage_const_16 , _sage_const_24 ]) ^ Set([_sage_const_5 , _sage_const_8 , _sage_const_24 , _sage_const_0 , _sage_const_32 , _sage_const_64 ]))
check(lambda: Set([_sage_const_8 , _sage_const_0 , _sage_const_24 , _sage_const_4 , _sage_const_5 , _sage_const_9 , _sage_const_16 , _sage_const_11 , _sage_const_27 , _sage_const_19 , _sage_const_3 ]) - Set([_sage_const_16 ]))
check(lambda: Set([_sage_const_2 , _sage_const_3 ])[_sage_const_2 ])
check(lambda: Set([])[_sage_const_0 ])
check(lambda: Set([_sage_const_2 , _sage_const_3 ])[-_sage_const_3 ])
check(lambda: Set([_sage_const_2 , _sage_const_3 ])[_sage_const_1 /_sage_const_2 ])
check(lambda: Set([_sage_const_2 , _sage_const_3 ])[::_sage_const_0 ])
check(lambda: Set([_sage_const_2 ]) + [_sage_const_3 ])
check(lambda: Set(ZZ))
check(lambda: (Set(ZZ).cardinality(), Set(ZZ).is_finite(), _sage_const_1 /_sage_const_2  in Set(ZZ), Set(ZZ)[_sage_const_2 :_sage_const_8 :_sage_const_2 ]))
check(lambda: len(Set(ZZ)))
check(lambda: Set(ZZ)[-_sage_const_1 ])
check(lambda: Set(QQ))
check(lambda: len(Set(QQ)))
check(lambda: Set(Primes())[:_sage_const_4 ])
try:
    show(set([_sage_const_1 , _sage_const_3 , _sage_const_2 /_sage_const_3 , _sage_const_1 ]))
except Exception as e:
    print(type(e).__name__)
# Directly frozen subsets and copied sets can differ after a resize.
check(lambda: Subsets({_sage_const_1 , _sage_const_9 , _sage_const_2 , _sage_const_17 , _sage_const_0 }, _sage_const_1 ).list())
check(lambda: Subsets(Set([_sage_const_1 , _sage_const_9 , _sage_const_2 , _sage_const_17 , _sage_const_0 ]), _sage_const_1 ).list())
check(lambda: Subsets([_sage_const_1 , _sage_const_9 , _sage_const_2 , _sage_const_17 , _sage_const_0 ], _sage_const_5 ).list())
check(lambda: Subsets([_sage_const_1 , _sage_const_9 , _sage_const_2 , _sage_const_17 , _sage_const_0 ], _sage_const_5 ).unrank(_sage_const_0 ))
check(lambda: FiniteEnumeratedSet(Set([_sage_const_1 , _sage_const_9 , _sage_const_2 , _sage_const_17 , _sage_const_0 ])).list())
check(lambda: cartesian_product([Set([_sage_const_1 , _sage_const_9 , _sage_const_2 , _sage_const_17 , _sage_const_0 ]), [_sage_const_7 ]]).list())
check(lambda: cartesian_product([{_sage_const_1 , _sage_const_9 , _sage_const_2 , _sage_const_17 , _sage_const_0 }, [_sage_const_7 ]]).list())
check(lambda: Subsets([_sage_const_1 , _sage_const_9 , _sage_const_2 , _sage_const_17 , _sage_const_0 ], _sage_const_5 )([_sage_const_1 , _sage_const_9 , _sage_const_2 , _sage_const_17 , _sage_const_0 ]))
check(lambda: (Set(IntegerRange(oo)), Set(IntegerRange(_sage_const_2 , oo, _sage_const_3 ))[_sage_const_1 :_sage_const_5 ]))
check(lambda: Set(NonNegativeIntegers())[_sage_const_1 :_sage_const_6 ])
check(lambda: Set(cartesian_product([ZZ, [_sage_const_0 ]])))

# Membership uses both the hash and equality. Rank uses equality alone.
check(lambda: Set([_sage_const_1 /_sage_const_2 , _sage_const_0p5 ]).cardinality())
check(lambda: (_sage_const_1 /_sage_const_2  in Set([_sage_const_0p5 ]), _sage_const_0p5  in Set([_sage_const_1 /_sage_const_2 ]), Set([_sage_const_1 /_sage_const_2 ]).rank(_sage_const_0p5 )))
check(lambda: (Set([_sage_const_1 /_sage_const_2 ]) == Set([_sage_const_0p5 ]), Set([_sage_const_1 /_sage_const_2 ]).issubset(Set([_sage_const_0p5 ]))))
check(lambda: ((Set([_sage_const_1 /_sage_const_2 ]) + Set([_sage_const_0p5 ])).list(), Set([_sage_const_1 /_sage_const_2 , _sage_const_0p5 ]) - Set([_sage_const_0p5 ])))
check(lambda: (Set([Mod(_sage_const_0 , _sage_const_4 ), Mod(_sage_const_0 , _sage_const_6 )]).cardinality(), Mod(_sage_const_1 , _sage_const_6 ) in Set([Mod(_sage_const_1 , _sage_const_4 )])))
check(lambda: (Mod(_sage_const_0 , _sage_const_5 ) in Set([Mod(_sage_const_0 , _sage_const_4 )]), Mod(_sage_const_2 , _sage_const_4 ) in Set([Mod(_sage_const_0 , _sage_const_2 )])))
check(lambda: (Set([float(_sage_const_0 ), GF(_sage_const_2 )(_sage_const_0 )]).cardinality(), float(_sage_const_0 ) in Set([GF(_sage_const_2 )(_sage_const_0 )])))
check(lambda: (_sage_const_0p0  in Set([GF(_sage_const_2 )(_sage_const_0 )]), float(_sage_const_1 ) in Set([GF(_sage_const_2 )(_sage_const_1 )])))
check(lambda: Set([float('nan'), float('nan')]).cardinality())
check(lambda x=float('nan'): (len(Set([x, x])), x in Set([x]), float('nan') in Set([x])))

# Parent membership and the keys used in set operations can differ.
check(lambda: (_sage_const_2  in Set(GF(_sage_const_2 )), _sage_const_2  in Set(list(GF(_sage_const_2 ))), Set([_sage_const_2 ]) - Set(GF(_sage_const_2 ))))
check(lambda: (-_sage_const_1  in Set(GF(_sage_const_3 )), _sage_const_1 /_sage_const_2  in Set(GF(_sage_const_3 )), _sage_const_4  in Set(Zmod(_sage_const_4 ))))
check(lambda: Set(Compositions(_sage_const_1 )).cardinality())
check(lambda: ([_sage_const_1 ] in Set(Partitions(_sage_const_1 )), [_sage_const_2 , _sage_const_1 ] in Set(Partitions(_sage_const_3 )), [_sage_const_1 , _sage_const_2 ] in Set(Partitions(_sage_const_3 ))))
check(lambda: ([_sage_const_1 , _sage_const_2 ] in Set(Compositions(_sage_const_3 )), [_sage_const_3 ] in Set(Compositions(_sage_const_2 ))))
check(lambda: Set(Partitions(_sage_const_3 )).an_element())

# Unequal enumerated sets compare less in both directions, even for inclusion.
A, B, E = Set([_sage_const_1 ]), Set([_sage_const_2 ]), Set([_sage_const_1 , _sage_const_8 ])
check(lambda: (A < B, B < A, A <= B, A > B, A >= B, A.issubset(B)))
check(lambda: (A < E, E < A, E >= A, E.issuperset(A), E < Set([_sage_const_8 , _sage_const_1 ]), E >= Set([_sage_const_8 , _sage_const_1 ])))
check(lambda: A.union([_sage_const_2 ]))
check(lambda: A <= [_sage_const_1 ])
check(lambda: A >= [_sage_const_1 ])
check(lambda: (A >= {_sage_const_1 }, A <= {_sage_const_1 }, A < {_sage_const_1 }, A > {_sage_const_1 }, A >= frozenset([_sage_const_1 ])))
check(lambda: A <= {_sage_const_1 , _sage_const_2 })
check(lambda: A >= {_sage_const_2 })
check(lambda: Set([_sage_const_0 , _sage_const_1 ]) - iter([_sage_const_1 ]))
check(lambda: Set([_sage_const_0 , _sage_const_1 ]) - iter([_sage_const_1 , _sage_const_0 ]))
check(lambda: Set([_sage_const_1 /_sage_const_2 ]) - [_sage_const_0p5 ])


def remainder(it):
    return Set([_sage_const_1 , _sage_const_2 ]) - it, list(it)


check(lambda: remainder(iter([_sage_const_1 , _sage_const_2 , _sage_const_3 ])))
check(lambda: (E, E.list(), E.an_element(), E[_sage_const_0 ], E[-_sage_const_1 ], E[:], A + B))
check(lambda: A[_sage_const_1 ])
check(lambda: A[-_sage_const_2 ])
check(lambda: (A.rank(_sage_const_1 ), A.unrank(_sage_const_0 ), A.first(), A.last()))
check(lambda: (E.rank(_sage_const_1 ), E.rank(_sage_const_2 ), E.unrank(_sage_const_1 ), E.first(), E.last()))
check(lambda: E.unrank(-_sage_const_1 ))
check(lambda: E.unrank(_sage_const_1 /_sage_const_2 ))
check(lambda: Set().an_element())
check(lambda: Set().first())
check(lambda: Set().last())
check(lambda: (Set(None), Set(category=None)))
check(lambda: Set([[]]))
check(lambda: (Set([[_sage_const_1 ], [_sage_const_1 ]]).cardinality(), [] in Set([[]]), Set([[]]).an_element()))
check(lambda: Set(vector([_sage_const_1 ])))
check(lambda: Set(False))
check(lambda: Set(Compositions(_sage_const_100 )).cardinality())
check(lambda: (Mod(_sage_const_0 , _sage_const_5 ) in Set(range(_sage_const_5 , _sage_const_7 )), Set([_sage_const_1 /_sage_const_2 ]) - {_sage_const_0p5 }))
check(lambda: float(_sage_const_0 ) in Set(GF(_sage_const_4 , 'a')))

# Multiple residues match the same entry of the original right operand.
def toggles():
    a = Set([Mod(_sage_const_1 , p**_sage_const_2 ) for p in [_sage_const_2 , _sage_const_3 , _sage_const_5 , _sage_const_7 , _sage_const_11 , _sage_const_13 ]])
    b = Set([Mod(_sage_const_1 , _sage_const_30030 )] + list(range(_sage_const_2 , _sage_const_11 )))
    c = a.symmetric_difference(b)
    return len(c), len(c.list()), len(b.symmetric_difference(a)), len(b - a)


check(toggles)
check(lambda a=Set([Mod(_sage_const_1 , _sage_const_2 ), Mod(_sage_const_1 , _sage_const_3 )]), b=Set([_sage_const_1 ]):
      (len(a.symmetric_difference(b)), len(b.symmetric_difference(a))))
check(lambda: len(Set(range(_sage_const_1 , _sage_const_16 )) - Set([Mod(_sage_const_1 , _sage_const_2 ), Mod(_sage_const_1 , _sage_const_3 )])))

# Deduplicate the ground set by hash and equality, keeping input order.
def ground(s):
    return len(s), Subsets(s).cardinality(), s.subsets(_sage_const_1 ).cardinality(), Subsets(s).list()


check(lambda: ground(Set([_sage_const_1 /_sage_const_2 , _sage_const_0p5 ])))
check(lambda: Subsets([_sage_const_1 /_sage_const_2 , _sage_const_0p5 ]).list())
check(lambda s=Subsets([Mod(_sage_const_1 , _sage_const_4 ), Mod(_sage_const_1 , _sage_const_6 )]): (s.cardinality(), [len(t) for t in s]))
check(lambda s=Subsets([Mod(_sage_const_1 , _sage_const_4 )]): (Set([Mod(_sage_const_1 , _sage_const_6 )]) in s, s.rank([Mod(_sage_const_1 , _sage_const_6 )])))
check(lambda: [Subsets([_sage_const_1 /_sage_const_2 , _sage_const_0p5 ]).rank([v]) for v in [_sage_const_1 /_sage_const_2 , _sage_const_0p5 ]])
check(lambda: Subsets([_sage_const_1 /_sage_const_2 , _sage_const_0p5 ]).rank([_sage_const_1 /_sage_const_2 , _sage_const_0p5 ]))


def searches(a, b):
    s = Set([a])
    return b in s, s.rank(b), len(s - [b]), len(s - iter([b])), len(s - Set([b]))


check(lambda: searches(Mod(_sage_const_1 , _sage_const_4 ), Mod(_sage_const_1 , _sage_const_6 )))
check(lambda: searches(_sage_const_2 /_sage_const_3 , RR(_sage_const_2 /_sage_const_3 )))
check(lambda: searches(RR(_sage_const_2 /_sage_const_3 ), _sage_const_2 /_sage_const_3 ))
check(lambda: searches(Mod(_sage_const_0 , _sage_const_2 ), Mod(_sage_const_2 , _sage_const_4 )))
check(lambda x=float('nan'): searches(x, x))
check(lambda: (complex(_sage_const_0 ) in Set(GF(_sage_const_2 )), complex(_sage_const_0 ) in Set([GF(_sage_const_2 )(_sage_const_0 )]), complex(_sage_const_0 ) in Set(Zmod(_sage_const_4 ))))
check(lambda: (float(_sage_const_0 ) in Set(GF(_sage_const_2 )), float(_sage_const_0 ) in Set(Zmod(_sage_const_4 ))))

# Hashes of compound keys and conversions to native sets.
check(lambda: len(Set([(_sage_const_1 /_sage_const_2 ,), (_sage_const_0p5 ,)])))
check(lambda: len(Set([(Mod(_sage_const_1 , _sage_const_4 ),), (Mod(_sage_const_1 , _sage_const_6 ),)])))
check(lambda: len(Set([frozenset([_sage_const_1 /_sage_const_2 ]), frozenset([_sage_const_0p5 ])])))
check(lambda s=Set([_sage_const_1 /_sage_const_2 , _sage_const_0p5 ]): (len(s.set()), s == s.set(), len(s.frozenset()), s == s.frozenset()))
check(lambda: (hash(_sage_const_1 /_sage_const_2 ), hash(-_sage_const_1 /_sage_const_3 ), hash((_sage_const_1 /_sage_const_2 ,))))


def message(probe):
    try:
        print(probe())
    except Exception as e:
        print(type(e).__name__, str(e))


# Python 3.14 adds set element context to issuperset's TypeError.
# Compare the complete message with the native operation on each Python.
def comparison_error(probe):
    try:
        return probe()
    except TypeError as e:
        return type(e).__name__, str(e)


message(lambda: Set(matrix([[_sage_const_1 , _sage_const_2 ]])))
check(lambda: comparison_error(lambda: Set([_sage_const_1 ]).issuperset(Set([[]]))) == comparison_error(lambda: {_sage_const_1 }.issuperset([[]])))
message(lambda: Set([_sage_const_1 ]).issubset(Set([[]])))
message(lambda: Set(int(_sage_const_2 )))
check(lambda: Set([_sage_const_1 ]).issuperset(Set([_sage_const_2 , []])))
check(lambda: Set([_sage_const_1 ]).issubset(Set([_sage_const_1 , []])))
check(lambda: [Set([_sage_const_1 , _sage_const_2 ]).issubset(Set(iter(v))) for v in ([_sage_const_1 , _sage_const_2 , []], [_sage_const_2 , _sage_const_1 , _sage_const_1 ], [_sage_const_1 , _sage_const_4 , _sage_const_1 ])])
check(lambda: Set([_sage_const_1 ]).issubset(Set([[], _sage_const_1 ])))
check(lambda: Set([_sage_const_1 ]).issuperset(Set([[], _sage_const_2 ])))
check(lambda: [Set().issubset(Set(iter(v))) for v in ([], [_sage_const_1 ])])
check(lambda: Set([_sage_const_1 , _sage_const_2 ]).issubset(Set([_sage_const_1 , [], _sage_const_2 ])))
check(lambda: Set([_sage_const_1 , _sage_const_2 ]).issuperset(Set([_sage_const_1 , _sage_const_2 , []])))


# A comparison goes through an iterator only as far as it needs to.
def walks(a, b):
    out = []
    for method in ("issubset", "issuperset"):
        for wrap in (iter, list, Set):
            other = wrap(b)
            try:
                r = getattr(Set(a), method)(other)
            except TypeError:
                r = "TypeError"
            out.append((r, len(list(other))) if wrap is iter else r)
    return out


for b in ([], [_sage_const_1 ], [[]], [_sage_const_1 , []], [[], _sage_const_1 ], [[], _sage_const_1 , []], [[], _sage_const_2 , []], [_sage_const_2 , _sage_const_1 , [], _sage_const_3 ], [_sage_const_1 , [], _sage_const_2 ], [_sage_const_1 , _sage_const_1 , _sage_const_2 , []], [_sage_const_2 , _sage_const_3 , _sage_const_1 , _sage_const_4 ], [_sage_const_1 /_sage_const_2 , _sage_const_1 ],
          [_sage_const_1 , vector([_sage_const_1 ])], [vector([_sage_const_1 ]), _sage_const_1 ], [_sage_const_2 , matrix([[_sage_const_1 ]])], [matrix([[_sage_const_1 ]])]):
    check(lambda: [walks(a, b) for a in ([], [_sage_const_1 ], [_sage_const_1 , _sage_const_2 ], [_sage_const_2 , _sage_const_1 , _sage_const_3 ], [_sage_const_1 /_sage_const_2 ])])
check(lambda: (Set([_sage_const_1 , _sage_const_2 ]).issubset(iter(NonNegativeIntegers())), Set([_sage_const_1 , _sage_const_2 ]).issuperset(iter(NonNegativeIntegers()))))
check(lambda: Set([Mod(_sage_const_1 , _sage_const_4 ), Mod(_sage_const_1 , _sage_const_6 )]).issubset(iter([_sage_const_1 , _sage_const_1 ])))
check(lambda: Set([Mod(_sage_const_1 , _sage_const_4 ), Mod(_sage_const_1 , _sage_const_6 )]).issuperset(iter([_sage_const_1 , _sage_const_1 , _sage_const_2 ])))
check(lambda: (Set([_sage_const_1 /_sage_const_2 ]).issubset(iter([_sage_const_0p5 , _sage_const_1 /_sage_const_2 ])), Set([_sage_const_1 /_sage_const_2 ]).issubset(iter([_sage_const_0p5 ])), Set([_sage_const_1 /_sage_const_2 ]).issuperset(iter([_sage_const_1 /_sage_const_2 , _sage_const_0p5 ]))))
check(lambda: Set(IntegerRange(_sage_const_3 )).issubset(iter([_sage_const_2 , _sage_const_0 , _sage_const_5 , _sage_const_1 , []])))
check(lambda: (Set([vector([_sage_const_1 ])]), Set([matrix([[_sage_const_1 ]]), _sage_const_1 ]).cardinality(), _sage_const_1  in Set([_sage_const_1 , vector([_sage_const_1 ])])))
check(lambda: {_sage_const_1 } in Set([frozenset([_sage_const_1 ])]))
check(lambda: [Set(IntegerRange(n)).an_element() for n in [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 ]])
check(lambda: (Set(IntegerRange(_sage_const_2 , _sage_const_10 , _sage_const_2 )).list(), Set(IntegerRange(_sage_const_2 , _sage_const_10 , _sage_const_2 )).an_element()))

# Signed removals, compound hashes and copies of a directly frozen subset.
check(lambda: Set([ZZ(-i) for i in range(_sage_const_2 , _sage_const_7 )]).symmetric_difference(Set([QQ(-i) for i in range(_sage_const_2 , _sage_const_7 )])))
check(lambda: (lambda D: (D, len(D), D.list()))(Set([ZZ(-_sage_const_2 )]).symmetric_difference(Set([QQ(-_sage_const_2 )]))))
check(lambda: Set(range(-_sage_const_4 , _sage_const_5 )) - Set([QQ(-_sage_const_2 )]))
check(lambda: list(Set([(_sage_const_1 ,), (_sage_const_1 /_sage_const_2 ,)])))
check(lambda: (lambda K: list(Set([(K.gen(),), (K(_sage_const_1 ),)])))(GF(_sage_const_9 , 'b')))
check(lambda: list(Set([Set([_sage_const_1 ]), Set([_sage_const_1 /_sage_const_4 ])])))
check(lambda: Set([_sage_const_1 ]) - None)
check(lambda: Set([_sage_const_1 ]).issuperset(None))
check(lambda: Set([_sage_const_1 ]).issubset(None))
check(lambda: list(Subsets([_sage_const_1 , _sage_const_9 , _sage_const_2 , _sage_const_17 , _sage_const_0 ], _sage_const_5 ).unrank(_sage_const_0 ) + Set([])))
check(lambda: (lambda s: (list(Set([]) + s), list(s + Set([_sage_const_3 ])), list(s)))(Subsets([_sage_const_1 , _sage_const_9 , _sage_const_2 , _sage_const_17 , _sage_const_0 ], _sage_const_5 ).unrank(_sage_const_0 )))
check(lambda: Subsets({_sage_const_1 , _sage_const_3 , _sage_const_2 /_sage_const_3 }, _sage_const_1 ).list())

# Infinite parents must not iterate via polynomial-ring subscripts.
check(lambda: _sage_const_1  in Set(CC))
check(lambda: next(iter(Set(RR))))
check(lambda: next(iter(Set(ComplexField(_sage_const_80 )))))
check(lambda: (I in Set(CC), SR.var('t') in Set(CC), '1' in Set(CC), _sage_const_1 /_sage_const_3  in Set(ComplexField(_sage_const_80 ))))
check(lambda: len(Set(RR)))
check(lambda: Set(RR).list())
check(lambda: Set(SR))
check(lambda: (SR.var('t') in Set(SR), Set(SR).cardinality()))
check(lambda: _sage_const_2  in (Set(ZZ) + Set([_sage_const_1 /_sage_const_2 ])))
check(lambda: Set([_sage_const_1 , _sage_const_1 /_sage_const_2 ]) - Set(ZZ))
check(lambda: (lambda s: (s, _sage_const_1 /_sage_const_2  in s, _sage_const_1 /_sage_const_3  in s, s.cardinality(), s[_sage_const_0 ]))(Set([_sage_const_1 /_sage_const_2 ]) + Set(ZZ)))
check(lambda: Set(Permutations())[:_sage_const_3 ])
check(lambda: Set(Family(NonNegativeIntegers(), lambda i: i*i))[:_sage_const_3 ])
check(lambda: Set(Family(NonNegativeIntegers(), lambda i: i*i))[_sage_const_1 :_sage_const_6 :_sage_const_2 ])
check(lambda: Set(Permutations())[_sage_const_4 :_sage_const_0 :-_sage_const_1 ])
check(lambda: Set(Primes())[:_sage_const_3 :_sage_const_0 ])
check(lambda: Set(Primes()).cardinality())
check(lambda: (Set(Primes()).is_finite(), Set(Primes())[_sage_const_4 :_sage_const_0 :-_sage_const_1 ]))
check(lambda: Set(Primes())[-_sage_const_1 ])
check(lambda: Set(range(_sage_const_9000000 , _sage_const_9900000 ))[:_sage_const_3 ])
check(lambda: Set(range(_sage_const_9899999 , _sage_const_8999999 , -_sage_const_1 ))[-_sage_const_3 :])
check(lambda: list(Set(range(_sage_const_14 , _sage_const_19 ))))
try:
    show([{_sage_const_3 , _sage_const_1 , _sage_const_2 }])
    show(({_sage_const_3 , _sage_const_1 , _sage_const_2 }, {_sage_const_1 : frozenset([_sage_const_3 , _sage_const_1 , _sage_const_2 ])}))
except Exception as e:
    print(type(e).__name__)

# Exact symbolic keys share the hash of their rational value.
def rational_keys(r):
    t = SR(r)
    return len(Set([r, t])), Set([r]) - Set([t]), {r: _sage_const_1 }.get(t), {t: _sage_const_1 }.get(r), Subsets([r, t]).cardinality()


check(lambda: rational_keys(_sage_const_1 /_sage_const_2 ))
check(lambda: rational_keys(-_sage_const_1 /_sage_const_3 ))
check(lambda: len(Set([(_sage_const_2 /_sage_const_3 ,), (SR(_sage_const_2 /_sage_const_3 ),)])))
check(lambda: {_sage_const_1 /_sage_const_2 : _sage_const_1 }.get(log(_sage_const_2 )/log(_sage_const_4 )))


# Union uses the enumerated keys even before the parent has been listed.
def empty_union(parent):
    s = Set(parent)
    before = _sage_const_4  in s.union(Set()), _sage_const_4  in Set().union(Set(parent))
    s.list()
    return before, (_sage_const_4  in s.union(Set()), _sage_const_4  in Set().union(s)), _sage_const_4  in s


check(lambda: empty_union(GF(_sage_const_3 )))
check(lambda: empty_union(Zmod(_sage_const_4 )))
check(lambda s=Set(IntegerRange(_sage_const_0 , _sage_const_20 , _sage_const_4 )): (s.rank(_sage_const_4 ), s.unrank(_sage_const_1 ), s.last()))
check(lambda: Set(Partitions(_sage_const_4 )).rank(Partition([_sage_const_4 ])))
check(lambda s=Set(IntegerRange(_sage_const_0 , _sage_const_20 , _sage_const_4 )): (s.list(), (s + Set()).list(), (Set() + s).list()))
check(lambda: Set(Permutations(_sage_const_3 )).list())
check(lambda: Set(Subsets(_sage_const_4 , _sage_const_2 )).list())


def representatives(K):
    return [(v in Set(IntegerRange(_sage_const_1 , _sage_const_6 )), v in Set(Zmod(_sage_const_4 )), v in Set(Zmod(_sage_const_6 )), v in Set(range(_sage_const_1 , _sage_const_6 )))
            for v in (K(_sage_const_1 ), K(_sage_const_0 ), K.gen())]


check(lambda: representatives(GF(_sage_const_4 , 'a')))
check(lambda: representatives(GF(_sage_const_9 , 'b')))
check(lambda: (Set([_sage_const_1 ]) + Set(QQ))[:_sage_const_3 ])
check(lambda: (Set([_sage_const_1 ]) + Set(RR))[:_sage_const_3 ])
check(lambda: (Set(QQ) + Set([_sage_const_1 ]))[_sage_const_0 ])
check(lambda: (Set(ZZ) + Set(RR) + Set([_sage_const_1 ]))[:_sage_const_1 ])
check(lambda: (Set([_sage_const_1 ]) + Set(ZZ))[:_sage_const_3 ])


def iterator_metadata(s):
    return s.cardinality(), s.is_finite(), s.is_empty(), list(s)


check(lambda: iterator_metadata(Set(iter([[_sage_const_1 ], [_sage_const_2 ]]))))
check(lambda: iterator_metadata(Set(iter([[_sage_const_1 ]]))))
check(lambda: Set([[_sage_const_1 ], [_sage_const_2 ]]).is_empty())


# Copying an occupied table can compact it, but must not reinsert
# colliding keys when its size is unchanged.
def union_order(s):
    return list(s), s.last(), s.rank(-_sage_const_1 ), s.unrank(_sage_const_6 ), s[_sage_const_6 ]


check(lambda: union_order(Set().union(Set(IntegerRange(-_sage_const_5 , _sage_const_6 )))))
check(lambda: union_order(Set(IntegerRange(-_sage_const_5 , _sage_const_6 )) + Set()))
check(lambda: (Set() + Set(Partitions(_sage_const_6 )))[_sage_const_1 ])
check(lambda: Set(Partitions(_sage_const_6 )).union(Set()).unrank(_sage_const_1 ))
check(lambda s=Set(IntegerRange(_sage_const_14 , _sage_const_19 )): (s.list(), (Set() + s).list(), (s + Set()).list()))
check(lambda s=Set([_sage_const_1 , _sage_const_1 /_sage_const_2 , -_sage_const_1 , -_sage_const_2 , _sage_const_2 ]): (list(Set() + s), list(s.union(Set()))))