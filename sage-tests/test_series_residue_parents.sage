# Power series over ZZ, QQ, Z/n and finite fields with numbers, polynomials and series over one another:
# equality across variables, embeddings of extension fields, the zero ring, substitution, division,
# sparse rings, resultants and inverse moduli. The output is Sage 10.10's.
r = ZZ[['t']].gen(); s = GF(7)[['t']].gen(); q = QQ[['t']].gen()
v = LaurentSeriesRing(QQ,'t').gen(); h = Zmod(6)[['t']].gen()
y = ZZ['t'].gen(); z = GF(7)['t'].gen(); x = GF(49,'a')['t'].gen()
import operator as op
def t(n, f):
    try:
        a = f()
        P = "bool" if isinstance(a, bool) else a.parent()
        print(n, "|", a, "|", P)
    except (TypeError, ValueError, ArithmeticError, IndexError) as e:
        print(n, "|", type(e).__name__)
OPS = (('==', op.eq), ('!=', op.ne), ('+', op.add), ('-', op.sub), ('*', op.mul), ('/', op.truediv))
# variables
xs = {'7x': GF(7)[['x']].gen(), 'Zx': ZZ[['x']].gen(), 'Qx': QQ[['x']].gen(), '7t': s, 'Zt': r, 'Qt': q, '6t': h, 'L7x': LaurentSeriesRing(GF(7),'x').gen(), 'Lt': v, 'p7t': z, 'pZt': y, 'Z0': r*0, '7x0': GF(7)[['x']](0), '7x1': GF(7)[['x']](1), '8t': 8*r}
for a in xs:
    for b in xs:
        for n, f in OPS[:3]: t("%s%s%s" % (a, n, b), lambda: f(xs[a], xs[b]))
# extension fields
F = {'16w': GF(16,prefix='w'), '4w': GF(4,prefix='w'), '16a': GF(16,'a'), '4a': GF(4,'a'), '2': GF(2), '64w': GF(64,prefix='w'), '49a': GF(49,'a')}
for a in F:
    for b in F:
        c, d, e = F[a][['t']].gen(), F[b][['t']].gen(), F[b].gen()
        t("fields %s==%s" % (a, b), lambda: c == d); t("fields %s+%s" % (a, b), lambda: c + d); t("fields %s*%s" % (a, b), lambda: c * e); t("fields %s(%s)" % (a, b), lambda: d(c))
# scalars, the zero ring, and things that are no numbers
SC = {'Z1': Zmod(1)(0), 'Z6': Zmod(6)(0), '7_0': GF(7)(0), '7_3': GF(7)(3), 'Z3_1': GF(3)(1), 'int0': 0, '1/2': 1/2, 'Z12': Zmod(12)(3), '49a': GF(49,'a').gen(), 'None': None, 'str': '0', 'list': [1, 2]}
SR_ = {'h': h, 'h0': h*0, 's': s, 's0': s*0, 'q': q, 'q0': q*0, 'r+3': r + 3, 's0+3': s*0 + 3}
for a in SR_:
    for b in SC:
        for n, f in OPS: t("%s%s%s" % (a, n, b), lambda: f(SR_[a], SC[b])); t("%s%s%s" % (b, n, a), lambda: f(SC[b], SR_[a]))
for b in (0.0, 1.5, RDF(2), SR.var('u')):
    for S in (s, h):
        for n, f in OPS: t("%s%s%s" % (S.base_ring().order(), n, b), lambda: f(S, b)); t("%s%s%s r" % (S.base_ring().order(), n, b), lambda: f(b, S))
# substitution
f = {'1+q': 1+q, '1+s': 1+s, '1+s+O(s^3)': 1+s+O(s^3), '1+r': 1+r, 'q/2': q/2, 'v^-1/2': v^-1/2, '1+1/v': 1+v^-1, '1+h': 1+h, '1/s': s^-1, '3': s.parent()(3), '0': s.parent()(0), 'v+v^2': v+v^2}
g = {'0s': 0*s, 'r': r, 's': s, 'q': q, '7_3': GF(7)(3), 'z': z, 'y': y, 'y+1': y+1, '1+r+O(r^3)': 1+r+O(r^3), '1+q+O(q^3)': 1+q+O(q^3), 'r+O(r^3)': r+O(r^3), '1/2': 1/2, 'v': v, 'h': h, '2h': 2*h, 'Z6_2': Zmod(6)(2), 'Qt': QQ['t'].gen(), '49a': GF(49,'a').gen(), '49t': x}
for a in f:
    for b in g: t("(%s)(%s)" % (a, b), lambda: f[a](g[b]))
# division by a polynomial
D = {'6t': Zmod(6)['t'].gen(), '6t+1': 1+Zmod(6)['t'].gen(), '8t': Zmod(8)['t'].gen(), '7t': z, '7t+1': z+1, 'Zt': y, 'Zt+1': y+1, 'Qt': QQ['t'].gen()}
for a in ('r', 's', 'q', 'h'):
    for b in D:
        S = globals()[a]; t("%s/%s" % (a, b), lambda: S/D[b]); t("(1+%s)/%s" % (a, b), lambda: (1+S)/D[b]); t("%s*%s" % (a, b), lambda: S*D[b])
# sparse rings
sp = {'Zs': PowerSeriesRing(ZZ,'t',sparse=True).gen(), 'Qs': PowerSeriesRing(QQ,'t',sparse=True).gen(), '7s': PowerSeriesRing(GF(7),'t',sparse=True).gen(), 'LQs': LaurentSeriesRing(QQ,'t',sparse=True).gen(), 'Z5s': PowerSeriesRing(ZZ,'t',default_prec=5,sparse=True).gen()}
ot = {'7_3': GF(7)(3), '1/2': 1/2, '3': 3, 'r': r, 's': s, 'q': q, 'v': v, 'z': z, 'y': y, 'Zs': sp['Zs'], '7s': sp['7s'], '49a': GF(49,'a').gen()}
for a in sp:
    for b in ot: t("sparse %s+%s" % (a, b), lambda: sp[a] + ot[b]); t("sparse %s*%s" % (b, a), lambda: ot[b] * sp[a])
# a series is no polynomial of a resultant; inverse moduli
for S in (h + O(h^3), h, r, s + O(s^2)):
    for P in (y + 1, y^2 + 3):
        try: P.resultant(S)
        except (TypeError, AttributeError): print("refused")
X = ZZ['x'].gen()
for m in (ZZ['x'](1), [1, 1], [1], (1, 1), [], None, [0, 1], [7], X, X + 1, 7*X, X^2, ZZ['x'](0), ZZ['x'](7), QQ['x'](1/3), QQ['x'].gen()/3, QQ['x'].gen()/7, GF(7)['x'].gen(), ZZ[['t']](1), 1 + s, y + 1, 1/3, x^2 + 1):
    t("t.inverse_mod(%s)" % (m,), lambda: x.inverse_mod(m)); t("(t^2+a).inverse_mod(%s)" % (m,), lambda: (x^2 + GF(49,'a').gen()).inverse_mod(m))
for m in ([1], [], None, ZZ['x'](1), ZZ['x'](7), X, QQ['x'](1/3), QQ['x'](1/7), ZZ[['t']](1), 1 + s): t("GF(7) t.inverse_mod(%s)" % (m,), lambda: z.inverse_mod(m))
