# A symbolic variable is not the variable of a power or Laurent series ring:
# arithmetic with one is refused, == is False, and only R(q) with the ring's
# own name converts. The results are Sage 10.10's.
def check(label, f):
    try:
        r = f()
        print(label, r)
    except (TypeError, ValueError) as e:
        print(label, type(e).__name__)

v = SR.var('v'); Q = SR.var('q'); T = SR.var('t')
rings = [("L", LaurentSeriesRing(QQ, 'q')), ("P", PowerSeriesRing(QQ, 'q')), ("Z", PowerSeriesRing(ZZ, 'q')),
         ("F", PowerSeriesRing(GF(5), 'q')), ("R", PowerSeriesRing(RR, 'q')), ("K", PowerSeriesRing(QQ['t'], 'q'))]
for name, R in rings:
    g = R.gen()
    for s in (v, Q, v + Q):
        check(name + " arithmetic", lambda: [g - s])
        check(name + " reflected", lambda: [s - g])
        check(name + " product", lambda: [g * s])
        check(name + " reflected product", lambda: [s * g])
        check(name + " quotient", lambda: [g / s])
        check(name + " reflected quotient", lambda: [s / g])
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

# nested rings: the series variable first, then the coefficient ring's own
for ring in (PowerSeriesRing, LaurentSeriesRing):
    for name, B in (("QQ[t]", QQ['t']), ("ZZ[t]", ZZ['t']), ("GF(5)[t]", GF(5)['t']), ("QQ[[t]]", PowerSeriesRing(QQ, 't')),
                    ("QQ[t,u]", QQ['t,u']), ("QQ[t][u]", QQ['t']['u']), ("QQ(t)", Frac(QQ['t'])), ("QQ[q]", QQ['q'])):
        R = ring(B, 'q'); g = R.gen()
        for l, e in (("q", Q), ("q^2 + 1", Q^2 + 1), ("t", T), ("t*q", T*Q), ("(t + 1)*q", (T + 1)*Q), ("v", v), ("v*q", v*Q), ("3", SR(3)), ("sin(t)", sin(T))):
            check("%s %s" % (name, l), lambda: [R(e)])
        check(name + " [1, v]", lambda: R([1, v]))
        check(name + " [1, t]", lambda: R([1, T]))
        check(name + " mixed", lambda: [g == T, g == Q, T in R, v in R, R(Q) == g])
        check(name + " g - t", lambda: g - T)
    R = ring(RR['t'], 'q')
    check("RR[t]", lambda: [R(Q*T) == R.gen()*R(RR['t'].gen()), R(T) == R(RR['t'].gen())])
    check("RR[t] v", lambda: R(v))
    check("RR[t] v*q", lambda: R(v*Q))
    R = ring(GF(9, 'a'), 'q')
    check("GF(9)", lambda: [R(Q^2 + 1), R(SR(1)/2)])
    check("GF(9) a", lambda: R(SR.var('a')))

    # over the symbolic ring, the generators are not the symbolic variables
    B = SR['t,u']; R = ring(B, 'q'); g = R.gen()
    check("SR[t,u]", lambda: [R(T) == R(B.gen()), R(T)[0].degree(), v in R, R(v), g - v, v - g, g*v, g == Q, R(Q) == g])
    B = PowerSeriesRing(SR, 't'); R = ring(B, 'q'); g = R.gen()
    check("SR[[t]]", lambda: [R(T) == R(B.gen()), v in R, R(v), g - v, g == Q])

    # a truncated symbolic series
    R = ring(QQ, 'q'); g = R.gen(); s = v.series(v, 4); w = Q.series(Q, 4)
    for l, f in (("q - s", lambda: g - s), ("s - q", lambda: s - g), ("q*s", lambda: g*s), ("R(s)", lambda: R(s)), ("q - w", lambda: g - w)):
        check(l, f)
    check("q == s", lambda: [g == s, g == w, s in R])
    check("R(w)", lambda: R(w))

# the names of the coefficient ring's variables are its own
a = SR.var('a')
for B in (QQ['a,t'], QQ['a']['t'], PowerSeriesRing(QQ, 'a')):
    R = PowerSeriesRing(B, 'q')
    check("R(a)", lambda: [R(a), R(a*Q + 1), R(a) == R.gen(), a in R])

# a vector over the ring converts its entries, and doesn't mix with symbolic ones
P = PowerSeriesRing(QQ, 'q')
check("vector", lambda: [vector(P, [Q, 1]), vector(P, [Q^2 + 1, SR(2)]), vector(P, [Q, 1])[0] == P.gen()])
check("vector with v", lambda: vector(P, [v, 1]))
check("vector times q", lambda: vector(P, [1, 2])*Q)
check("q times vector", lambda: Q*vector(P, [1, 2]))
check("vector plus symbolic", lambda: vector(P, [1, 2]) + vector([Q, 1]))
def entry():
    w = vector(P, [1, 2]); w[0] = Q
    return w
check("entry", entry)

# a truncated symbolic series in the ring's variable, over symbolic coefficients:
# a power series ring takes its coefficients, and its precision
s = exp(T*Q).series(Q, 4)
for name, B in (("SR", SR), ("SR[t]", SR['t']), ("SR[t,u]", SR['t,u']), ("SR[[t]]", PowerSeriesRing(SR, 't')), ("SR(t)", Frac(SR['t']))):
    R = PowerSeriesRing(B, 'q'); g = R.gen()
    check(name + " truncated", lambda: [[R(s)[i] for i in range(4)], R(s).prec()])
    check(name + " plus truncated", lambda: [(g + s)[2], (g + s)[3], (g + s).prec(), (g - s)[2]])
# (as a factor, and in a Laurent series ring, it is one coefficient)
for name, B in (("SR", SR), ("SR[t]", SR['t'])):
    for ring in (PowerSeriesRing, LaurentSeriesRing):
        g = ring(B, 'q').gen()
        check(name + " times truncated", lambda: [(g*s)[i] for i in range(3)])
    check(name + " Laurent truncated", lambda: [LaurentSeriesRing(B, 'q')(s)[i] for i in range(3)])

# with negative powers it is no power series
s = (1/Q + Q).series(Q, 3)
for name, B in (("QQ", QQ), ("QQ[t]", QQ['t']), ("SR", SR), ("SR[t]", SR['t']), ("SR[t,u]", SR['t,u']), ("SR[[t]]", PowerSeriesRing(SR, 't')), ("SR(t)", Frac(SR['t']))):
    check(name + " negative powers", lambda: PowerSeriesRing(B, 'q')(s).list())
check("QQ Laurent negative powers", lambda: LaurentSeriesRing(QQ, 'q')(s))
