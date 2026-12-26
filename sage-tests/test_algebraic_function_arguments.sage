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
# the size of non-real numbers, the operator of a derivative, hold=True, and a proved zero as a condition
v = QQbar(-2).sqrt(); D = function('f')(x).diff(x).operator(); D2 = function('f')(x, y).diff(y).operator(); s = AA(3).sqrt()
print(max_symbolic(QQbar(I), 2*I), max_symbolic(2*I, QQbar(I)), max_symbolic(x, v, 2*I), max_symbolic(v, -v), max_symbolic(QQbar(1 + I), 2*I), max_symbolic(QQbar(2 + I), 2))
print(D(AA(2)), bool(D(AA(2)) == D(2)), D(s), D(s) - D(r), D(v), D2(s, x), D2(x, s).subs(x=1), D(s).operands())
print(cos(SR(-r), hold=True), cos(SR(-r), hold=True).operands(), sin(SR(-r), hold=True), tan(SR(v), hold=True).operator() == tan)
print(bool(arctan(-v) + arctan(v)), bool(cos(r) - cos(-r)), bool(arccos(-h) + arccos(h) - pi), bool(sin(r)), bool(sin(r) - sin(h)))
# two numbers with one text stay two, and equal ones are one, whatever was computed before
near = r + 1/10^20; first = cos(SR(near)); zero = cos(SR(r)) - cos(SR(s))
print(zero, zero.n(), bool(cos(SR(near)) == cos(SR(r))), (cos(SR(near)) - cos(SR(r))).is_zero(), cos(SR(near)) - cos(SR(r + 1/10^20)))
# equal numbers of one field are one wherever expressions are looked up: keys made before the sum, after it, apart from it, and otherwise (sqrt(8)/2)
def keys(k):
    return cos(SR(k)), sin(SR(k)), exp(SR(k)*x)
for make, other in [(lambda: AA(2).sqrt(), lambda: AA(2).sqrt()), (lambda: AA(2).sqrt(), lambda: AA(8).sqrt()/2), (lambda: QQbar(2).sqrt(), lambda: QQbar(8).sqrt()/2), (lambda: QQbar(-2).sqrt(), lambda: QQbar(I)*AA(2).sqrt()), (lambda: 1 + AA(3).sqrt(), lambda: (4 + 2*AA(3).sqrt()).sqrt())]:
    u0, v0, w0 = keys(other()); u, v, w = keys(make()); two = u + v; three = u + v + w; u1, v1, w1 = keys(other())
    for a, b, c in [(u, v, w), (u0, v0, w0), (u1, v1, w1), (u0, v1, w0)]:
        print(two.subs({a: 1, b: 2}), three.subs({a: 1, b: 2, c: 3}), three.subs({a: 1, c: x}) == 1 + v + x, two.subs(a == 5) - v, three.subs({b: x}) - u - w)
        print(bool(two == a + b), hash(two) == hash(b + a), len({u, a, u0, u1}), {two: 7}.get(a + b), a in [v, u], three - a - b - c, (u^2 + a + 1).subs(u1 == x), (x*u + y*a + x).coefficient(y) - u)
    print((cos(make()) + sin(make())).subs({cos(other()): 1, sin(other()): 2}), bool((cos(x) + x).subs(x=make()) - u == SR(other())))
# a number of degree 16 that isn't real: the sign of its real part is no exact computation (25 seconds)
import time
start = time.time(); h = AA(2).sqrt()/2; c = QQbar(1 + I).sqrt() + AA(3).sqrt()/2
print(((x - SR(c))*(x + SR(h))*y).subs(x=2), cos(SR(c)) - cos(SR(QQbar(1 + I).sqrt() + AA(3).sqrt()/2)), time.time() - start < 12)
