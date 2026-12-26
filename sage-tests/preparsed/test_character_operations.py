# Generated from ../test_character_operations.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_6 = Integer(6); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_5 = Integer(5); _sage_const_1000 = Integer(1000); _sage_const_9 = Integer(9); _sage_const_4p0 = RealNumber('4.0'); _sage_const_4 = Integer(4); _sage_const_7 = Integer(7); _sage_const_13 = Integer(13); _sage_const_31 = Integer(31); _sage_const_63 = Integer(63); _sage_const_10 = Integer(10); _sage_const_20 = Integer(20); _sage_const_2p0 = RealNumber('2.0'); _sage_const_8 = Integer(8); _sage_const_3p0 = RealNumber('3.0'); _sage_const_1p0 = RealNumber('1.0'); _sage_const_100 = Integer(100); _sage_const_2p5 = RealNumber('2.5')# Cycle types as partitions, and restriction, induction, tensor products and
# power operations of class functions
def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

# --- cycle types
G = SymmetricGroup(_sage_const_6 )
g = G('(1,2,3)(4,5)')
t = g.cycle_type()
print(t, g.cycle_type(singletons=False), g.cycle_type(as_list=True), g.cycle_type(False, True))
print(isinstance(t, list), isinstance(g.cycle_type(as_list=True), list), hasattr(t, 'count'), hasattr(t, 'append'))
print(t == [_sage_const_3 , _sage_const_2 , _sage_const_1 ], [_sage_const_3 , _sage_const_2 , _sage_const_1 ] == t, t != [_sage_const_3 , _sage_const_2 , _sage_const_1 ], t == (_sage_const_3 , _sage_const_2 , _sage_const_1 ), t == [_sage_const_1 , _sage_const_2 , _sage_const_3 ], t == Partition([_sage_const_3 , _sage_const_2 , _sage_const_1 ]))
print(hash(t) == hash(Partition([_sage_const_3 , _sage_const_2 , _sage_const_1 ])), {t: 'x'}[Partition([_sage_const_3 , _sage_const_2 , _sage_const_1 ])])
print(t.to_exp(), [t.to_exp(k) for k in [-_sage_const_1 , _sage_const_0 , _sage_const_2 , _sage_const_3 , _sage_const_5 ]], Partition([_sage_const_5 , _sage_const_1 , _sage_const_1 ]).to_exp())
print(Partition([]).to_exp(), Partition([]).to_exp(_sage_const_3 ), t.to_exp(_sage_const_5 /_sage_const_2 ), t.to_exp(None), len(t.to_exp(_sage_const_1000 )))
for k in [_sage_const_9 /_sage_const_2 , _sage_const_4p0 , 'a', [_sage_const_1 ]]:
    show(lambda: t.to_exp(k))
show(lambda: t.count(_sage_const_1 ))
print(G.one().cycle_type(), G.one().cycle_type(singletons=False), G.one().cycle_type(singletons=False) == [])
print(SymmetricGroup(_sage_const_0 ).one().cycle_type(), SymmetricGroup(_sage_const_1 ).one().cycle_type())
print(sorted({h.cycle_type() for h in SymmetricGroup(_sage_const_4 )}), sorted({h.cycle_type() for h in DihedralGroup(_sage_const_6 )}))
print(t < Partition([_sage_const_4 , _sage_const_1 , _sage_const_1 ]), t < Partition([_sage_const_2 , _sage_const_2 , _sage_const_2 ]), t <= t, t > t, t <= [_sage_const_3 , _sage_const_2 , _sage_const_1 ], [_sage_const_2 , _sage_const_2 , _sage_const_2 ] < t, Partition([_sage_const_3 ]) < Partition([_sage_const_3 , _sage_const_1 ]))
show(lambda: t < (_sage_const_4 , _sage_const_1 , _sage_const_1 ))
show(lambda: t < _sage_const_3 )
print(t + [_sage_const_1 , _sage_const_5 ], t.index(_sage_const_2 ), _sage_const_3  in t, _sage_const_4  in t, len(t), sum(t), lcm(t), t[_sage_const_0 ], t[_sage_const_1 :], list(reversed(t)))
show(lambda: t + (_sage_const_1 ,))
show(lambda: [_sage_const_1 ] + t)
show(lambda: t * _sage_const_2 )
show(lambda: t.index(_sage_const_7 ))
show(lambda: g.cycle_type(foo=_sage_const_1 ))
a, b, c = G.conjugacy_class(t), G.conjugacy_class([_sage_const_3 , _sage_const_2 , _sage_const_1 ]), G.conjugacy_class(g)
print(a, b, c)
print(a == b, b == a, b == c, c == b, a == G.conjugacy_class([_sage_const_4 , _sage_const_2 ]))
print(g in a, g in b, G.one() in b)
print(a.cardinality(), b.cardinality(), c.cardinality())
show(lambda: G.conjugacy_class(g.cycle_type(singletons=False)))
print([x.cycle_type().to_exp() for x in SymmetricGroup(_sage_const_5 ).conjugacy_classes_representatives()])
print([x.cycle_type() for x in DihedralGroup(_sage_const_6 ).conjugacy_classes_representatives()])

# --- restriction and induction
G = SymmetricGroup(_sage_const_4 ); A = AlternatingGroup(_sage_const_4 )
X = G.irreducible_characters()
print([x.values() for x in X])
print([x.restrict(A).values() for x in X])
print([x.restrict(G) == x for x in X], X[_sage_const_1 ].restrict(A), X[_sage_const_1 ].restrict(H=A).domain() == A)
print([x.induct(G).values() for x in A.irreducible_characters()])
print(A.trivial_character().induct(G=G))
print(X[_sage_const_1 ].restrict(SymmetricGroup(_sage_const_3 )).values(), X[_sage_const_1 ].restrict(SymmetricGroup(_sage_const_1 )).values(), X[_sage_const_1 ].restrict(PermutationGroup([])).values())
print(X[_sage_const_1 ].restrict(PermutationGroup(['(1,2)'], domain=(ellipsis_range(_sage_const_1 ,Ellipsis,_sage_const_7 )))).values(), X[_sage_const_1 ].restrict(DihedralGroup(_sage_const_4 )).values())
print(X[_sage_const_3 ].induct(SymmetricGroup(_sage_const_5 )).values(), X[_sage_const_1 ].induct(SymmetricGroup(_sage_const_6 )).values())
z = CyclotomicField(_sage_const_3 ).gen()
f = ClassFunction(G, [_sage_const_1 /_sage_const_2 , _sage_const_0 , _sage_const_1 , _sage_const_2 , -_sage_const_3 ]); h = ClassFunction(A, [_sage_const_1 /_sage_const_2 , _sage_const_3 , z, _sage_const_7 ])
print(f.restrict(A).values(), h.induct(G).values(), ClassFunction(A, [_sage_const_0 , _sage_const_0 , _sage_const_0 , _sage_const_0 ]).induct(G).values())
chi = X[_sage_const_1 ]
for H in [SymmetricGroup(_sage_const_5 ), CyclicPermutationGroup(_sage_const_5 ), PermutationGroup(['(1,2)(5,6)']), QuaternionGroup(), _sage_const_3 , 'a', [_sage_const_1 , _sage_const_2 ], G('(1,2)'), chi, ZZ, None]:
    show(lambda: chi.restrict(H).values())
for H in [SymmetricGroup(_sage_const_3 ), DihedralGroup(_sage_const_4 ), PermutationGroup(['(1,2,3,4,5)']), _sage_const_3 , 'a', [_sage_const_1 , _sage_const_2 ], G('(1,2)'), chi, ZZ, None]:
    show(lambda: chi.induct(H).values())
C = CyclicPermutationGroup(_sage_const_5 ); c = C.irreducible_characters()[_sage_const_1 ]
print([x.parent() for x in c.induct(DihedralGroup(_sage_const_5 )).values()], [x.parent() for x in c.restrict(C.subgroup([C.one()])).values()])
print([[x.induct(DihedralGroup(n)).values() for x in CyclicPermutationGroup(n).irreducible_characters()] for n in [_sage_const_5 , _sage_const_6 ]])
for K in [SymmetricGroup(_sage_const_5 ), AlternatingGroup(_sage_const_5 ), DihedralGroup(_sage_const_4 ), DihedralGroup(_sage_const_6 ), PSL(_sage_const_2 , _sage_const_7 )]:
    one = K.stabilizer(_sage_const_1 ).trivial_character().induct(K)
    print(one.values(), one.norm(), one.degree())
print([x.restrict(AlternatingGroup(_sage_const_6 )).values() for x in SymmetricGroup(_sage_const_6 ).irreducible_characters()])
print([x.induct(SymmetricGroup(_sage_const_6 )).values() for x in AlternatingGroup(_sage_const_6 ).irreducible_characters()])
print([x.restrict(DihedralGroup(_sage_const_7 )).values() for x in SymmetricGroup(_sage_const_7 ).irreducible_characters()[:_sage_const_6 ]])
print([x.induct(SymmetricGroup(_sage_const_6 )).values() for x in DihedralGroup(_sage_const_6 ).irreducible_characters()])

# --- tensor products, Adams operations and the existing powers
print(chi.tensor_product(chi).values(), chi.tensor_product(other=X[_sage_const_2 ]).values(), chi.tensor_product(chi) == chi*chi)
print(f.tensor_product(f).values(), chi.tensor_product(chi))
print(c.tensor_product(c).values(), [x.parent() for x in c.tensor_product(c.adams_operation(-_sage_const_1 )).values()])
for y in [A.trivial_character(), _sage_const_3 , _sage_const_1 /_sage_const_2 , 'a', None]:
    show(lambda: chi.tensor_product(y).values())
    show(lambda: chi.scalar_product(y))
show(lambda: (chi*A.trivial_character()).values())
show(lambda: chi*None)
show(lambda: chi*'a')
show(lambda: chi - None)
show(lambda: chi - 'a')
show(lambda: chi.tensor_product(chi, chi))
print([chi.adams_operation(k).values() for k in range(-_sage_const_4 , _sage_const_13 )])
print([chi.adams_operation(k).values() for k in [True, _sage_const_2 **_sage_const_31 , _sage_const_2 **_sage_const_63 , _sage_const_10 **_sage_const_20 , -_sage_const_10 **_sage_const_20 ]])
print([c.adams_operation(k).values() for k in range(-_sage_const_6 , _sage_const_7 )], f.adams_operation(k=_sage_const_2 ).values())
for k in [_sage_const_3 /_sage_const_2 , _sage_const_2 /_sage_const_1 , _sage_const_2p0 , '2', None, [_sage_const_2 ]]:
    show(lambda: chi.adams_operation(k).values())
    show(lambda: chi.symmetric_power(k).values())
    show(lambda: chi.exterior_power(k).values())
print(chi.symmetric_power(n=_sage_const_2 ).values(), chi.exterior_power(n=_sage_const_2 ).values(), chi.symmetric_power(True).values())
for K in [SymmetricGroup(_sage_const_5 ), AlternatingGroup(_sage_const_5 ), DihedralGroup(_sage_const_5 ), DihedralGroup(_sage_const_8 ), QuaternionGroup(), DiCyclicGroup(_sage_const_3 ), CyclicPermutationGroup(_sage_const_8 ), SymmetricGroup(_sage_const_6 )]:
    print(K)
    for x in K.irreducible_characters():
        print(x.adams_operation(_sage_const_2 ).values(), x.adams_operation(_sage_const_3 ).values(), x.adams_operation(-_sage_const_1 ).values())
        print(x.symmetric_power(_sage_const_2 ).values(), x.symmetric_power(_sage_const_3 ).values(), x.exterior_power(_sage_const_2 ).values(), x.exterior_power(_sage_const_3 ).values())
        print(x.determinant_character().values(), x.tensor_product(x).values(), x.tensor_product(x).norm())

# --- lengths of to_exp
ks = [_sage_const_0 , _sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_7 , -_sage_const_1 , None, SR(_sage_const_4 ), SR(_sage_const_3 ), SR(_sage_const_2 ), SR(-_sage_const_1 ), SR(_sage_const_1 /_sage_const_2 ), SR(_sage_const_4p0 ), SR(_sage_const_9 /_sage_const_2 ), pi, var('x'), x + _sage_const_1 , -_sage_const_1 /_sage_const_2 , _sage_const_1 /_sage_const_2 , _sage_const_4 /_sage_const_1 , _sage_const_3 /_sage_const_1 , _sage_const_1 /_sage_const_1 , _sage_const_3p0 , _sage_const_4p0 , _sage_const_1p0 , -_sage_const_1p0 , float(_sage_const_3 ), True, False, 'a', '4', [_sage_const_1 ], (_sage_const_4 ,), int(_sage_const_4 ), GF(_sage_const_7 )(_sage_const_4 ), Mod(_sage_const_4 , _sage_const_7 ), RR(_sage_const_5 ), oo, -oo, I, sqrt(_sage_const_2 ), sqrt(_sage_const_4 ), Partition([_sage_const_4 ]), {}]
for p in [[_sage_const_3 , _sage_const_1 ], [], [_sage_const_1 ], [_sage_const_3 , _sage_const_2 , _sage_const_1 ], [_sage_const_5 ]]:
    print(p)
    for k in ks:
        show(lambda: Partition(p).to_exp(k))

# --- sequences of values
s = SymmetricGroup(_sage_const_3 ).character([_sage_const_2 , _sage_const_0 , -_sage_const_1 ]); z = CyclotomicField(_sage_const_3 ).gen(); q = ClassFunction(SymmetricGroup(_sage_const_3 ), [_sage_const_1 /_sage_const_2 , _sage_const_1 , _sage_const_0 ])
from fractions import Fraction
for v in [s.values(), [_sage_const_1 , _sage_const_2 , _sage_const_3 ], (_sage_const_1 , _sage_const_2 , _sage_const_3 ), [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 ], [_sage_const_1 , _sage_const_2 , _sage_const_3 , 'a'], [_sage_const_1 , _sage_const_2 , _sage_const_3 , None], [_sage_const_1 , _sage_const_1 /_sage_const_2 , _sage_const_0 ], [_sage_const_1 , z, _sage_const_2 ], [CyclotomicField(_sage_const_5 ).gen(), _sage_const_0 , CyclotomicField(_sage_const_4 ).gen()], [_sage_const_2 **_sage_const_100 , _sage_const_1 , _sage_const_1 ], [int(_sage_const_1 ), int(_sage_const_2 ), int(_sage_const_3 )], (ellipsis_range(_sage_const_1 ,Ellipsis,_sage_const_3 )), vector([_sage_const_1 , _sage_const_2 , _sage_const_3 ]), vector(QQ, [_sage_const_1 , _sage_const_1 /_sage_const_2 , _sage_const_3 ]), Partition([_sage_const_3 , _sage_const_2 , _sage_const_1 ]), Permutation([_sage_const_3 , _sage_const_1 , _sage_const_2 ]), Composition([_sage_const_1 , _sage_const_2 , _sage_const_3 ]), [AA(_sage_const_2 ), QQbar(_sage_const_1 ), _sage_const_1 ], [sqrt(_sage_const_4 ), _sage_const_1 , _sage_const_1 ], f.values(), chi.values()]:
    show(lambda: s.tensor_product(v).values())
    show(lambda: q.tensor_product(v).values())
for v in [[_sage_const_1 , _sage_const_2 ], [], (), [[_sage_const_1 , _sage_const_2 , _sage_const_3 ]], [_sage_const_1 , _sage_const_2p0 , _sage_const_3 ], [_sage_const_1 , 'a', _sage_const_3 ], [_sage_const_1 , None, _sage_const_3 ], [True, _sage_const_1 , _sage_const_1 ], [_sage_const_1 , SR(_sage_const_2 ), _sage_const_3 ], [_sage_const_1 , sqrt(_sage_const_2 ), _sage_const_3 ], [_sage_const_1 , float(_sage_const_2 ), _sage_const_3 ], [Fraction('1'), _sage_const_1 , _sage_const_1 ], [AA(sqrt(_sage_const_2 )), _sage_const_1 , _sage_const_1 ], [GF(_sage_const_5 )(_sage_const_1 ), _sage_const_1 , _sage_const_1 ], [s], [_sage_const_2 ], '123', '', {_sage_const_1 : _sage_const_2 }, range(_sage_const_3 ), iter([_sage_const_1 , _sage_const_2 , _sage_const_3 ]), {_sage_const_1 , _sage_const_2 , _sage_const_3 }, b'abc', matrix([[_sage_const_1 , _sage_const_2 , _sage_const_3 ]]), _sage_const_2 , _sage_const_1 /_sage_const_2 , _sage_const_2p0 , float(_sage_const_2 ), SR(_sage_const_2 ), z, Set([_sage_const_1 , _sage_const_2 , _sage_const_3 ])]:
    show(lambda: s.tensor_product(v).values())
print(s.tensor_product([_sage_const_1 , _sage_const_2 , _sage_const_3 ]), s.tensor_product(other=[_sage_const_1 , _sage_const_2 , _sage_const_3 ]) == s*SymmetricGroup(_sage_const_3 ).character([_sage_const_1 , _sage_const_2 , _sage_const_3 ]))
print(chi.tensor_product([_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 ]).values(), SymmetricGroup(_sage_const_1 ).trivial_character().tensor_product([_sage_const_3 ]).values())
show(lambda: chi.tensor_product([_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 ]).values())

# --- Python's fractions, symbolic and other numbers as k
for k in [Fraction('0'), Fraction('1'), Fraction('2'), Fraction('-1'), Fraction('5/2'), Fraction('6/3'), SR(_sage_const_2 ), SR(_sage_const_2p0 ), SR(_sage_const_5 /_sage_const_2 ), SR(_sage_const_2p5 ), True, _sage_const_2p0 , _sage_const_2p5 , float(_sage_const_2 ), int(_sage_const_2 ), QQ(_sage_const_2 ), RR(_sage_const_2 ), AA(_sage_const_2 ), GF(_sage_const_5 )(_sage_const_2 ), Mod(_sage_const_2 , _sage_const_6 ), CC(_sage_const_2 ), ' 2 ', '2.0', pi, x]:
    show(lambda: s.adams_operation(k).values())
    show(lambda: s.symmetric_power(k).values())
    show(lambda: s.exterior_power(k).values())
print(s.adams_operation(Fraction('1000000000000000000000000000001')).values())

# --- class functions on other points
x1 = G.subgroup([G('(1,2,3)')]).trivial_character()
for K in [PermutationGroup([('a','b','c')]), PermutationGroup([('a','b','c')], domain=['b','c','a']), PermutationGroup([(_sage_const_4 ,_sage_const_5 ,_sage_const_6 )], domain=[_sage_const_4 ,_sage_const_5 ,_sage_const_6 ]), PermutationGroup([(_sage_const_4 ,_sage_const_5 ,_sage_const_6 )]), PermutationGroup([(_sage_const_2 ,_sage_const_3 ,_sage_const_4 )]), PermutationGroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_4 )]), G.subgroup([G('(1,2,4)')])]:
    y = K.trivial_character()
    show(lambda: (x1*y).values())
    show(lambda: (y*x1).values())
    show(lambda: x1.tensor_product(y).values())
    show(lambda: x1.scalar_product(y))
    show(lambda: y.scalar_product(x1))
    print(x1 == y, y == x1, x1 != y)
H = PermutationGroup([('a','b','c')]); y = H.trivial_character()
print((x1 + y).values(), (y + x1).values(), (x1 - y).values(), (y - x1).values())
u = SymmetricGroup(_sage_const_3 ).subgroup([(_sage_const_1 ,_sage_const_2 )]).character([_sage_const_1 , -_sage_const_1 ]); w = SymmetricGroup(['a','b']).character([_sage_const_1 , -_sage_const_1 ])
print((u + w).values(), (w + u).values(), u == w, w == u)
for t in ['u*w', 'w*u', 'u.tensor_product(w)', 'w.tensor_product(u)', 'u.scalar_product(w)', 'w.scalar_product(u)']:
    show(lambda: sage_eval(t, locals={'u': u, 'w': w}))

# --- one row for each
print(SymmetricGroup([_sage_const_2 ,_sage_const_3 ,_sage_const_4 ]).is_subgroup(AlternatingGroup(_sage_const_4 )), PermutationGroup([(_sage_const_2 ,_sage_const_3 ,_sage_const_4 )], domain=[_sage_const_2 ,_sage_const_3 ,_sage_const_4 ]).is_subgroup(AlternatingGroup(_sage_const_4 )), SymmetricGroup([_sage_const_2 ,_sage_const_3 ,_sage_const_4 ]).is_subgroup(SymmetricGroup(_sage_const_4 )))
for v in ['a', '', '2', [_sage_const_1 , _sage_const_2 ], (_sage_const_1 , _sage_const_2 ), [], ['a'], [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 ]]:
    show(lambda: s*v)
    show(lambda: v*s)
show(lambda: Partition([_sage_const_3 ,_sage_const_2 ,_sage_const_1 ]).to_exp(_sage_const_3p0 ))
show(lambda: Partition([_sage_const_3 ,_sage_const_2 ,_sage_const_1 ]).to_exp(SR(_sage_const_4 )))
show(lambda: SymmetricGroup(_sage_const_3 ).character([_sage_const_2 ,_sage_const_0 ,-_sage_const_1 ]).adams_operation(Fraction('2')).values())