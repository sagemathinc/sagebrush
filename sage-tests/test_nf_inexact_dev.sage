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
r('v/t', lambda: v/t); r('t/v', lambda: t/v)
A = NumberField(x^2 - 2, 'a', embedding=CC(1.41)); p = A.gen()*A['t'].gen()
for n, f in {'A p*RR(2)': lambda: p*RR(2), 'A p/RR(2)': lambda: p/RR(2), 'A p*CC(2)': lambda: p*CC(2), 'A a*t': lambda: A.gen()*t, 'C1 p*RR(2)': lambda: CyclotomicField(1)['t'].gen()*RR(2)}.items(): r(n, f)
