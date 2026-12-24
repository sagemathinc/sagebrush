# A symbolic expression in a ring in one variable: it converts when its
# variable is the ring's by name, and is refused otherwise.  Arithmetic
# with one is symbolic in characteristic 0 and refused in characteristic p.
w, a, t = SR.var('w'), SR.var('a'), SR.var('t')
K = QuadraticField(2, 'a')

def show(s, f):
    try:
        print(s, '->', f())
    except Exception:
        print(s, '-> refused')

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
