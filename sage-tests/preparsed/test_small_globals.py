# Generated from ../test_small_globals.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_8 = Integer(8); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_10 = Integer(10); _sage_const_9 = Integer(9); _sage_const_48 = Integer(48); _sage_const_756 = Integer(756); _sage_const_120 = Integer(120); _sage_const_36 = Integer(36); _sage_const_26 = Integer(26); _sage_const_101 = Integer(101); _sage_const_13 = Integer(13); _sage_const_12 = Integer(12); _sage_const_3p5 = RealNumber('3.5'); _sage_const_11 = Integer(11); _sage_const_64 = Integer(64); _sage_const_60 = Integer(60); _sage_const_1p5 = RealNumber('1.5')# Sage 10.10. Keep errors on their own rows so that later probes still run.
def error(f):
    try:
        print(f())
    except Exception as exc:
        print(type(exc).__name__, str(exc))

items = [(_sage_const_4 , [_sage_const_5 , _sage_const_6 ]), [_sage_const_7 ], _sage_const_8 ]
print(flatten(items, max_level=_sage_const_1 ), flatten(items))
print(flatten([[_sage_const_4 ], (_sage_const_5 , _sage_const_6 )], ltypes=tuple), flatten([[_sage_const_1 ]], max_level=_sage_const_0 ))
print(add(i**_sage_const_2  for i in range(_sage_const_5 )), mul([_sage_const_2 , _sage_const_3 , _sage_const_4 ], _sage_const_5 ), reduce(lambda a, b: a-b, [_sage_const_2 , _sage_const_3 ], _sage_const_10 ))
print(add([]), mul([]), compose(lambda a: a+_sage_const_1 , lambda a: _sage_const_3 *a)(_sage_const_4 ))
it = iter([_sage_const_4 , _sage_const_7 , _sage_const_9 ])
print(exists(it, is_odd), next(it), exists([], is_odd))
print(is_odd(-_sage_const_5 ), is_odd(_sage_const_2 /_sage_const_3 ), is_odd(Mod(_sage_const_3 , _sage_const_8 )), odd_part(_sage_const_0 ), odd_part(-_sage_const_48 ), prime_to_m_part(-_sage_const_756 , _sage_const_6 ))
print(ZZ(_sage_const_120 ).odd_part(), ZZ(_sage_const_36 ).prime_to_m_part(_sage_const_2 ), prime_to_m_part(-_sage_const_8 , _sage_const_0 ))
error(lambda: is_odd(Mod(_sage_const_3 , _sage_const_7 )))
error(lambda: prime_to_m_part(_sage_const_0 , _sage_const_3 ))
error(lambda: odd_part(_sage_const_3 /_sage_const_4 ))
print(rational_reconstruction(_sage_const_26 , _sage_const_101 ), Mod(_sage_const_26 , _sage_const_101 ).rational_reconstruction(), Mod(_sage_const_7 , _sage_const_13 ).rational_reconstruction())
error(lambda: rational_reconstruction(_sage_const_5 , -_sage_const_12 ))
error(lambda: Mod(_sage_const_5 , _sage_const_12 ).rational_reconstruction())
print(charpoly(matrix(ZZ, [[_sage_const_1 , _sage_const_3 ], [_sage_const_2 , _sage_const_4 ]]), 'z'))
error(lambda: charpoly(_sage_const_2 ))
print(objgen(QQ['w']), gen(QQ['w'])**_sage_const_2 )
print(log2, float(log2), RR(log2), RealField(_sage_const_120 )(log2))
q = (_sage_const_1 -log2)/(_sage_const_1 +log2)
print(q, RealField(_sage_const_120 )(q), log(_sage_const_2 ))

v = Sequence([_sage_const_3 , _sage_const_5 /_sage_const_7 ])
print(v, type(v), type(v[_sage_const_0 ]), v.universe(), v.is_immutable(), isinstance(v, list))
v[_sage_const_1 ] = ZZ(_sage_const_4 )
v.append(_sage_const_5 )
print(list(v), parent(v[_sage_const_1 ]), parent(v[_sage_const_2 ]))
v.set_immutable()
print(v.is_immutable(), v[:].is_immutable(), v[:].universe())
error(lambda: v.__setitem__(_sage_const_0 , _sage_const_3 ))
error(lambda: v.append(_sage_const_2 ))
print(Sequence([_sage_const_3 , _sage_const_4 ]).universe(), Sequence([]).universe(), Sequence([_sage_const_3 , 'x']).universe())
print(Sequence([_sage_const_1 , _sage_const_3p5 ]).universe(), Sequence([_sage_const_2 ], QQ, immutable=True).is_immutable())
print(Sequence([_sage_const_2 /_sage_const_3 , pi]).universe(), Sequence([_sage_const_1 , _sage_const_2 /_sage_const_3 ], check=False)[_sage_const_0 ].parent())
B = basis(QQ**_sage_const_2 )
print(type(B), B.universe(), B.is_immutable(), list(B))
print(basis(QQ**_sage_const_0 ).universe(), basis(GF(_sage_const_5 )**_sage_const_2 ).universe())
print(latex(Sequence([_sage_const_1 , _sage_const_2 /_sage_const_3 ])), latex(basis(QQ**_sage_const_2 )))

# Conversions must preserve the input, including the modulus.
from decimal import Decimal
error(lambda: rational_reconstruction(Decimal(".5"), _sage_const_2 ))
error(lambda: rational_reconstruction(_sage_const_1 , Decimal("2.9")))
class Truncates:
    def __int__(self):
        return int(_sage_const_1 )
error(lambda: rational_reconstruction(Truncates(), _sage_const_2 ))
error(lambda: rational_reconstruction(_sage_const_1 /_sage_const_2 , _sage_const_2 ))
print(rational_reconstruction(GF(_sage_const_4 )(_sage_const_1 ), _sage_const_2 ), rational_reconstruction(GF(_sage_const_9 )(_sage_const_2 ), _sage_const_11 ))
error(lambda: rational_reconstruction(GF(_sage_const_4 ).gen(), _sage_const_2 ))
print(rational_reconstruction(RIF(_sage_const_1 ), _sage_const_2 ), rational_reconstruction(_sage_const_1 , RIF(_sage_const_2 )))
error(lambda: rational_reconstruction(RIF(_sage_const_1 , _sage_const_2 ), _sage_const_2 ))
error(lambda: rational_reconstruction(RIF(_sage_const_1 /_sage_const_2 ), _sage_const_2 ))
P = ZZ['x', 'y']
print(rational_reconstruction(P(_sage_const_1 ), _sage_const_2 ), rational_reconstruction(_sage_const_1 , P(_sage_const_2 )))
error(lambda: rational_reconstruction(P.gen(), _sage_const_2 ))
error(lambda: rational_reconstruction(ZZ['t'].gen(), _sage_const_2 ))
error(lambda: rational_reconstruction(QQ['x', 'y'](_sage_const_1 /_sage_const_2 ), _sage_const_2 ))
print(rational_reconstruction(GF(_sage_const_5 )['t'](_sage_const_2 ), _sage_const_11 ), rational_reconstruction(RR['t'](_sage_const_1 ), _sage_const_2 ))
print(ZZ(_sage_const_1 ).rational_reconstruction(_sage_const_2 ), rational_reconstruction(_sage_const_1 , QQ(_sage_const_2 )))
error(lambda: ZZ(_sage_const_1 ).rational_reconstruction(QQ(_sage_const_2 )))
error(lambda: ZZ(_sage_const_1 ).rational_reconstruction(RR(_sage_const_2 )))
error(lambda: rational_reconstruction(_sage_const_2 , -_sage_const_5 ))

K = matrix([[_sage_const_0 ]]).right_kernel()
print(K.basis().universe() == K, K.basis().is_immutable(), (QQ**_sage_const_1 ).basis().universe() == QQ**_sage_const_1 )
error(lambda: K.basis().pop())
error(lambda: K.basis().append(_sage_const_0 ))
print((_sage_const_12 ).odd_part(), (_sage_const_12 ).prime_to_m_part(_sage_const_2 ))
print(ZZ.gen(), ZZ.objgen(), ZZ.gen(n=_sage_const_0 ))
error(lambda: ZZ.gen(_sage_const_1 ))
print(GF(_sage_const_2 ).gen(), Zmod(_sage_const_4 ).gen(), GF(_sage_const_3 ).objgen())
error(lambda: GF(_sage_const_2 ).gen(_sage_const_1 ))
error(lambda: GF(_sage_const_7 ).gen(-_sage_const_1 ))
error(lambda: Zmod(_sage_const_4 ).gen(_sage_const_1 ))

print(matrix(Zmod(_sage_const_4 ), _sage_const_3 , {(_sage_const_1 , _sage_const_0 ): _sage_const_2 }).charpoly())
A = matrix(Zmod(_sage_const_6 ), [[_sage_const_2 , _sage_const_3 , _sage_const_1 ], [_sage_const_2 , _sage_const_0 , _sage_const_4 ], [_sage_const_3 , _sage_const_5 , _sage_const_2 ]])
print(charpoly(A, 't'), A.charpoly().base_ring())
error(lambda: matrix([[_sage_const_1 , _sage_const_2 ]]).charpoly())
error(lambda: charpoly(matrix(QQ, _sage_const_1 , _sage_const_2 )))
print(I.charpoly(), charpoly(I, 't'), I.charpoly().parent())
print((_sage_const_1 /_sage_const_2  + I/_sage_const_3 ).charpoly('w'), hasattr(var('u'), 'charpoly'))
from fractions import Fraction
error(lambda: rational_reconstruction(Fraction(int(_sage_const_1 ), int(_sage_const_1 )), _sage_const_2 ))
error(lambda: GF(_sage_const_2 ).gen(n=_sage_const_1 ))
error(lambda: Zmod(_sage_const_4 ).gen(i=_sage_const_1 ))
error(lambda: matrix(GF(_sage_const_2 ), _sage_const_1 , _sage_const_2 ).charpoly())
error(lambda: matrix(GF(_sage_const_9 ), _sage_const_1 , _sage_const_2 ).charpoly())
error(lambda: matrix(Zmod(_sage_const_4 ), _sage_const_1 , _sage_const_2 ).charpoly())
error(lambda: matrix(Zmod(_sage_const_2 **_sage_const_64 ), _sage_const_1 , _sage_const_2 ).charpoly())
Q = QQ['x', 'y']
print(Q.has_coerce_map_from(ZZ), Q.coerce(ZZ(_sage_const_2 )))

# Symbolic numbers retain the exact conversion rules of their values.
a = SR(RR(_sage_const_2 ))
print(Integer(a), ZZ(a), QQ((a, _sage_const_3 )), catalan_number(a))
print(Integer(SR(RDF(_sage_const_2 ))), Integer(SR(RealField(_sage_const_120 )(_sage_const_2 )**_sage_const_60  + _sage_const_1 )))
error(lambda: Integer(SR(RR(_sage_const_1p5 ))))
error(lambda: QQ((SR(RR(_sage_const_1p5 )), _sage_const_3 )))
error(lambda: catalan_number(SR(RR(_sage_const_1p5 ))))
error(lambda: rational_reconstruction(RR(_sage_const_1p5 ), ZZ(_sage_const_2 )))
# The CLI represents ZZ elements by int. Where the types are distinct,
# the method must reject a Python int even when the global accepts it.
def typed_modulus():
    try:
        result = ZZ(_sage_const_1 ).rational_reconstruction(int(_sage_const_2 ))
    except TypeError as exc:
        return str(exc) == "Argument 'm' has incorrect type (expected sage.rings.integer.Integer, got int)"
    return type(ZZ(_sage_const_2 )) is int and result == ZZ(_sage_const_1 )
print(typed_modulus())

# A Gaussian rational keeps its degree even if it simplifies to a real.
print(hasattr(I, 'charpoly'), hasattr(SR(I), 'charpoly'), hasattr(SR(_sage_const_0 ) + I, 'charpoly'))
error(lambda: charpoly(SR(I)))
print(charpoly(I**_sage_const_2 ), charpoly(I-I), charpoly(I/I), charpoly(-I))
print((I + _sage_const_1 /_sage_const_2  - I).charpoly(var='t'), (_sage_const_1  + I).conjugate().charpoly())
print(I.real().charpoly(), I.imag().charpoly(), I.charpoly(algorithm='matrix'))
error(lambda: I.charpoly(bits=_sage_const_10 ))

# Both the sequence and its entries are immutable. A copy is writable.
from copy import copy
for R in [QQ, ZZ, GF(_sage_const_5 ), GF(_sage_const_4 )]:
    B = matrix(R, [[_sage_const_1 , _sage_const_0 , _sage_const_0 ]]).right_kernel().basis()
    print(B[_sage_const_0 ].base_ring(), B[_sage_const_0 ].parent() == B.universe(), B[_sage_const_0 ].is_immutable())
    error(lambda: B[_sage_const_0 ].__setitem__(_sage_const_0 , _sage_const_1 ))
    w = copy(B[_sage_const_0 ])
    w[_sage_const_0 ] = R(_sage_const_1 )
    print(tuple(w), tuple(B[_sage_const_0 ]), w.parent() == B.universe(), w.is_immutable())
print((QQ**_sage_const_2 ).basis()[_sage_const_0 ].is_immutable(), (GF(_sage_const_5 )**_sage_const_2 ).basis()[_sage_const_0 ].is_immutable())

for a in [GF(_sage_const_4 )(_sage_const_1 ), RIF(_sage_const_2 )]:
    print(Integer(a), ZZ(a), QQ((a, _sage_const_3 )), QQ((_sage_const_1 , a)))
error(lambda: Integer(GF(_sage_const_4 ).gen()))
error(lambda: QQ((RIF(_sage_const_1 , _sage_const_2 ), _sage_const_3 )))
f = Fraction(int(_sage_const_2 ), int(_sage_const_1 ))
error(lambda: ZZ(_sage_const_12 ).prime_to_m_part(f))
error(lambda: Integer(f))
error(lambda: QQ((f, _sage_const_3 )))
print(ZZ(_sage_const_12 ).prime_to_m_part(QQ(_sage_const_2 )))
error(lambda: rational_reconstruction(RR['t'].gen(), _sage_const_11 ))
error(lambda: rational_reconstruction(GF(_sage_const_4 )['t'].gen(), _sage_const_11 ))
error(lambda: rational_reconstruction(GF(_sage_const_5 )['t'].gen(), _sage_const_11 ))
print(GF(_sage_const_4 ).gen(n=_sage_const_0 ), GF(_sage_const_9 ).gen(n=_sage_const_0 ))
error(lambda: GF(_sage_const_4 ).gen(n=_sage_const_1 ))
print(Integer(RR['t'](_sage_const_2 )), QQ((GF(_sage_const_4 )['t'](_sage_const_1 ), _sage_const_3 )))
error(lambda: Integer(GF(_sage_const_5 )['t'].gen()))
error(lambda: ZZ(_sage_const_12 ).prime_to_m_part(ZZ['t'].gen()))
error(lambda: Integer(ZZ['x', 'y'].gen()))
class Lift:
    def _integer_(self, ring):
        return ring(_sage_const_2 )
class InexactLift:
    def _integer_(self, ring):
        return float(_sage_const_1p5 )
print(Integer(Lift()), ZZ(Lift()), QQ((Lift(), _sage_const_3 )))
error(lambda: Integer(InexactLift()))
error(lambda: ZZ(InexactLift()))