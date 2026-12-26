# Generated from ../test_character_operations.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_6 = Integer(6); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_5 = Integer(5); _sage_const_1000 = Integer(1000); _sage_const_9 = Integer(9); _sage_const_4p0 = RealNumber('4.0'); _sage_const_4 = Integer(4); _sage_const_7 = Integer(7); _sage_const_13 = Integer(13); _sage_const_31 = Integer(31); _sage_const_63 = Integer(63); _sage_const_10 = Integer(10); _sage_const_20 = Integer(20); _sage_const_2p0 = RealNumber('2.0'); _sage_const_8 = Integer(8)# Cycle types as partitions, and restriction, induction, tensor products and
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