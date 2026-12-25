# A symbolic expression in a ring in one variable: it converts when its
# variable is the ring's by name, and is refused otherwise.  Arithmetic
# with one is symbolic in characteristic 0 and refused in characteristic p,
# and in quotient and series rings, which take a symbol only when asked to.
w, a, t = SR.var('w'), SR.var('a'), SR.var('t')
K = QuadraticField(2, 'a')

def show(s, f):
    try:
        print(s, '->', f())
    except Exception as e:
        # (over a number field Sage raises NotImplementedError where Sagebrush's fraction fields and series rings
        # raise TypeError: a refusal either way)
        name = type(e).__name__
        print(s, '->', 'refused' if name in ('TypeError', 'NotImplementedError') else name)

rings = [('K', K), ('C3', CyclotomicField(3, 'z')), ('QQbar', QQbar), ('AA', AA), ('GF5', GF(5)), ('GF9', GF(9, 'b')), ('Z8', Zmod(8)), ('GF2', GF(2)),
         ('QQ', QQ), ('ZZ', ZZ), ('Zp', Zp(5, 3))]
for n, B in rings:
    P = B['t']
    for v in (w, a, w^2 + 1, a*t, t + w, t, t^2 + 1, (t + 1)^3, t/2, 1/t, t/w, sin(t), SR(3), w - w, sqrt(2)*t, pi):
        show(f'{n}[t]({v})', lambda: P(v))
    if n in ('Z8', 'Zp'):
        continue
    F = P.fraction_field()
    for v in (w, a*t, t, t/3, 1/t, t^-2 + t, 1/(1/t + 1), (t^2 - 1)/(t - 1), 1/w, sin(t)):
        show(f'Frac({n}[t])({v})', lambda: F(v))

for n, S in (('QQ[[t]]', QQ[['t']]), ('GF5[[t]]', GF(5)[['t']]), ('QQ((t))', LaurentSeriesRing(QQ, 't')), ('ZZ[[t]]', ZZ[['t']])):
    for v in (w, w^2 + 1, a*t, t, (t + 1)^3, SR(3), 1/t):
        show(f'{n}({v})', lambda: S(v))
    g = S.gen()
    show(f'{n} g + w', lambda: g + w)
    show(f'{n} g == w', lambda: g == w)
for n, B in (('QQ', QQ), ('GF5', GF(5))):
    P = B['t']; g = P.gen(); Q = P.quotient(g^2 + g + 1, 'u')
    for v in (w, t, t^2, w*t):
        show(f'{n}[t]/(t^2 + t + 1)({v})', lambda: Q(v))

# arithmetic and comparison
for n, B in (('K', K), ('QQ', QQ), ('ZZ', ZZ), ('GF5', GF(5)), ('GF9', GF(9, 'b'))):
    P = B['t']; F = P.fraction_field()
    for m, x in (('t', P.gen()), ('F(t)', F(P.gen())), ('F(1/t)', 1/F(P.gen()))):
        for s, f in (('x*w', lambda: x*w), ('w*x', lambda: w*x), ('x + w', lambda: x + w), ('w - x', lambda: w - x), ('x/w', lambda: x/w), ('w/x', lambda: w/x),
                     ('x == w', lambda: x == w), ('w == x', lambda: w == x), ('x != w', lambda: x != w), ('x < w', lambda: x < w), ('w >= x', lambda: w >= x),
                     ('bool(x == w)', lambda: bool(x == w)), ('SR(2)*x', lambda: SR(2)*x), ('sin(x)', lambda: sin(x)), ('SR(x)', lambda: SR(x)),
                     ('vector*w', lambda: vector([x, 1])*w), ('w*vector', lambda: w*vector([x, 1])), ('matrix*w', lambda: matrix([[x]])*w), ('matrix*vector', lambda: matrix([[x]])*vector([w]))):
            show(f'{n} x = {m}: {s}', f)
    show(f'{n} P(3)*w', lambda: P(3)*w)
    show(f'{n} t, 1/t, sin(t) in Frac', lambda: [e in F for e in (t, 1/t, sin(t))])
    show(f'{n} t, 1/t in P', lambda: [e in P for e in (t, 1/t)])
    show(f'{n} vector(P, [w])', lambda: vector(P, [w]))
    show(f'{n} vector(P, [t, 1])', lambda: vector(P, [t, 1]))
    show(f'{n} vector(F, [t, 1/t])', lambda: vector(F, [t, 1/t]))
show('vector(QQ, [w])', lambda: vector(QQ, [w]))
show('vector(ZZ, [SR(3), 2])', lambda: vector(ZZ, [SR(3), 2]))

# only an explicit conversion takes a symbol in a quotient or a series ring
e = (t^2 - 1)/(t - 1)
def quotient(B):
    P = B['t']
    return P.quotient(P.gen()^2 + P.gen() + 1, 'u')
for n, S in (('QQ[t]/f', quotient(QQ)), ('GF5[t]/f', quotient(GF(5))), ('GF9[t]/f', quotient(GF(9, 'b'))), ('AA[t]/f', quotient(AA)),
             ('QQ[[t]]', QQ[['t']]), ('GF5[[t]]', GF(5)[['t']]), ('QQ((t))', LaurentSeriesRing(QQ, 't')), ('GF5((t))', LaurentSeriesRing(GF(5), 't'))):
    g = S.gen()
    for v in (t, SR(3), e):
        show(f'{n}, {v}', lambda: S(v))
        for s, f in (('in', lambda: v in S), ('g + v', lambda: g + v), ('v - g', lambda: v - g), ('v*g', lambda: v*g), ('g/v', lambda: g/v),
                     ('g == v', lambda: g == v), ('v == g', lambda: v == g), ('g != v', lambda: g != v)):
            if v == 3 and n[-2:] in (']]', '))') and '=' not in s:
                continue  # (Sagebrush takes a symbolic constant into a series: SeriesRing_'s documentation)
            show(f'{n}, {v}: {s}', f)

# over SR the ring's variable is not the symbol of that name
F = SR['t'].fraction_field(); u = F.gen()
show('SR', lambda: (bool(t - u), bool(u - t), bool(t == u), bool(u == t), t*u, 1/(u - t), t in F, F(w)))

# two levels of variables, and denominators
s = SR.var('s')
for n, B in (('QQ[s]', QQ['s']), ('QQ(s)', QQ['s'].fraction_field()), ('GF5[s]', GF(5)['s']), ('ZZ[s]', ZZ['s'])):
    P = B['t']; F = P.fraction_field(); g = P.gen()
    for v in (s*t + 1, t/2 + 1, e, 1/t, 1/(s*t + 1), w, t + 1/5):
        show(f'{n}[t]({v})', lambda: P(v))
        show(f'Frac({n}[t])({v})', lambda: F(v))
    show(f'Frac({n}[t])(t/s)', lambda: F(t/s))
show('QQ(s)[t](t/s)', lambda: QQ['s'].fraction_field()['t'](t/s))
for v in (t, s*t + 1, w):
    show(f'GF5[s][t] g, {v}', lambda: (v in GF(5)['s']['t'], GF(5)['s']['t'].gen() == v, v == GF(5)['s']['t'].gen()))
    show(f'GF5[s][t] g + {v}', lambda: GF(5)['s']['t'].gen() + v)
    show(f'GF5[s][t] {v} - g', lambda: v - GF(5)['s']['t'].gen())
for v in (t/2 + 1, t/2 + 1/3, 1/t + 1/2, (3*t + 2)/(t - 14), (2*t + 2)/2, (t + 1)^2/(t + 1), t/2):
    show(f'ZZ[t]({v})', lambda: ZZ['t'](v))
    show(f'Frac(ZZ[t])({v})', lambda: ZZ['t'].fraction_field()(v))

# the errors of the base
for n, B in (('GF5', GF(5)), ('GF9', GF(9, 'b')), ('Z8', Zmod(8)), ('AA', AA), ('Zp', Zp(5, 3)), ('Qp', Qp(5, 3))):
    # (e reduces to t + 1: a polynomial over the p-adics and Z/8 here, a TypeError in Sage)
    for v in (t + 1/5, t/2, t/3, 1/t, sin(t)) + (() if n in ('Z8', 'Zp', 'Qp') else (e,)) + (1/t + t,):
        show(f'{n}[t]({v})', lambda: B['t'](v))

# a vector over the ring that was asked for
for n, R in (('GF5[t]', GF(5)['t']), ('QQ[t]', QQ['t']), ('Frac(QQ[t])', QQ['t'].fraction_field()), ('RR', RR), ('ZZ', ZZ)):
    for v in ([t, 1], [SR(3), 1], [pi, 1], [1/t, 1]):
        show(f'vector({n}, {v})', lambda: vector(R, v))
        show(f'vector({n}, {v}) ring', lambda: vector(R, v).base_ring() == R)
        show(f'5*vector({n}, {v})', lambda: 5*vector(R, v))

# a constant is the base ring's own at every precision, never a float's
consts = [('pi', pi), ('e', SR(1).exp()), ('sqrt(2)', sqrt(2)), ('pi*t', pi*t), ('sqrt(2)*t^2 + e*t + pi', sqrt(2)*t^2 + SR(1).exp()*t + pi),
          ('t/3 + 1/7', t/3 + 1/7), ('(10^30 + 1)*t + sin(1)', (10^30 + 1)*t + sin(SR(1)))]
for bits in (30, 53, 100, 200):
    for n, B in (('RealField', RealField(bits)), ('ComplexField', ComplexField(bits))):
        P, L, S = B['t'], LaurentSeriesRing(B, 't'), PowerSeriesRing(B, 't')
        for m, c in consts:
            if bits == 53 and n == 'ComplexField' and 'sqrt' in m:
                continue  # (Sage's CC(sqrt(2)) is off by one unit)
            show(f'{n}({bits}) {m}', lambda: (P(c), L(c) == L(P(c)), S(c) == S(P(c))))
            if not c.variables():
                show(f'{n}({bits}) {m} constant', lambda: (P(c)[0] == B(c), L(c)[0] == B(c), vector(P, [c, 1])[0] == B(c), vector(P, [c, 1])))
        for m in ('t + 1/3', '0.1*t^2 + 2/7', '1.5e30*t + 1e-3', '1/3'):
            show(f'{n}({bits}) {m!r}', lambda: P(m))
    F = RealField(bits)['t'].fraction_field()
    show(f'Frac(RealField({bits})[t])', lambda: (F(pi), F(pi*t), F(pi/t)))
    R = RealIntervalField(bits)
    for S in (PowerSeriesRing(R, 't'), LaurentSeriesRing(R, 't')):
        show(f'RIF({bits}) series', lambda: (S(pi), S(sqrt(2)*t^2 + pi), S(t/3)))
        show(f'RIF({bits}) series w', lambda: S(w))
z = ComplexField(100)
show('ComplexField(100) pi + I', lambda: (z['t'](pi + I), z['t'](I*t), LaurentSeriesRing(z, 't')(pi*I*t)))

# series over rings that have their own conversion only
for n, B in (('QQ[[x]]', QQ[['x']]), ('QQ((x))', LaurentSeriesRing(QQ, 'x')), ('ZZ[(1 + sqrt 5)/2]', QuadraticField(5, 'a').ring_of_integers()), ('QQ[i]', QQ['x'].quotient(QQ['x'].gen()^2 + 1, 'i')),
             ('RealField(100)[x]', RealField(100)['x']), ('QQ[x, y]', QQ['x, y']), ('GF9', GF(9, 'b')), ('QQ(s)', QQ['s'].fraction_field()), ('Zp', Zp(5, 3)), ('K', K), ('QQbar', QQbar)):
    for S in (PowerSeriesRing(B, 't'), LaurentSeriesRing(B, 't')):
        for v in (t, t^2/2 + 1, SR(3), w, w*t, pi, SR.var('x')*t, s*t):
            show(f'{n} {S}({v})', lambda: S(v))
        if n in ('GF9', 'QQ(s)', 'K'):
            show(f'{n} {S}({e})', lambda: S(e))

# such a vector beside others
for n, B in (('QQ', QQ), ('ZZ', ZZ), ('K', K), ('AA', AA), ('RR', RR), ('RealField(100)', RealField(100)), ('CDF', CDF), ('GF5', GF(5)), ('GF9', GF(9, 'b')), ('Zp', Zp(5, 3)), ('QQ[s]', QQ['s'])):
    P = B['t']; g = P.gen(); u, v = vector(P, [g, 1]), vector(P, [t, 1])
    for m, f in (('v == u', lambda: v == u), ('u == v', lambda: u == v), ('v != u', lambda: v != u), ('v == (1, 2)', lambda: v == vector([1, 2])), ('v == (g + 1, 1)', lambda: v == vector(P, [g + 1, 1])),
                 ('v + u', lambda: v + u), ('v - u', lambda: v - u), ('v*u', lambda: v*u), ('g*v', lambda: g*v), ('3*v', lambda: 3*v), ('-v', lambda: -v), ('v == 0', lambda: v == 0), ('v - v == 0', lambda: v - v == 0)):
        if (n, m) != ('QQ[s]', 'g*v'):
            show(f'vectors over {n}[t]: {m}', f)

# vectors over two rings: equality is decided by the rings, not by coercing one vector's entries into the other's
t = SR.var('t')
v = vector(RR['t'], [t, 1]); w = vector(QQ['t'].fraction_field(), [t, 1])
print(v == w, w == v, v != w)
for R in (GF(5)['t'], GF(5)['t'].fraction_field(), Zmod(6)['t']):
    v = vector(R, [1, 0])
    print(v == vector(QQ, [6, 0]), vector(QQ, [6, 0]) == v, v == vector(QQ, [1, 0]), v != vector(QQ, [6, 0]))
for R in (QQ['t'], QQ['t'].fraction_field(), ZZ['t']):
    v = vector(R, [t, 1]); w = vector(Zp(5, 4)['t'], [t, 1])
    print(v == w, w == v)

# a fraction field takes what its polynomial ring takes: decimals and x == 1
t = SR.var('t')
for n, B in (('QQ', QQ), ('ZZ', ZZ), ('K', QuadraticField(2, 'a'))):
    F = B['t'].fraction_field()
    for v in (0.5*t, 1.5*t + 0.25, 2.0*t, SR(0.1), t == 1):
        show(f'Frac({n}[t])({v})', lambda: F(v))
        show(f'{v} in Frac({n}[t])', lambda: v in F)

# a vector over Laurent series made from a symbol compares with others
for n, B in (('QQ', QQ), ('ZZ', ZZ)):
    L, F = LaurentSeriesRing(B, 't'), B['t'].fraction_field()
    for c in (t, SR(0), t + 1):
        u = vector(L, [c, 1])
        show(f'{n}: vector(L, [{c}, 1]) == over fractions', lambda: (u == vector(F, [c, 1]), vector(F, [c, 1]) == u))
    u = vector(L, [t, 1])
    show(f'{n}: == from the generator', lambda: (u == vector(L, [L.gen(), 1]), u != vector(L, [L.gen(), 1])))
    show(f'{n}: == over SR', lambda: (u == vector([t, 1]), vector([t, 1]) == u, u == vector([t, 2])))
    show(f'{n}: == unequal ones', lambda: (u == vector(F, [t, 2]), u == vector(F, [t + 1, 1]), u == vector(L, [L.gen(), 2])))
    show(f'{n}: its ring and sum', lambda: (u.base_ring(), u + u, 3*u, u*u, u[0].parent() == L))
# A polynomial or fraction over a number field without an embedding equals no expression and has no symbolic form.
v = polygen(QQ, 'v'); X = SR.var('X')
for K in NumberField(v^3 - 2, 'c'), NumberField(v^4 + v + 1, 'd'):
    T = polygen(K, 'T'); g = K.gen()
    for n, f in ('polynomial', T + g), ('fraction', g/T), ('one', T/T):
        for s in X, SR.var('T'), SR(1):
            show(f'{g} {n} and {s}', lambda: (f == s, f != s, s == f, s != f))
        show(f'{g} {n}: order', lambda: f < X)
        show(f'{g} {n}: SR', lambda: SR(f))
# p-adic polynomials and Laurent series beside other rings, as vectors.
S = {'Zp': Zp(5)['s'], 'Laurent QQ': LaurentSeriesRing(QQ, 's'), 'Laurent ZZ': LaurentSeriesRing(ZZ, 's'), 'Laurent GF': LaurentSeriesRing(GF(7), 's')}
for n, A in S.items():
    for B in [QQ['s'], Frac(QQ['s']), QQ] + ([Zp(5)['s'], SR, QQ['s,u'], QQ['v']['s']] if n in ('Laurent QQ', 'Laurent ZZ') else []):
        show(f'{n} and {B}', lambda: (vector(A, [1, 0]) == vector(B, [1, 0]), vector(B, [1, 0]) == vector(A, [1, 0]), vector(A, [1, 2]) == vector(B, [1, 3])))
# Laurent and power series beside real intervals; Laurent vectors beside intervals and algebraic numbers.
for B in ZZ, QQ, QuadraticField(2), NumberField(v^3 - 2, 'c'), AA, QQbar, QQ['s'], RR, GF(7):
    for C in LaurentSeriesRing, PowerSeriesRing:
        R = C(B, 't'); t = R.gen()
        for i in RIF(1), RIF(1, 2), RIF(2).sqrt(), RIF(0):
            show(f'{B} {C.__name__[:5]} {i}', lambda: [(f == i, i == f, f != i, i != f) for f in (R(1), R(0), 1 + t, 1 + O(t))])
for B in QQ, QuadraticField(2), AA, QQbar:
    L = LaurentSeriesRing(B, 't')
    for S in RIF, AA, QQbar, RR, QQ['t'], LaurentSeriesRing(QQ, 't'):
        show(f'vectors over {L} and {S}', lambda: (vector(L, [1, 2]) == vector(S, [1, 2]), vector(S, [1, 2]) == vector(L, [1, 2]), vector(L, [1, 2]) == vector(S, [1, 3])))
for C in LaurentSeriesRing, PowerSeriesRing:
    R = C(RIF, 't'); t = R.gen()
    for i in RIF(1), RIF(1, 2), RIF(3):
        show(f'intervals {C.__name__[:5]} {i}', lambda: [(f == i, i == f, f != i, i != f) for f in (R(1), R(RIF(1, 2)), 1 + t, 1 + R(RIF(-1, 1))*t)])
show('an interval into real series', lambda: vector(RR[['t']], [RIF(1, 2), 2]) == vector(RIF, [1, 2]))
