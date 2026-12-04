# Generated from ../test_padic_compare.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_5 = Integer(5); _sage_const_4 = Integer(4); _sage_const_2 = Integer(2); _sage_const_26 = Integer(26); _sage_const_7 = Integer(7); _sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_10 = Integer(10); _sage_const_19 = Integer(19); _sage_const_9 = Integer(9); _sage_const_6 = Integer(6); _sage_const_27 = Integer(27); _sage_const_12 = Integer(12); _sage_const_17 = Integer(17); _sage_const_13 = Integer(13)# p-adic comparison at the common absolute precision (no digit beyond it
# counts), and 2-adic square tests decided from the digits known, against
# Sage.

P = Qp(_sage_const_5 , _sage_const_4 )
a = P(_sage_const_2 , absprec=_sage_const_2 )
b = P(_sage_const_26 )
print(a < b, a > b, a == b, a <= b, a >= b)
print(a < b.add_bigoh(_sage_const_2 ), a > b.add_bigoh(_sage_const_2 ))
Z = Zp(_sage_const_5 , _sage_const_4 )
print(Z(_sage_const_2 , absprec=_sage_const_2 ) < Z(_sage_const_26 ), Z(_sage_const_2 , absprec=_sage_const_2 ) > Z(_sage_const_26 ), Z(_sage_const_26 ) < Z(_sage_const_2 , absprec=_sage_const_2 ), Z(_sage_const_26 ) > Z(_sage_const_2 , absprec=_sage_const_2 ))
print(sorted([Z(_sage_const_26 ), Z(_sage_const_2 , absprec=_sage_const_2 ), Z(_sage_const_7 ), Z(_sage_const_5 ), Z(_sage_const_0 ), Z(_sage_const_1 , absprec=_sage_const_1 )]))

# by valuation first, zero above every nonzero element
Q = Qp(_sage_const_3 , _sage_const_5 )
xs = [Q(_sage_const_0 ), Q(_sage_const_0 ).add_bigoh(_sage_const_2 ), Q(_sage_const_1 ), Q(_sage_const_2 ), Q(_sage_const_3 ), Q(_sage_const_1 /_sage_const_3 ), Q(_sage_const_10 ).add_bigoh(_sage_const_2 ), Q(_sage_const_19 ).add_bigoh(_sage_const_3 ), Q(_sage_const_9 ).add_bigoh(_sage_const_1 )]
for x in xs:
    print([(x < y, x > y, x == y) for y in xs])

# the same valuation and different precisions
R = Qp(_sage_const_2 , _sage_const_6 )
for (x, k), (y, l) in [((_sage_const_2 , _sage_const_3 ), (_sage_const_6 , _sage_const_4 )), ((_sage_const_6 , _sage_const_4 ), (_sage_const_2 , _sage_const_3 )), ((_sage_const_2 , _sage_const_3 ), (_sage_const_6 , _sage_const_3 )), ((_sage_const_2 , _sage_const_3 ), (_sage_const_2 , _sage_const_5 )), ((_sage_const_10 , _sage_const_4 ), (_sage_const_6 , _sage_const_4 )), ((_sage_const_2 , _sage_const_2 ), (_sage_const_6 , _sage_const_4 ))]:
    u, w = R(x).add_bigoh(k), R(y).add_bigoh(l)
    print((x, k), (y, l), u < w, u <= w, u > w, u >= w, u == w)

# against integers and rationals
print(P(_sage_const_2 , absprec=_sage_const_2 ) < _sage_const_26 , P(_sage_const_2 , absprec=_sage_const_2 ) > _sage_const_26 , P(_sage_const_2 , absprec=_sage_const_2 ) == _sage_const_27 , P(_sage_const_1 /_sage_const_5 ) > _sage_const_3 , Q(_sage_const_1 /_sage_const_3 ) < _sage_const_1 )

# a 2-adic unit = 3 mod 4 is no square from two digits on
def sq(x):
    try:
        return x.is_square()
    except Exception as e:
        return type(e).__name__
for prec in [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 ]:
    S = Qp(_sage_const_2 , prec)
    print(prec, [sq(S(u)) for u in [_sage_const_1 , _sage_const_3 , _sage_const_5 , _sage_const_7 , -_sage_const_1 , _sage_const_12 , _sage_const_4 , _sage_const_6 , _sage_const_17 , -_sage_const_9 ]])
T = Qp(_sage_const_2 , _sage_const_10 )
print([sq(T(u).add_bigoh(k)) for u, k in [(_sage_const_3 , _sage_const_2 ), (_sage_const_7 , _sage_const_2 ), (_sage_const_1 , _sage_const_2 ), (_sage_const_5 , _sage_const_2 ), (_sage_const_12 , _sage_const_4 ), (_sage_const_12 , _sage_const_3 ), (_sage_const_3 , _sage_const_1 ), (-_sage_const_1 , _sage_const_2 ), (-_sage_const_5 , _sage_const_3 )]])
print(sq(Zp(_sage_const_2 , _sage_const_2 )(-_sage_const_1 )), sq(Zp(_sage_const_2 , _sage_const_2 )(_sage_const_3 )), sq(Zp(_sage_const_2 , _sage_const_2 )(_sage_const_1 )), sq(Qp(_sage_const_3 , _sage_const_1 )(_sage_const_2 )), sq(Qp(_sage_const_3 , _sage_const_1 )(_sage_const_1 )))

# a ring element against a field element of a lower cap: both converted
# into the common parent first, which caps their precision
for (p, ca, cb, x, y) in [(_sage_const_5 , _sage_const_7 , _sage_const_2 , _sage_const_1 , _sage_const_6 ), (_sage_const_2 , _sage_const_6 , _sage_const_3 , _sage_const_3 , _sage_const_7 ), (_sage_const_3 , _sage_const_5 , _sage_const_2 , _sage_const_4 , _sage_const_13 ), (_sage_const_5 , _sage_const_2 , _sage_const_7 , _sage_const_6 , _sage_const_1 )]:
    a = Zp(p, ca)(x)
    b = Qp(p, cb)(y)
    print(p, ca, cb, x, y, (a < b, a <= b, a > b, a >= b), (b < a, b > a))
    a = Qp(p, ca)(x)
    b = Zp(p, cb)(y)
    print(' field-ring', (a < b, a > b), (b < a, b > a))

# a rational on the left at unequal precisions: Sage's left operand is the
# greater (an Integer on the left is a known deviation until M1b, see
# test/padic-scalar-left-m1b.test.ts)
a = Zp(_sage_const_5 , _sage_const_6 )(_sage_const_2 , absprec=_sage_const_2 )
for n in [QQ(_sage_const_7 )/_sage_const_2 , QQ(_sage_const_1 )/_sage_const_3 , QQ(-_sage_const_26 )/_sage_const_7 , QQ(_sage_const_2 )/_sage_const_1 ]:
    print(n, (n < a, n <= a, n > a, n >= a), (a < n, a <= n, a > n, a >= n))
# a class named as the p-adics are is not one: its reflected order answers
C = type("pAdicCappedRelativeElement", (), {"__gt__": lambda self, other: True, "__lt__": lambda self, other: True})
print(QQ(_sage_const_1 )/_sage_const_2  < C(), ZZ(_sage_const_1 ) < C(), QQ(_sage_const_1 )/_sage_const_2  > C())