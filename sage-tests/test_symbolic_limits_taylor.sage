# Symbolic calculus and special functions (audits B259, B69, B85): Taylor polynomials at order 0, at infinity and in
# several variables, derivatives of numbers and under assumptions, limits under assumed equalities and at essential
# singularities, solve's assumptions of rationality, held integrals, log_gamma next to its zeros, as Sage 10.10.
def show(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__, "|", str(e).strip())

var('x y a')
for label, f in [("x order 0", lambda: [taylor(f, x, 0, 0) for f in (x, 1/x, 1/x + x, a*x + a, x^3, exp(x))]),
                 ("x order 0 elsewhere", lambda: [taylor(x, x, 2, 0), taylor(x, x, a, 0), taylor(log(x), x, 1, 0)]),
                 ("order 1", lambda: [taylor(f, x, 0, 1) for f in (x^2, x, 1/x + x^2)]),
                 ("at oo", lambda: [taylor(f, x, oo, n) for f, n in ((1/x, 1), (1/x, 0), ((x + 1)/x, 1), (1/(x + 1), 3), (x^2/(x + 1), 2), (exp(1/x), 2), (x/(x + 1), 2))]),
                 ("at -oo", lambda: taylor(1/x, x, -oo, 1)),
                 ("two variables", lambda: [bool(p == q) for p, q in ((taylor(sin(x)*exp(y), (x, 0), (y, 0), 3), -1/6*x^3 + 1/2*x*y^2 + x*y + x), (taylor(cos(x + y), (x, 0), (y, 0), 2), 1 - (x + y)^2/2), (taylor(x^2*y, (x, 1), (y, 2), 2), 2*(x - 1)^2 + 2*(x - 1)*(y - 2) + 4*x + y - 4))]),
                 ("two variables, low order", lambda: (taylor(x*y, (x, 0), (y, 0), 1), taylor(x + y, (x, 0), (y, 0), 1))),
                 ("order 3/2", lambda: taylor(exp(x), x, 0, 3/2)), ("order 3.5", lambda: taylor(exp(x), x, 0, 3.5)),
                 ("order y", lambda: taylor(exp(x), x, 0, y)), ("order 2.0", lambda: taylor(exp(x), x, 0, 2.0)),
                 ("series", lambda: [x.series(x, 1).truncate(), (1/x^3 + x).series(x, 2), (1/(x^2*(1 - x))).series(x, 2)]),
                 ("diff of numbers", lambda: (diff(1, 0), diff(5, x), diff(5, x, 0), diff(5/2, 0), diff(0, 0), diff(1.5, 0), diff(5, x, 2)))]:
    show(label, f)

def assumed(label, facts, f):
    forget()
    for q in facts:
        assume(*q) if isinstance(q, tuple) else assume(q)
    show(label, f)
    forget()

assumed("abs, x real", [(x, 'real')], lambda: (diff(abs(x), x), diff(abs(x), x).subs(x=2), diff(abs(x), x, 2).subs(x=2), diff(x*abs(x), x, 2).subs(x=-3)))
assumed("a^x, a == 0", [a == 0], lambda: limit(a^x, x=0, dir='+'))
assumed("others, a == 0", [a == 0], lambda: (limit(x*a + x, x=2).subs(a=0), limit(sin(x)/x, x=0), limit(x^2 + y, x=2)))
assumed("a^x, a == 2", [a == 2], lambda: (limit(a^x, x=oo), limit((1/a)^x, x=oo), limit(x^a, x=oo)))
show("0^x", lambda: (limit(SR(0)^x, x=0, dir='+'), limit(SR(0)^(x^2), x=0), limit(SR(0)^x + 1/x, x=oo)))
for i, (f, d) in enumerate(((exp(-1/x^2)/x^4, None), (exp(-1/x)/x^2, '+'), (exp(-1/x)/x, '+'), (x*exp(1/x^2), '+'), (exp(1/x), '-'), (x*exp(1/x), '-'),
             ((exp(1/x) + 1)/(exp(1/x) - 1), '+'), ((exp(1/x) + 1)/(exp(1/x) - 1), '-'), (1/x - 1/(exp(x) - 1), None), (sin(x^256)/x^256, None),
             (sin(x^3)/x^6, '-'), (sin(x^2)/x^4, None), (1/x^3, None), (abs(x^2)/x^2, None), ((1 - cos(x^10))/x^20, '-'), (exp(1/x^3), '-'))):
    show("limit %d at 0, %s" % (i, d), lambda: limit(f, x=0, dir=d) if d else limit(f, x=0))
for i, f in enumerate((x^2/(x^4 + 1), x^3, x^4 - x^2, exp(x^3), sqrt(x^4 + x^2) - x^2)):
    show("limit %d at -oo" % i, lambda: limit(f, x=-oo))
for v in (1/2, sqrt(2), sqrt(4), 2^(1/3), sqrt(2) + sqrt(3), pi, pi + 1, 1/pi, pi/2/pi, (pi + 1)/(pi + 2), I):
    assumed("x rational, x == %s" % v, [(x, 'rational')], lambda: list(solve(x == v, x)))
for k in ('noninteger', 'irrational', 'imaginary'):
    assumed("x %s, x == 3" % k, [(x, k)], lambda: list(solve(x == 3, x)))
show("explicit_solutions", lambda: (solve(sin(x) == x, x, explicit_solutions=True), solve(x*(sin(x) - x), x, explicit_solutions=True), solve(x^2 - 1, x, explicit_solutions=True)))
show("hold", lambda: (integrate(x, x, hold=True), integrate(x, x, 0, 1, hold=True), integral(sin(x), x, hold=True), integrate(x, x, hold=False)))
show("log_gamma", lambda: [log_gamma(v) for v in (RR(1 - 2^-51), RR(1 + 2^-50), RR(2 - 2^-50), RR(2 + 2^-48), 1.0001, 1.9999, 2.5, 100.5, 1e10, 1e300, -1.5, 1.0, 2.0)])
show("RR log_gamma", lambda: (1.0001).log_gamma())
show("trivial zeros", lambda: (zeta(-2), zeta(-602), zeta(-4*10^6), zeta(-3), zeta(2)))
for f in (sin, gamma, zeta, erf):
    show("a string", lambda: f("1/2"))
# A limit that isn't found, or only formally, is about the expression given: never one that shows the limit in x^2 or 1/x used on the way.
f = function('f')
def about(g, a, other):
    try:
        r = str(limit(g, x=a))
    except ValueError as e:
        r = str(e)
    return other not in r.replace(' ', '')
show("not found", lambda: [about(atan2(x^2, x^4), oo, "arctan2(x,x^2)"), about(atan2(x^2, x^4), 0, "arctan2(x,x^2)"), about((x^2)^y, oo, "x^y"),
                           about(max_symbolic(x^2, y), -oo, "max(x,y)"), about(binomial(x^2, y), oo, "binomial(x,y)"),
                           about(integrate(exp(x^2)*f(x^2), x), oo, "f(x)"), about(f(x^2)/x^2, 0, "f(x)"), about(f(x^4), oo, "f(x)"),
                           about(atan2(x^2, 1/x^2)*exp(1/x^2), 0, "x^2,x^(-2)")])

# derivatives past zero, held integrals simplified, substitution at once in a series, points of taylor, trivial zeros
var('r'); assume(r, 'real')
show("diff(r^2, r, 100000)", lambda: (diff(r^2, r, 100000), diff(r^3, r, 2), diff(abs(r), r)))
forget()
f = integrate(x, x, 0, 1, hold=True); g = integral(sin(x), x, hold=True)
show("held", lambda: (f, g, f.expand()))
show("simplified", lambda: [h(t) for t in (f, g, f + 1) for h in (lambda t: t.simplify(), lambda t: t.simplify_full(), lambda t: t.simplify_rational(), lambda t: t.simplify_trig(), lambda t: t.canonicalize_radical())])
show("inside a function", lambda: (sin(f).simplify_full(), integrate(integrate(x*y, x, 0, 1, hold=True), y, 0, 1, hold=True).simplify()))
s = (x + y).series(x, 3)
show("a series, x and y at once", lambda: (s.subs({x: y, y: a}).truncate(), s.subs({x: y, y: x}).truncate(), s.subs(x=y, y=a).truncate()))
show("orders -1 and 1", lambda: (taylor(1/x, x, 0, -1), taylor(x*y, (x, a), (y, 0), 1)))
def kind(f):
    try:
        return f()
    except TypeError as e:
        return type(e)
show("points that depend on the variables", lambda: [kind(lambda: taylor(x*y, p, q, 1)) for p, q in (((x, y), (y, 0)), ((x, y), (y, x)), ((x, 0), (y, x)), ((x, x), (y, 0)))] + [kind(lambda: taylor(x^2, x, x + 1, 2))])
show("trivial zeros", lambda: (zeta(QQ(-2^63)), zeta(SR(-2^63)), zeta(x).subs(x=-2^63), zeta(-2*x).subs(x=10^20), zeta(SR(-602))))
def many_held():
    L = [integrate(x^k, x, 0, 1, hold=True) for k in range(50)]
    return L[2], all(bool(L[k] == 1/(k + 1)) for k in range(50)), bool(L[1] == 1), integrate(x^2, x, hold=True).simplify()
show("many held integrals", many_held)
