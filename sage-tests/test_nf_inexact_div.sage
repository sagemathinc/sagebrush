# number field elements and polynomials beside RR[t], CC[t] and their numbers: first use, //, %, ==, constants, zero divisors, rounding
import operator as o
x = polygen(QQ, 'x'); K = QuadraticField(2, 'w'); w = K.gen()
print(float(w) > 1.4)  # (first use of an element's embedding)
S = K['t']; u = S.gen(); J = QuadraticField(-1, 'j'); j = J.gen(); v = J['t'].gen(); N = NumberField(x^2 - 7, 'n')
R = RR['t']; t = R.gen(); D = RealField(40, rnd='RNDD'); p = D['t'].gen()

def r(n, f):
    try:
        z = f(); print(n, "|", z, "|", 'bool' if z in (True, False) and isinstance(z, bool) else z.parent() if hasattr(z, 'parent') else type(z).__name__)
    except Exception as e:
        print(n, "|", type(e).__name__)

F = {'RR': RR, 'RDF': RDF, 'CC': CC, 'CDF': CDF, 'D': D}
ops = {'+': o.add, '-': o.sub, '*': o.mul, '/': o.truediv, '//': o.floordiv, '%': o.mod, '==': o.eq, '!=': o.ne}
for kn, k in (('K', K), ('J', J), ('N', N)):
    s = k['t'].gen(); P = {'2': k(2), 's': s, 'S2': k['t'](2), 'q': 2*s^2 + 1}
    for fn, f in F.items():
        T = f['t'].gen()
        for pn, a in P.items():
            for bn, b in {'1.5': f(1.5), '2': f(2), '0': f(0), 'T': T, 'T2': f['t'](2), 'Tq': 2*T^2 + T + 1}.items():
                for on, op in ops.items():
                    if on in ('+', '-', '*') and bn not in ('2', 'Tq') or pn == '2' and (on == '//' or on == '%' and bn in ('1.5', '2', '0') or on == '/' and bn == '0'):
                        continue
                    if not (on == '//' and bn[0] == 'T' or on == '/' and bn[0] == 'T' and f in (RDF, CC, CDF) or on == '/' and kn == 'J' and bn[0] == 'T'):
                        r(' '.join([kn, pn, on, fn, bn]), lambda: op(a, b))
                    if not (on == '/' and (kn == 'J' or f in (RDF, CC, CDF)) or on == '//'):
                        r(' '.join([kn, fn, bn, on, pn]), lambda: op(b, a))
# the values of polynomials: parents of constants, Python numbers
for kn, k in (('K', K), ('J', J)):
    s = k['t'].gen()
    for pn, a in {'0': 0*s, '2': k['t'](2), 's+1': s + 1, 'q': 2*s^2 + 1}.items():
        for bn, b in {'float': float(1.5), 'complex': complex(1, 2), 'RR': RR(1.5), 't': t, 'R2': R(2), 'D': D(1/3), 'p': p}.items():
            r("%s %s(%s)" % (kn, pn, bn), lambda: a(b)); r("%s %s.subs(%s)" % (kn, pn, bn), lambda: a.subs(t=b))
            r("%s %s.subs({t:%s})" % (kn, pn, bn), lambda: a.subs({s: b}))
        for bn, b in {'t': t, 'R2': R(2), 'R0': R(0), 'q': 2*t^2 + 1, 'p': p}.items():
            r("%s %s(%s)" % (kn, bn, pn), lambda: b(a)); r("%s %s.substitute(%s)" % (kn, bn, pn), lambda: b.substitute(t=a))
            if pn != '0':
                r("%s quo_rem(%s, %s)" % (kn, bn, pn), lambda: b.quo_rem(a))
            r("%s quo_rem(%s, %s)" % (kn, pn, bn), lambda: a.quo_rem(b))
r("divmod(u, RR(2))", lambda: divmod(u, RR(2))); r("RR constant at QQ[t]", lambda: R(2)(polygen(QQ, 't'))); r("at QQ[x,y]", lambda: R(2)(QQ['x,y'].gen(0)))
# division by a small, a large and a zero element
d = RDF['t'].gen()
for n, e in {'J 10^-325': J(10^-325), 'J 10^309': J(10^309), 'J 0': J(0), 'K 10^-325': K(10^-325), 'j 10^309': j*10^309}.items():
    r("d/" + n, lambda: d/e); r("d*" + n, lambda: d*e)
r("t/J 0", lambda: t/J(0)); r("v/RDF 0", lambda: v/RDF(0)); r("u/RR 0", lambda: u/RR(0)); r("u//RR 0", lambda: u//RR(0)); r("u%RR 0", lambda: u%RR(0))
# a fraction over a real field and one that is not real: refused on both sides
for n, T in (('RR', t), ('RDF', d), ('D', p)):
    r("v/" + n, lambda: v/T); r(n + "/v", lambda: T/v); r("(j*v + 1)/" + n, lambda: (j*v + 1)/T); r(n + "/(j*v + 1)", lambda: T/(j*v + 1))
# a cyclotomic field without an embedding has no numbers beside RR, CC and RDF
for m in (5, 4):
    M = CyclotomicField(m, embedding=None); g = M.gen(); y = M['t'].gen()
    for n, T in (('RR', t), ('CC', CC['t'].gen()), ('RDF', d)):
        F = T.base_ring(); r("None %s" % m, lambda: y + T); r("g*" + n, lambda: g*T); r(n + "(g)", lambda: T(g)); r("(y + g)(%s)" % n, lambda: (y + g)(F(2))); r("%s %% g" % n, lambda: T % g); r("y/" + n, lambda: y/T)
# rounding down
r("w*p", lambda: w*p); r("p*w", lambda: p*w); r("j*p", lambda: j*p); r("p/w", lambda: p/w); r("p*RealField(40)(1/3)", lambda: p*RealField(40)(1/3)); r("w*u at D", lambda: (w*u)(D(1)))
# division with remainder over the inexact fields alone
c = CDF['t'].gen()
for n, f in {'1': lambda: (3*t^2 + 1).quo_rem(2*t + 1), '2': lambda: divmod(t, 2), '3': lambda: t//RR(1.5), '4': lambda: 2 % t, '5': lambda: float(2)//t, '6': lambda: t//0, '7': lambda: t % R(0),
             '8': lambda: c // c, '9': lambda: d % 2, '10': lambda: (p^2/3 + 1)//(p + 1/7), '11': lambda: (p^2/3 + 1) % (p + 1/7), '12': lambda: t//RealField(40)['t'].gen(), '13': lambda: t//RR['s'].gen(), '14': lambda: t//CC(2), '15': lambda: 0/t}.items():
    r("div " + n, f)
for n, f in {'1': lambda: t.subs({}), '2': lambda: t.subs({'t': 2}), '3': lambda: u.subs({'t': 2}), '4': lambda: u.subs({K['s'].gen(): 2}), '5': lambda: t.subs({RR['y'].gen(): 2}),
             '6': lambda: (t^3 + t).quo_rem(u^2 + 1), '8': lambda: t//"a", '10': lambda: t//GF(7)(3), '11': lambda: 7//w}.items():
    r("subs " + n, f)
