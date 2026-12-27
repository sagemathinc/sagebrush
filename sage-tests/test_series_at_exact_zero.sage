# A truncated series at an exact zero of any ring is its constant term; for a power series the term
# keeps its own ring, so a constant above the characteristic of the zero's ring is not reduced.
# Recorded from Sage 10.10.
def show(name, f):
    try:
        a = f()
        print(name, "|", a, "|", a.parent())
    except Exception as e:
        print(name, "|", type(e).__name__)

B = {'ZZ': ZZ, 'QQ': QQ, 'GF7': GF(7), 'GF5': GF(5), 'GF49': GF(49, 'a'), 'GF16': GF(16), 'Z6': Zmod(6)}
def zeros(K):
    return {'0': K(0), 'poly': K['t'](0), 'other poly': K['u'](0), 'series': K[['t']](0),
            'other series': K[['u']](0), 'Laurent': LaurentSeriesRing(K, 't')(0), 'x, y': K['x,y'](0)}

for n, K in B.items():
    r = K[['t']].gen()
    F = {'8 + t + O(t^3)': 8 + r + O(r^3), '300 + O(t)': 300 + O(r), '-20 + t^2 + O(t^3)': -20 + r^2 + O(r^3),
         't + O(t^3)': r + O(r^3), 'O(t^2)': O(r^2), 'O(t^0)': O(r^0)}
    for fn, f in F.items():
        for m, L in B.items():
            for zn, z in zeros(L).items():
                show("%s: %s at %s %s" % (n, fn, m, zn), lambda: f(z))

# over a Laurent ring the point's ring counts, and a pole at 0 stays a pole
for n, m in (('ZZ', 'GF7'), ('ZZ', 'Z6'), ('GF7', 'ZZ'), ('QQ', 'QQ'), ('GF5', 'GF5'), ('ZZ', 'GF16')):
    v = LaurentSeriesRing(B[n], 't').gen()
    for zn, z in (('0', B[m](0)), ):
        show("%s: Laurent 8 + t + O(t^3) at %s %s" % (n, m, zn), lambda: (8 + v + O(v^3))(z))
        show("%s: t^-1 + 8 + O(t^3) at %s %s" % (n, m, zn), lambda: (v^-1 + 8 + O(v^3))(z))

# an exact series at a fraction: the residues meet where the arithmetic does
for n, K in B.items():
    r = K[['t']].gen()
    for m in ('GF7', 'GF5', 'GF49', 'QQ'):
        z = B[m]['t'].gen()
        if (n, m) != ('QQ', 'GF49'):  # (Sage refuses 1/t there and takes t/(t + 1))
            show("%s: 1 + t at 1/t over %s" % (n, m), lambda: (1 + r)(1/z))
        show("%s: 1 + t at t/(t + 1) over %s" % (n, m), lambda: (1 + r)(z/(z + 1)))
        show("%s: 1 + t + O(t^3) at 1/t over %s" % (n, m), lambda: (1 + r + O(r^3))(1/z))
a = GF(49, 'a').gen()
r = GF(49, 'a')[['t']].gen()
z = GF(7)['t'].gen()
show("a + t at 1/t over GF7", lambda: (a + r)(1/z))
show("a + t at t/(t + 1) over ZZ", lambda: (a + r)(ZZ['t'].gen()/(ZZ['t'].gen() + 1)))
