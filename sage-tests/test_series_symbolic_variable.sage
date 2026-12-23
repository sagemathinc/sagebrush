# A symbolic variable is not the variable of a power or Laurent series ring:
# arithmetic with one is refused, == is False, and only R(q) with the ring's
# own name converts. The results are Sage 10.10's.
def check(label, f):
    try:
        r = f()
        print(label, r)
    except (TypeError, ValueError) as e:
        print(label, "refused")

v = SR.var('v'); Q = SR.var('q'); T = SR.var('t')
rings = [("L", LaurentSeriesRing(QQ, 'q')), ("P", PowerSeriesRing(QQ, 'q')), ("Z", PowerSeriesRing(ZZ, 'q')),
         ("F", PowerSeriesRing(GF(5), 'q')), ("R", PowerSeriesRing(RR, 'q')), ("K", PowerSeriesRing(QQ['t'], 'q'))]
for name, R in rings:
    g = R.gen()
    for s in (v, Q, v + Q):
        check(name + " arithmetic", lambda: [g - s])
        check(name + " reflected", lambda: [s - g])
        check(name + " product", lambda: [g * s, s * g])
        check(name + " quotient", lambda: [g / s])
        check(name + " equal", lambda: [g == s, bool(s == g), g != s, g + 1 == s + 1, s in [g], s in R, [g, s].index(s)])
    check(name + " R(v)", lambda: R(v))
    check(name + " R(v + q)", lambda: R(v + Q))
    check(name + " R([1, v])", lambda: R([1, v]))

def add_in_place():
    h = PowerSeriesRing(QQ, 'q').gen(); h += v
    return h
check("in place", add_in_place)

# the ring's own variable converts, when asked
for name, R in rings[:4]:
    check(name + " R(q)", lambda: [R(Q), R(Q^2 + 1), R(Q) == R.gen(), R(Q).parent() is R])
P = PowerSeriesRing(QQ, 'q')
check("precision", lambda: [P(Q, 3), P(Q^4, 3)])
check("a coefficient's fraction", lambda: P(Q/2))
check("not a polynomial", lambda: P(sin(Q)))
check("not a polynomial", lambda: P(1/Q))
check("constants", lambda: [P(SR(3)), P(SR(1)/2), PowerSeriesRing(RR, 'q')(pi)])
check("a constant with no coefficient", lambda: P(pi))

# over the symbolic ring a variable is a coefficient, the series variable's
# name included
for R in (LaurentSeriesRing(SR, 'q'), PowerSeriesRing(SR, 'q'), PowerSeriesRing(SR['t'], 'q')):
    g = R.gen()
    check("symbolic", lambda: [g + v, g * v, g == v, v in R, R(v), R(Q) == g, g - Q == 0])

# substitution is not coercion
g = P.gen()
check("substituted", lambda: (1 + g + g^2)(v))
