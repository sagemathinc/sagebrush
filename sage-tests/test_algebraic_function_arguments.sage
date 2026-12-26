# A function of an element of QQbar or AA itself, not of SR(it), is symbolic: exp(QQbar(2).sqrt()) is e^1.414213562373095?.
# Rational and Gaussian ones give what they gave; sgn, heaviside and dirac_delta of a real one are integers.
x = SR.var('x'); t = polygen(QQ, 't'); Q = (t^5 - t - 1).roots(QQbar, multiplicities=False)
V = [QQbar(2).sqrt(), -AA(3).sqrt(), Q[0], Q[1], AA(Q[0]) - 2, QQbar(I)*QQbar(3).sqrt()]
one = [exp, sin, cos, tan, cot, sec, csc, log, arctan, arcsin, arccos, sinh, cosh, tanh, coth, arcsinh, arccosh, arctanh, arccot, gamma, log_gamma, psi, erf, zeta, dilog, lambert_w, Ei, elliptic_kc]
few = [exp, log, gamma, log_gamma, psi, erf, zeta, dilog, lambert_w, Ei, elliptic_kc]   # (Sage writes the odd and even ones of -v with v)
def show(k, f):
    try:
        v = f()
        print(k, v, parent(v))
    except Exception as error:
        print(k, type(error).__name__)
for i, v in enumerate(V):
    for j, f in enumerate(one if i in (0, 2, 3) else few):
        show((i, j), lambda: f(v))
    show((i, 'max'), lambda: max_symbolic(x, v))
    show((i, 'max of three'), lambda: max_symbolic(v, x, 7))
    show((i, 'log to base 2'), lambda: log(v, 2))
    show((i, 'log to the base'), lambda: log(x, v))
    show((i, 'psi'), lambda: psi(1, v))
    show((i, 'arctan2'), lambda: arctan2(x, v))
    show((i, 'polylog'), lambda: polylog(3, v))
    show((i, 'formal'), lambda: function('f')(v, x).diff(x))
    show((i, 'hold'), lambda: exp(v, hold=True))
    show((i, 'sum'), lambda: exp(v)*x - sin(v)^2)
    show((i, 'n'), lambda: exp(v).n(100))
    show((i, 'sgn'), lambda: Integer(sgn(v)) if v.imag() == 0 else sgn(v))
    show((i, 'heaviside'), lambda: heaviside(v))
    show((i, 'dirac_delta'), lambda: dirac_delta(v))
    show((i, 'own'), lambda: (abs(v), sqrt(v), conjugate(v), real_part(v)))
for v in (QQbar(1/2), AA(4), QQbar(-3), QQbar(0)):
    print([(f(v), parent(f(v))) for f in (sin, arctan)])
print(bool(exp(V[0])*exp(-V[0]) == 1), hash(exp(V[0])) == hash(exp(SR(V[0]))), floor(V[0]), ceil(V[1]))
# the sign of a negative number goes out of odd and even functions, also after a substitution
r = AA(3).sqrt(); h = (r/2)
for f in [cos, sec, cosh, sech, sin, tan, csc, arctan, arcsin, arccos, arccot, sinh, tanh, coth, csch, arcsinh, arctanh]:
    print(f(-h), f(SR(-h)), f(SR.var('x')).subs(x=-h))
print(all(bool(f(-v) == f(v)) for f in [cos, sec, cosh, sech] for v in (r, h)))
print(all(bool(f(-v) == -f(v)) for f in [sin, tan, cot, csc, arctan, arcsin, arccot, arccsc, sinh, tanh, coth, csch, arcsinh, arctanh] for v in (r, h)))
print(bool(arccos(-h) == pi - arccos(h)), (cos(-r) - cos(r)).n(), cos(r) - cos(AA(3).sqrt()), cos(-2*r*x))
print(sin(x).subs(x=-r), (x*cos(x) + arctan(x)^2).subs(x=-h), exp(-r), log(-r), cot(-r))
# an imaginary number turns a function into its hyperbolic one, and each parity holds at complex numbers
i = QQbar(-1).sqrt(); w = i*h; c = (QQbar(2).sqrt()/3 + w/2)
print([bool(f(w) == k*g(h)) for f, g, k in [(cos, cosh, 1), (sin, sinh, I), (tan, tanh, I), (sec, sech, 1), (csc, csch, -I), (sinh, sin, I), (cosh, cos, 1), (tanh, tan, I), (coth, cot, -I), (sech, sec, 1), (csch, csc, -I)]])
print([bool(f(-v) == f(v)) for f in [cos, sec, cosh, sech] for v in (w, c)])
print([bool(f(-v) == -f(v)) for f in [sin, tan, cot, csc, arctan, arcsin, arccot, arccsc, sinh, tanh, coth, csch, arcsinh] for v in (w, c)])
print(bool(tan(c) == tan(-c)), bool(arctan(c) == tan(c)), bool(cos(r) == cos(h)), tan(-c), arctanh(-c))
# the same with an assumption in force
y = SR.var('y'); assume(y > 0); assume(x, 'integer')
print([f(v) for f in [sin, cos, tan, exp, log, arctan, gamma] for v in (r, -r, QQbar(2).sqrt())], sin(pi*x), tan(pi*x))
forget()
