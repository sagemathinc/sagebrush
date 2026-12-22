# Generated from ../test_elliptic_membership.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_5 = Integer(5); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_7 = Integer(7); _sage_const_4 = Integer(4); _sage_const_0p0 = RealNumber('0.0'); _sage_const_2 = Integer(2)# Zero compares as the point at infinity without coercion into the base field.
E = EllipticCurve(GF(_sage_const_5 ), [_sage_const_1 , _sage_const_1 ])

def show_point(arg):
    try:
        print(E(arg))
    except TypeError:
        print("TypeError")

print(GF(_sage_const_5 )(_sage_const_0 ) in E)
show_point(GF(_sage_const_5 )(_sage_const_0 ))
print([z in E for z in [ZZ(_sage_const_0 ), QQ(_sage_const_0 ), GF(_sage_const_7 )(_sage_const_0 ), Zmod(_sage_const_4 )(_sage_const_0 ), False, _sage_const_0p0 ]])
print([z in E for z in [_sage_const_5 , GF(_sage_const_5 )(_sage_const_1 ), True, None, "0", []]])
print(GF(_sage_const_5 )(_sage_const_0 ) in EllipticCurve(Zmod(_sage_const_5 ), [_sage_const_1 , _sage_const_1 ]))

# Nonzero vectors do not act as coordinate lists or tuples.
print([v in E for v in [vector([_sage_const_0 , _sage_const_1 , _sage_const_0 ]), vector([_sage_const_0 , _sage_const_1 ]), vector(GF(_sage_const_5 ), [_sage_const_0 , _sage_const_1 , _sage_const_0 ])]])
show_point(vector([_sage_const_0 , _sage_const_1 , _sage_const_0 ]))
print(vector([_sage_const_0 , _sage_const_0 , _sage_const_0 ]) in E)
show_point(vector([_sage_const_0 , _sage_const_0 , _sage_const_0 ]))
print([p in E for p in [[_sage_const_0 , _sage_const_1 , _sage_const_0 ], (_sage_const_0 , _sage_const_1 , _sage_const_0 ), [_sage_const_0 , _sage_const_1 ], [_sage_const_0 , _sage_const_0 , _sage_const_1 ],
                        E(_sage_const_0 ), EllipticCurve(GF(_sage_const_5 ), [_sage_const_1 , _sage_const_2 ])(_sage_const_0 )]])