# where number field elements and polynomials beside RR[t], CC[t] and their numbers differ from Sage 10.10 on purpose
# (test_nf_inexact_dev.deviations.md; the .out file is sagebrush's)
def r(n, f):
    try:
        z = f(); print(n, "|", z, "|", [parent(c) for c in z] if isinstance(z, tuple) else type(z).__name__ if isinstance(parent(z), type) else parent(z))
    except Exception as e:
        print(n, "|", type(e).__name__, "|", e)
x = polygen(QQ, 'x'); K = QuadraticField(2, 'w'); w = K.gen(); u = K['t'].gen(); t = RR['t'].gen(); d = RDF['t'].gen(); c = CDF['t'].gen()
J = QuadraticField(-1, 'j'); v = J['t'].gen(); I4 = CyclotomicField(4)
for n, f in {'w*t': lambda: w*t, 'w*d': lambda: w*d, 'w*u + t': lambda: w*u + t, '(w*t)(1) == w*RR(1)': lambda: (w*t)(1) == w*RR(1), 'zeta4*t': lambda: I4.gen()*t}.items(): r(n, f)
for n, f in {'u // t': lambda: u // t, 'q // q': lambda: (w*u^2 + 1) // (2*t^2 + t + 1), 't // u': lambda: c // u, '0 // 0': lambda: (0*u) // RR(0)}.items(): r(n, f)
for n, f in {'d/K(0)': lambda: d/K(0), 'c/K(0)': lambda: c/K(0), 'c/J(10^-330)': lambda: c/J(10^-330), 'K(10^400)*d': lambda: K(10^400)*d}.items(): r(n, f)
for n, f in {'divmod(RR(2), u)': lambda: divmod(RR(2), u), 'divmod(CDF(2), u)': lambda: divmod(CDF(2), u), 'float % u': lambda: float(1.5) % u, 'float // u': lambda: float(1.5) // u, 'complex % u': lambda: complex(1, 2) % u}.items(): r(n, f)
A = NumberField(x^2 - 2, 'a', embedding=CC(1.41)); p = A.gen()*A['t'].gen()
for n, f in {'A p*RR(2)': lambda: p*RR(2), 'A p/RR(2)': lambda: p/RR(2), 'A p*CC(2)': lambda: p*CC(2), 'A a*t': lambda: A.gen()*t, 'C1 p*RR(2)': lambda: CyclotomicField(1)['t'].gen()*RR(2)}.items(): r(n, f)
# a value at a number is computed exactly and rounded once; a coefficient has one image, in arithmetic, evaluation and substitution
B = NumberField(x^3 - 2, 'b', embedding=1.26); b = B.gen(); y = B['t'].gen(); D = RealField(40, rnd='RNDD')['t'].gen(); a = (w - 1)^50; M = NumberField(x^2 - 3, 'w', embedding=-1.7)
Z = CyclotomicField(12); z = Z.gen(); C3 = NumberField(x^3 - 2, 'c', embedding=CC(-0.63, 1.09)); N = NumberField(x^2 - 7, 'n')
for n, f in {'a*D': lambda: a*D, '(a*u)(D)': lambda: (a*u)(D), 'D(a*u)': lambda: D(a*u), '(a*u)(t) + t': lambda: (a*u)(t) + t, '(a*u)(RR(1))': lambda: (a*u)(RR(1)), 't(a)': lambda: t(a), 't((w-1)^40)': lambda: t((w - 1)^40), 't(w)': lambda: t(w), 'c(w)': lambda: c(w),
             '(a*u)(1/t)': lambda: (a*u)(1/t), 't(a/u)': lambda: t(a/u), 't(matrix)': lambda: t(matrix(K, [[a]])), '(a*u)(matrix)': lambda: (a*u)(matrix(RR, [[1]])), 'two variables': lambda: (a*u)(RR['x,y'].gen()), 'matrix*vector': lambda: matrix(K, [[a]])*vector(RR, [1]), 'vector*matrix': lambda: vector(K, [a])*matrix(RR, [[1]]), 'B matrix*vector': lambda: matrix(B, [[(b - 1)^50]])*vector(CC, [1]),
             '(b-1)^50 at D': lambda: ((b - 1)^50*y)(D), 'at sqrt(2)': lambda: (u^2 - 2)(RR(2).sqrt()), 'at CC(0,1)': lambda: (Z['t'].gen() - z^3)(CC(0, 1)), 'f(1) up': lambda: (10^20*y^2 - 10^20*y + 1)(RealField(40, rnd='RNDU')(1)), 'at infinity': lambda: (y^3)(CDF(1e200, 1e200)),
             '-q3 RDF p(c)': lambda: (M.gen()*M['t'].gen() + 2)(RDF(3/2)), '-q3 CDF p(c)': lambda: (M.gen()*M['t'].gen() + 2)(CDF(3/2))}.items(): r(n, f)
import random; random.seed(int(5)); bad = 0
for k in (K, J, B, C3, Z, CyclotomicField(5)):
    g = k.gen(); s = k['t'].gen()
    for F in (RR, CC, RDF, CDF, RealField(30, rnd='RNDU'), ComplexField(80)):
        for i in range(8):
            f = sum(k([random.randint(-9, 9)/random.randint(1, 4) for e in range(k.degree())])*s^e for e in range(random.randint(1, 6)))
            v0 = random.choice((1, -1, random.randint(-99, 99)/32)); v1 = random.randint(-99, 99)/64 if F(1).parent() in (CC, CDF, ComplexField(80)) and random.random() < 0.7 else 0
            e = F(v0, v1) if v1 else F(v0); H = ComplexField(900); q = sum(H(k_)*H(v0, v1)^i_ for i_, k_ in enumerate(f.list())); P = parent(f(e))
            q = P(q) if str(P).startswith('Complex') else P(q.real())
            bad += f(e) != q
print("random values that are not the nearest number:", bad)
# (a rational number close to the imaginary part of the root: 100 bits cancel in the real part)
g = C3.gen(); s = C3['t'].gen(); q = (ComplexField(300)(g).imag()*2^100).floor()/2^100; e = (g*s + q)(CC(0, 1)); r("100 bits cancel", lambda: e); r("nearest", lambda: e.real() == RR(q - ComplexField(500)(g).imag()))
# divmod and quo_rem of an element of the field or a number by a polynomial: (x // p, x % p)
for n, f in {'divmod(w, t)': lambda: divmod(w, t), 'w.quo_rem(t)': lambda: w.quo_rem(t), 'divmod(w, t^2)': lambda: divmod(w, t^2), 'divmod(j, c)': lambda: divmod(J.gen(), c), 'divmod(w, s)': lambda: divmod(w, RR['s'].gen()), 'RR(2).quo_rem(u)': lambda: RR(2).quo_rem(u), 'RR(2).quo_rem(t)': lambda: RR(2).quo_rem(t),
             'RDF(2).quo_rem(u)': lambda: RDF(2).quo_rem(u), 'CC(2).quo_rem(u)': lambda: CC(2).quo_rem(u), 'CDF(2).quo_rem(u)': lambda: CDF(2).quo_rem(u), 'R30(2).quo_rem(u)': lambda: RealField(30)(2).quo_rem(u), 'divmod(RR(2), w)': lambda: divmod(RR(2), w), 'divmod(n, t)': lambda: divmod(N.gen(), t), 'A divmod(a, t)': lambda: divmod(A.gen(), t)}.items(): r(n, f)
# a field without a place beside a real field: refused in a fraction as in a polynomial; other variables; a float beside a field without an embedding
for n, f in {'A u(1/t)': lambda: A['t'].gen()(1/t), 'u // s': lambda: u // RR['s'].gen(), 'float % n[t]': lambda: float(1.5) % N['t'].gen(), 'float // n[t]': lambda: float(1.5) // N['t'].gen()}.items(): r(n, f)
# A real root specified exactly in QQbar. Scaling works even though there is no common polynomial ring for comparison.
E = NumberField(x^2 - 2, 'e', embedding=QQbar(2).sqrt())
s = E['t'].gen(); p = E.gen()*s + 1
r("p*RR(2)", lambda: p*RR(2))
r("RR(2)*p", lambda: RR(2)*p)
r("p/RR(2)", lambda: p/RR(2))
r("p*RDF(2)", lambda: p*RDF(2))
r("p == p*RR(1)", lambda: p == p*RR(1))
r("p*RR(1) == p", lambda: p*RR(1) == p)
r("s == s*RR(1)", lambda: s == s*RR(1))
r("s*RR(1) == s", lambda: s*RR(1) == s)
r("p == sqrt(2)*t + 1", lambda: p == RR(2).sqrt()*RR['t'].gen() + 1)
