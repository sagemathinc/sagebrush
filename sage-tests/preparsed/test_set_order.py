# Generated from ../test_set_order.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_4 = Integer(4); _sage_const_16 = Integer(16); _sage_const_11 = Integer(11); _sage_const_3 = Integer(3); _sage_const_27 = Integer(27); _sage_const_19 = Integer(19); _sage_const_9 = Integer(9); _sage_const_17 = Integer(17); _sage_const_8 = Integer(8); _sage_const_42 = Integer(42); _sage_const_10 = Integer(10); _sage_const_6 = Integer(6); _sage_const_24 = Integer(24); _sage_const_5 = Integer(5); _sage_const_32 = Integer(32); _sage_const_64 = Integer(64); _sage_const_7 = Integer(7)# Finite enumeration and lazy parents, pinned with Sage 10.10.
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