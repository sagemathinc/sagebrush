# Kinds and bounds of the variables of linear programs; the names below sage.sat; quotient rings beside other rings.
def t(name, f):
    try: r = f()
    except Exception as e: r = type(e).__name__
    print(name, '->', r)
def kinds(p, v): return (p.is_real(v), p.is_integer(v), p.is_binary(v), p.get_min(v), p.get_max(v))
print('--- every change of kind')
for solver in (None, 'PPL'):
    for first in ({}, {'integer': True}, {'binary': True}, {'nonnegative': True}):
        for change in ('set_real', 'set_integer', 'set_binary'):
            for lo, hi in ((None, None), (-3, 5), (0, 1), (2, None)):
                p = MixedIntegerLinearProgram(solver=solver); x = p.new_variable(**first); v = x[0]
                p.set_min(v, lo); p.set_max(v, hi); a = kinds(p, v)
                getattr(p, change)(v); b = kinds(p, v)
                print(solver, sorted(first), change, lo, hi, ':', a, '=>', b)
print('--- a family, and its later variables')
for change in ('set_real', 'set_integer', 'set_binary'):
    p = MixedIntegerLinearProgram(); x = p.new_variable(nonnegative=True); x[0]; x[1]
    getattr(p, change)(x); print(change, [kinds(p, x[i])[:3] for i in (0, 1, 2)])
print('--- bounds')
p = MixedIntegerLinearProgram(); x = p.new_variable(); v = x[0]
for b in (2, 5/2, 2.5, None, -oo, oo, 1e20, -1e20, 10^19, 10^21, True, AA(2), RR(1/4)):
    def low(b=b): p.set_min(v, b); return p.get_min(v)
    def high(b=b): p.set_max(v, b); return p.get_max(v)
    t('min %s' % b, low); t('max %s' % b, high)
print('--- the solution after a change')
p = MixedIntegerLinearProgram(maximization=True); x = p.new_variable(nonnegative=True); p.add_constraint(2*x[0] + 3*x[1] <= 7); p.set_max(x[0], 5/2); p.set_objective(x[0] + x[1])
print(p.solve()); p.set_integer(x[0]); print(p.solve()); p.set_integer(x); print(p.solve()); p.set_real(x); print(p.solve()); p.set_binary(x[0]); print(round(p.solve(), 6), p.get_values(x[0]))
t('no variable', lambda: p.set_binary(3)); t('is_binary of a family', lambda: p.is_binary(x))
print('--- names')
def names(s):
    d = {}
    try: exec(s, d)
    except Exception as e: return type(e).__name__
    return 'ok'
for s in ("import sage.logic.propcalc as propcalc", "from sage.logic.propcalc import QQ", "from sage.logic.propcalc import solve", "from sage.sat.boolean_polynomials import solve", "from sage.sat.boolean_polynomials import learn",
          "from sage.sat.boolean_polynomials import QQ", "from sage.sat.boolean_polynomials import var", "from sage.sat import solve", "import sage.sat.boolean_polynomials", "from sage.sat.solvers import solve"):
    print(s, '->', names(s))
from sage.sat.boolean_polynomials import solve as sat_solve
print(sat_solve is solve)
y = var('y'); print(len(solve(y^2 == 4, y)))
print('--- quotients')
R.<a,b> = QQ[]; Q = R.quotient(a^2 + b^2); q = Q(a); Z.<s,u> = ZZ[]; ZQ = Z.quotient(s^2 - 2); z = ZQ(s); G.<c,d> = GF(5)[]; GQ = G.quotient([c^2, c*d]); g = GQ(c)
K.<i> = QuadraticField(-1); J = R.quotient([a^2 + b^2, a*b]); I2 = R.quotient(a - 1)
for n, e in (('q', q), ('z', z), ('g', g)):
    for m, o in (('2', 2), ('int', int(3)), ('1/2', 1/2), ('GF(5)(3)', GF(5)(3)), ('GF(7)(3)', GF(7)(3)), ('GF(25)', GF(25).gen()), ('i', i), ('RR', RR(1/2)), ('AA', AA(2)), ('float', float(2)), ('a', a), ('a^2', a^2), ('s', s), ('c', c), ('J(b)', J(b)), ('I2(a)', I2(a)), ('q', q), ('str', 'x'), ('None', None)):
        for w, f in (('o+e', lambda: o + e), ('e+o', lambda: e + o), ('o*e', lambda: o*e), ('e*o', lambda: e*o), ('o-e', lambda: o - e)):
            try: r = f(); r = (r, parent(r))
            except Exception as x_: r = type(x_).__name__
            print(n, m, w, '->', r)
print('--- fractions')
f = a/b
for m, o in (('2', 2), ('1/2', 1/2), ('int', int(3)), ('a', a), ('GF(5)(3)', GF(5)(3)), ('str', 'x')):
    for w, h in (('o+f', lambda: o + f), ('f+o', lambda: f + o), ('o*f', lambda: o*f), ('o+a', lambda: o + a), ('o*b', lambda: o*b)):
        try: r = h(); r = (r, parent(r))
        except Exception as x_: r = type(x_).__name__
        print(m, w, '->', r)

# A family changed through a copy of its program, or through another program while it is empty
def out(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__
for solver in (None, 'GLPK', 'PPL'):
    for kind in ('set_binary', 'set_integer', 'set_real'):
        p = MixedIntegerLinearProgram(solver=solver); x = p.new_variable(integer=kind == 'set_real'); x[0]; q = copy(p)
        getattr(q, kind)(x); print(solver, kind, p.is_real(x[0]), q.is_real(x[0]), p.is_real(x[1]), p.is_integer(x[1]), p.is_binary(x[1]), p.get_min(x[1]), p.get_max(x[1]))
        p = MixedIntegerLinearProgram(solver=solver); x = p.new_variable(integer=kind == 'set_real')
        getattr(MixedIntegerLinearProgram(solver=solver), kind)(x); print(p.is_real(x[0]))
    # the variable is looked up before the bound is judged
    print([out(lambda: MixedIntegerLinearProgram(solver=solver).set_min(42, b)) for b in (oo, 'a', I, None, 3)])
    # the kind goes by the bound as stored
    p = MixedIntegerLinearProgram(solver=solver); x = p.new_variable(integer=True)
    p.set_min(x[0], 0); p.set_max(x[0], 1 + 1/10^20); print(p.get_max(x[0]), p.is_binary(x[0]), p.is_integer(x[0]))
    p.set_min(x[1], 0); p.set_max(x[1], 1); p.set_binary(x[2]); p.set_max(x[3], 1); p.set_objective(x[1]); p.show()
for solver in (None, 'GLPK'):
    p = MixedIntegerLinearProgram(solver=solver); x = p.new_variable(integer=True); p.set_max(x[0], 7)
    print([out(lambda: p.set_max(x[0], b)) for b in ((1, 2), [1, 2], (3,), {3: 1}, vector([3]), matrix([[3]]))], p.get_max(x[0]))

# Names of the modules
def names(m, *ns):
    r = []
    for n in ns:
        try:
            exec("from %s import %s" % (m, n), {}); r.append(n)
        except ImportError:
            r.append("-")
    print(m, *r)
for m in ("sage.sat", "sage.logic"):
    d = {}; exec("from %s import *" % m, d); print(m, [k for k in ("all", "propcalc", "logicparser", "solve", "ZZ", "tmp_filename") if k in d])
names("sage.sat.solvers.dimacs", "tmp_filename", "sys", "sage", "all")
names("sage.logic.propcalc", "logicparser", "boolformula", "solve", "sage")
names("sage.sat.boolean_polynomials", "solve", "learn", "sage", "tmp_filename")

# Expressions beside an element of a quotient ring
R = PolynomialRing(QQ, 'a,b'); a, b = R.gens(); q = R.quotient(a^2 - b)(a)
print([out(lambda: f(c, q)) for c in (SR.var('a'), SR.var('z'), sqrt(2), pi) for f in (lambda u, v: u + v, lambda u, v: v + u, lambda u, v: u*v, lambda u, v: v*u)])
print(I + q, q + I, I*q, q*I)

# A bound that is no double doesn't cut off a point: x = 1/3 is allowed by x <= 1/3
for solver in (None, 'GLPK', 'PPL'):
    for r in (1/3, 2/3, 1/7, 3/10, 10/3, 22/7, 1/49, 10^6 + 1/3):
        n, d = r.numerator(), r.denominator()
        p = MixedIntegerLinearProgram(solver=solver); x = p.new_variable(nonnegative=True)[0]; b = p.new_variable(binary=True)[0]
        p.set_max(x, r); p.add_constraint(n*b <= d*x); p.add_constraint(d*x <= 2*n*b); p.set_objective(6*x - b)
        print(solver, r, p.get_max(x), round(float(p.solve()), 6), round(float(p.get_values(x)), 6), round(float(p.get_values(b)), 6))
        p = MixedIntegerLinearProgram(solver=solver, maximization=False); x = p.new_variable(real=True)[0]; b = p.new_variable(binary=True)[0]
        p.set_min(x, r); p.set_max(x, 10^7); p.add_constraint(d*x <= n*b); p.set_objective(x + b)
        print(p.get_min(x), round(float(p.solve()), 6), round(float(p.get_values(b)), 6))
# An integer variable with a rational bound, and a copy
def best(solver, kind, r):
    row = []
    for f, mx in (('set_max', True), ('set_min', False)):
        p = MixedIntegerLinearProgram(solver=solver, maximization=mx); x = p.new_variable(integer=kind == 'integer', binary=kind == 'binary')[0]
        if kind == 'integer':
            p.set_min(x, -10); p.set_max(x, 10)
        getattr(p, f)(x, r); p.set_objective(x); row += [p.get_min(x), p.get_max(x), p.is_binary(x), out(p.solve), out(lambda: copy(p).solve())]
    return row
for solver in (None, 'PPL'):
    for r in (1/3, 4/3, 5/2, 3, -1/3, -7/3):
        print(solver, r, best(solver, 'integer', r), best(solver, 'binary', r))

# I^2 is a number of QQ(I) beside a quotient ring
import operator
for R, J in ((QQ['a','b'], lambda a, b: a^2 + 1), (QQ['a','b'], lambda a, b: a^2 - b), (GF(7)['a','b'], lambda a, b: a^2 + 1)):
    a, b = R.gens(); Q = R.quotient(J(a, b)); q = Q(a)
    for c in (I, I^2, I^3, I^4, I + 1, I - I, I/I, (1 + I)*(1 - I), I^2/2, sqrt(4), exp(0)):
        for e in (q, q^2, Q(2), Q(1)):
            print(c, e, *[out(lambda: f(u, v)) for f in (operator.eq, operator.ne, operator.add, operator.sub, operator.mul) for u, v in ((c, e), (e, c))], sep=' | ')
