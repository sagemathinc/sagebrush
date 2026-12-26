# Where our answers differ from Sage 10.10's on purpose: see test_milp_kinds_dev.deviations.md
def row(name, f):
    try:
        r = str(f())
    except Exception as e:
        r = type(e).__name__
    print(name, "->", r)

def low(solver, value):
    p = MixedIntegerLinearProgram(solver=solver); x = p.new_variable()
    p.set_min(x[0], 7); p.set_min(x[0], value)
    return p.get_min(x[0])
for solver in (None, 'PPL'):
    for value in (False, '3', GF(7)(3)):
        row("%s minimum %r" % (solver, value), lambda: low(solver, value))
for value in (float('nan'), sqrt(2), oo, I):
    row("PPL minimum %s" % value, lambda: low('PPL', value))
row("GLPK minimum oo", lambda: low('GLPK', oo))

R.<s,u> = ZZ[]; q = R.quotient(s^2 - 2)(s); K.<i> = QuadraticField(-1); O = K.maximal_order()
row("over ZZ, an element of an order", lambda: (q + O(i), O(i) + q == q + O(i)))
P.<a,b> = RR[]; y = QQ['b,a'].gens()[1]
row("over RR, a of QQ[b,a]", lambda: P.quotient(a^2)(a) + y)
S.<c,d> = QQ[]
row("a fraction beside a quotient", lambda: S.quotient(c^2 - d)(c) + c/d)
row("a polynomial in more variables", lambda: S.quotient(c^2 - d)(c) + QQ['c,d,e'].gens()[2])

def refused(module, name):
    f = getattr(__import__(module, None, None, [name]), name)
    try:
        f([])
    except NotImplementedError as e:
        return e
row("solve", lambda: refused("sage.sat.boolean_polynomials", "solve"))
row("learn", lambda: refused("sage.sat.boolean_polynomials", "learn"))
for r in (4/3, 3 - 1/10^20):
    p = MixedIntegerLinearProgram(solver='GLPK'); x = p.new_variable(integer=True)[0]; p.set_max(x, r); p.set_objective(x)
    row("GLPK, integer, at most %s" % r, p.solve)
p = MixedIntegerLinearProgram(); x = p.new_variable(); x[0]; p2 = copy(p); p2.set_min(x, 1)
row("a minimum of a family, set in a copy", lambda: (p.get_min(x[0]), p2.get_min(x[0])))
S.<c,d> = QQ[]; q = S.quotient(c^2 - d)(c)
for e in (SR(2), SR(-1), SR(I), sqrt(2)^2):
    row("%s of SR beside a quotient" % e, lambda: (e + q, e*q))
