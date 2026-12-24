# Expressions that hold an interval or a ball: the approximation is the value with every number of the kept expression
# at its middle, a power c^a of a constant stays an enclosure through products and powers, and every enclosure is valid.
import warnings; warnings.formatwarning = lambda m, c, *a, **k: f"{c.__name__}: {m}\n"
def of(f):
    try:
        return str(f())
    except Exception as e:
        return type(e).__name__
def show(t, v):
    ends = lambda: ' '.join(str(x.n(20)) for x in RIF(v()).endpoints())
    print(t, '=>', of(lambda: N(v(), digits=10)), '|', of(ends))
A, B, D, K, F, J = RIF(1, 2), RIF(0, 1), RIF(1/2, 1), RIF(-3, -2), RBF(2, 1/4), CIF(RIF(1, 2), RIF(0, 1))
q, l, S = sqrt(2), log(2), SR
print(N((pi^RIF(0, 1))/pi, digits=10), N(cos(pi/RIF(1/2, 1)), digits=10), N((pi*RIF(1, 2))^sqrt(2), digits=10))
print(float(A^q), float(S(A)^q), float(F^q), float(q/K), float(K^-1*pi), complex(exp(J*pi*q)))
atoms = {'A': A, 'B': B, 'D': D, 'K': K, 'F': F}
constants = {'pi': pi, 'q': q, 'e': e, 'l': l}
# one constant and one interval, then a function, a power or a second constant
inner = []
for a, x in atoms.items():
    for c, y in constants.items():
        inner += [('%s^%s' % (c, a), lambda x=x, y=y: y^x), ('%s*%s' % (a, c), lambda x=x, y=y: x*y), ('%s^%s' % (a, c), lambda x=x, y=y: x^y),
                  ('%s/%s' % (c, a), lambda x=x, y=y: y/x), ('(%s + %s)' % (a, c), lambda x=x, y=y: x + y)]
outer = [('%s', lambda v: v), ('cos(%s)', cos), ('exp(%s)', exp), ('(%s)^q', lambda v: v^q), ('(%s)^2', lambda v: v^2), ('(%s)^-1', lambda v: v^-1), ('(%s)/pi', lambda v: v/pi),
         ('pi*(%s)', lambda v: pi*v), ('(%s)*3/4', lambda v: v*3/4), ('(%s) - q', lambda v: v - q)]
for i, (t, f) in enumerate(inner):
    for j, (u, g) in enumerate(outer):
        if (i + j) % 2 == 0:
            show(u % t, lambda: g(f()))
# an interval that is an expression already, a power of a power, equal bases, a chain
more = {'S(A)^q': lambda: S(A)^q, 'A^q': lambda: A^q, '(S(A)^q)^2': lambda: (S(A)^q)^2, '(S(A)^q)^q': lambda: (S(A)^q)^q, '(A^q)^2': lambda: (A^q)^2,
        '(A^q)^q': lambda: (A^q)^q, '(e^A)^q': lambda: (e^A)^q, 'S(A)^q*S(A)': lambda: S(A)^q*S(A), 'A^q*q^A': lambda: A^q*q^A, 'S(K)^q': lambda: S(K)^q, 'S(K)^-1': lambda: S(K)^-1,
        'S(K)^3': lambda: S(K)^3, 'pi^A*pi^B': lambda: pi^A*pi^B, 'pi^A/pi^A': lambda: pi^A/pi^A, 'pi^A*q/pi': lambda: pi^A*q/pi, 'pi^(A*q)': lambda: pi^(A*q),
        'pi^(A + pi)': lambda: pi^(A + pi), '(A*pi + q)*(B*q)': lambda: (A*pi + q)*(B*q), 'exp(A*l)': lambda: exp(A*l), 'exp(A*l)*exp(-B*l)': lambda: exp(A*l)*exp(-B*l),
        'exp(A*q)*exp(-B*q)': lambda: exp(A*q)*exp(-B*q), 'B^(2*l)': lambda: B^(2*l), 'B^q': lambda: B^q, 'B^-l': lambda: B^-l, 'RIF(0, 3)^q': lambda: RIF(0, 3)^q,
        'S(B)^q': lambda: S(B)^q, 'sqrt(K*pi)': lambda: sqrt(K*pi), '(K*pi)^(1/3)': lambda: (K*pi)^(1/3), 'abs(pi*K)^q': lambda: abs(pi*K)^q, 'exp(J*pi)': lambda: exp(J*pi),
        'exp(J*q)': lambda: exp(J*q), 'cos(J*pi)': lambda: cos(J*pi), '(F^q)/(F^q)': lambda: F^q/F^q, '2/F^q': lambda: 2/F^q, 'log(A*pi)^q': lambda: log(A*pi)^q,
        'sqrt(A*pi)^q': lambda: sqrt(A*pi)^q, '((A*pi)^q + 1)^q': lambda: ((A*pi)^q + 1)^q, 'pi^cos(A*pi)': lambda: pi^cos(A*pi), 'cos(pi^A)/pi': lambda: cos(pi^A)/pi,
        '(A - 1)*pi*q': lambda: (A - 1)*pi*q, 'A*pi - A*pi': lambda: A*pi - A*pi, '(A*pi + A)/A': lambda: (A*pi + A)/A}
for t, v in more.items():
    show(t, v)
# the exact value at points of the intervals lies in the enclosure
ok = 0
for t, g in outer[:8]:
    for u in (1/4, 1/3, 1/2, 1):
        for f in (lambda a, b: pi^a*b, lambda a, b: (a*pi)^q + b, lambda a, b: q^a/pi^b, lambda a, b: (a + pi)*(b + q), lambda a, b: a^q*pi^b):
            w, x = RIF(g(f(A, B))), RIF(g(f(SR(1 + u), SR(u))))
            ok += w.lower() <= x.upper() and x.lower() <= w.upper()
print(ok, 'of 160')
import pickle
for v in (pi^A/pi, (A*pi)^q, cos(pi/D), S(A)^q, A^q):
    w = pickle.loads(pickle.dumps(v)); print(N(w, digits=10), str(N(w, digits=10)) == str(N(v, digits=10)))
