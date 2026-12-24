# p-adic comparison at the common absolute precision (no digit beyond it
# counts), and 2-adic square tests decided from the digits known, against
# Sage.

P = Qp(5, 4)
a = P(2, absprec=2)
b = P(26)
print(a < b, a > b, a == b, a <= b, a >= b)
print(a < b.add_bigoh(2), a > b.add_bigoh(2))
Z = Zp(5, 4)
print(Z(2, absprec=2) < Z(26), Z(2, absprec=2) > Z(26), Z(26) < Z(2, absprec=2), Z(26) > Z(2, absprec=2))
print(sorted([Z(26), Z(2, absprec=2), Z(7), Z(5), Z(0), Z(1, absprec=1)]))

# by valuation first, zero above every nonzero element
Q = Qp(3, 5)
xs = [Q(0), Q(0).add_bigoh(2), Q(1), Q(2), Q(3), Q(1/3), Q(10).add_bigoh(2), Q(19).add_bigoh(3), Q(9).add_bigoh(1)]
for x in xs:
    print([(x < y, x > y, x == y) for y in xs])

# the same valuation and different precisions
R = Qp(2, 6)
for (x, k), (y, l) in [((2, 3), (6, 4)), ((6, 4), (2, 3)), ((2, 3), (6, 3)), ((2, 3), (2, 5)), ((10, 4), (6, 4)), ((2, 2), (6, 4))]:
    u, w = R(x).add_bigoh(k), R(y).add_bigoh(l)
    print((x, k), (y, l), u < w, u <= w, u > w, u >= w, u == w)

# against integers and rationals
print(P(2, absprec=2) < 26, P(2, absprec=2) > 26, P(2, absprec=2) == 27, P(1/5) > 3, Q(1/3) < 1)

# a 2-adic unit = 3 mod 4 is no square from two digits on
def sq(x):
    try:
        return x.is_square()
    except Exception as e:
        return type(e).__name__
for prec in [1, 2, 3, 4]:
    S = Qp(2, prec)
    print(prec, [sq(S(u)) for u in [1, 3, 5, 7, -1, 12, 4, 6, 17, -9]])
T = Qp(2, 10)
print([sq(T(u).add_bigoh(k)) for u, k in [(3, 2), (7, 2), (1, 2), (5, 2), (12, 4), (12, 3), (3, 1), (-1, 2), (-5, 3)]])
print(sq(Zp(2, 2)(-1)), sq(Zp(2, 2)(3)), sq(Zp(2, 2)(1)), sq(Qp(3, 1)(2)), sq(Qp(3, 1)(1)))

# a ring element against a field element of a lower cap: both converted
# into the common parent first, which caps their precision
for (p, ca, cb, x, y) in [(5, 7, 2, 1, 6), (2, 6, 3, 3, 7), (3, 5, 2, 4, 13), (5, 2, 7, 6, 1)]:
    a = Zp(p, ca)(x)
    b = Qp(p, cb)(y)
    print(p, ca, cb, x, y, (a < b, a <= b, a > b, a >= b), (b < a, b > a))
    a = Qp(p, ca)(x)
    b = Zp(p, cb)(y)
    print(' field-ring', (a < b, a > b), (b < a, b > a))

# a rational on the left at unequal precisions: Sage's left operand is the
# greater (an Integer on the left is a known deviation until M1b, see
# test/padic-scalar-left-m1b.test.ts)
a = Zp(5, 6)(2, absprec=2)
for n in [QQ(7)/2, QQ(1)/3, QQ(-26)/7, QQ(2)/1]:
    print(n, (n < a, n <= a, n > a, n >= a), (a < n, a <= n, a > n, a >= n))
# a class named as the p-adics are is not one: its reflected order answers
C = type("pAdicCappedRelativeElement", (), {"__gt__": lambda self, other: True, "__lt__": lambda self, other: True})
print(QQ(1)/2 < C(), ZZ(1) < C(), QQ(1)/2 > C())
