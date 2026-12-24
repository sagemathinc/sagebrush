# factor() over the real and complex fields (#14572): a nonzero element of a
# field is a unit, so it has no prime factors, however integral its value; the
# number theory functions of such an element follow.
def show(label, f):
    try:
        print(label, "|", repr(f()))
    except ArithmeticError as e:
        print(label, "| ArithmeticError:", e)
    except Exception as e:
        print(label, "|", type(e).__name__)

nan = float("nan")
R100, R20, C100 = RealField(100), RealField(20), ComplexField(100)
elements = [("12.0", 12.0), ("-6.0", -6.0), ("2.5", 2.5), ("1.0", 1.0), ("-1.0", -1.0), ("7.0", 7.0), ("0.0", 0.0), ("-0.0", -0.0),
    ("1e30", 1e30), ("1e-5", 1e-5), ("30 digits", 12.0000000000000000000000000000), ("RR(12)", RR(12)), ("RR(-6)", RR(-6)),
    ("RR(10)^400", RR(10)^400), ("RR(10)^-400", RR(10)^-400),
    ("RDF(12)", RDF(12)), ("RDF(-6)", RDF(-6)), ("RDF(2.5)", RDF(2.5)), ("RDF(0)", RDF(0)),
    ("RealField(100)(12)", R100(12)), ("RealField(100)(-7/2)", R100(-7/2)), ("RealField(100)(0)", R100(0)),
    ("RealField(20)(12)", R20(12)), ("RealField(20)(0)", R20(0)),
    ("CC(12)", CC(12)), ("CC(-6)", CC(-6)), ("CC(1, 2)", CC(1, 2)), ("CC(0)", CC(0)),
    ("CDF(12)", CDF(12)), ("CDF(1, -2)", CDF(1, -2)), ("CDF(0)", CDF(0)), ("CDF(nan)", CDF(nan)),
    ("ComplexField(100)(12)", C100(12)), ("ComplexField(100)(1, 2)", C100(1, 2)), ("ComplexField(100)(0)", C100(0))]
python = [("float 12", float(12)), ("float -6", float(-6)), ("float 2.5", float(2.5)), ("float 0", float(0)), ("float 1e30", float(1e30)),
    ("complex 12", complex(12)), ("complex 1+2j", complex(1, 2)), ("complex 0", complex(0))]

for label, x in elements + python:
    show("factor " + label, lambda: factor(x))
for label, x in elements + python:
    show("method " + label, lambda: x.factor())
for label, x in [e for e in elements + python if e[1] and e[1] == e[1]]:
    def parts():
        F = factor(x)
        return list(F), len(F), F.unit(), parent(F.unit()), F.value(), F.expand(), F.prod(), prod(F), bool(F), latex(F)
    show("parts " + label, parts)

# the options of the integer algorithm are accepted and unused; others aren't options
for label, x in [("12.0", 12.0), ("RDF(12)", RDF(12)), ("CC(12)", CC(12)), ("float 12", float(12)), ("0.0", 0.0)]:
    show("proof=True " + label, lambda: factor(x, proof=True))
    show("proof=False " + label, lambda: factor(x, proof=False))
    show("algorithm " + label, lambda: factor(x, algorithm='pari'))
    show("int_, verbose " + label, lambda: factor(x, int_=True, verbose=0))
    show("limit " + label, lambda: factor(x, limit=10))
    show("method proof " + label, lambda: x.factor(proof=True))

# equality counts the unit
S.<t> = QQ[]
show("==", lambda: (factor(12.0) == factor(12.0), factor(12.0) == factor(2.5), factor(12.0) != factor(2.5)))
show("== polynomials", lambda: (factor(2*t) == factor(3*t), factor(2*t) == factor(2*t)))
# ... and an object that is no factorization isn't equal to one
for label, F in [("12.0", factor(12.0)), ("t^2 - 1", factor(t^2 - 1)), ("2*t", factor(2*t)), ("squarefree", (t^2 - t).squarefree_decomposition())]:
    show("== others " + label, lambda: [F == y for y in (5, None, 'a', (1, 2), 12.0, t)] + [y == F for y in (5, None, 'a', (1, 2), 12.0, t)] + [F != y for y in (5, None, 'a')])
    show("in " + label, lambda: (F in [1, None, 'a'], F in [None, F], [1, 2].count(F)))
show("== empty lists", lambda: (factor(12.0) == [], [] == factor(12.0), factor(12.0) == factor(1), factor(1.0) == factor(1), factor(12.0) != []))

# a comparison is by the values, then the units, then the lists, whatever kinds of factorization the two are; a list
# is not one of them
Z.<z> = ZZ[]
G.<g> = GF(5)[]
M.<x, y> = QQ[]
x2 = polygen(QQ, 'w')
K.<a> = NumberField(x2^2 - 2)
N.<n> = K[]
kinds = [("1", factor(1)), ("-1", factor(-1)), ("12", factor(12)), ("3/4", factor(3/4)), ("float 1", factor(float(1))), ("float 12", factor(float(12))), ("12.0", factor(12.0)),
    ("Z(1)", factor(Z(1))), ("Z(-1)", factor(Z(-1))), ("Z(2)", factor(Z(2))), ("Z(12)", factor(Z(12))), ("2*z", factor(2*z)), ("Q(1)", factor(S(1))), ("Q(-1)", factor(S(-1))), ("2*t", factor(2*t)),
    ("t^2 - 1", factor(t^2 - 1)), ("2*g", factor(2*g)), ("M(1)", factor(M(1))), ("2*x*y", factor(2*x*y)), ("n^2 - 2", factor(n^2 - 2))]
for la, F in kinds:
    show("equal " + la, lambda: [lb for lb, H in kinds if F == H])
    show("!= " + la, lambda: [lb for lb, H in kinds if not F != H])
    show("list " + la, lambda: (F == list(F), list(F) == F, F != list(F), F == tuple(F), F in [list(F)], F == []))
show("equal over GF(5), Q(a)", lambda: (factor(G(1)) == factor(1), factor(G(1)) == factor(Z(1)), factor(G(2)) == factor(G(1)), factor(N(1)) == factor(1), factor(N(1)) == factor(Z(1)), factor(N(1)) == factor(float(1)), factor(N(1)) == factor(float(12))))
show("content", lambda: [factor(f) for f in (Z(12), Z(-360), 12*z, 40*z*(z + 1)^2, -18*z^2 + 18)] + [list(factor(Z(12))), latex(factor(12*z)), latex(factor(Z(-360))), latex(factor(Z(-1))), latex(factor(Z(1))), latex(factor(Z(12)))])
reals = [("1", factor(1)), ("-7", factor(-7)), ("12", factor(12)), ("3/4", factor(3/4)), ("float 1", factor(float(1))), ("float 2", factor(float(2))), ("float 3", factor(float(3))), ("-2.5", factor(-2.5)),
    ("RDF(12)", factor(RDF(12))), ("RealField(100)(13)", factor(R100(13)))]
for la, F in reals:
    show("order " + la, lambda: ([lb for lb, H in reals if F < H], [lb for lb, H in reals if F <= H], [lb for lb, H in reals if F > H], [lb for lb, H in reals if F >= H]))
show("unit", lambda: ([factor(c).unit() for c in (1, -1, 12, -12, 3/4, -3/4)], parent(factor(-12).unit()), Factorization([(2, 3)], unit=-3).unit()))
show("sorted", lambda: (sorted(H for _, H in reals), max(H for _, H in reals)))
# (the two values meet in one parent first: 1/10 is 0.1 in RR, and then the units decide)
show("rational and decimal", lambda: (sorted([factor(1/10), factor(0.1)]), sorted([factor(0.1), factor(1/10)]), factor(1/10) < factor(0.1), factor(1/10) > factor(0.1), factor(1/3) > factor(RR(1/3)), factor(R100(1/10)) == factor(0.1)))
# multivariate polynomials and their factorizations, in Sage's order
for name, P in [("ZZ", ZZ['x,y']), ("QQ", M), ("QQ lex", PolynomialRing(QQ, 'x,y', order='lex')), ("GF(2)", GF(2)['x,y']), ("GF(5)", GF(5)['x,y']), ("GF(2^31 - 1)", GF(2^31 - 1)['x,y']), ("RR", RR['x,y'])]:
    X, Y = P.gens()
    V = [P(0), P(1), P(-1), P(3), X, -X, 2*X, 3*X, Y, X - 1, X + 1, 1 - X, X^2 - X*Y, X^2 - Y^2, X^2 + X*Y, X*Y - 2, -X*Y, X + Y, Y - X, -X^2 + 1, -3*X*Y^2]
    show("order of polynomials " + name, lambda: [sum(2^j for j, g in enumerate(V) if f < g) for f in V])
    show("order of polynomials " + name + ", <= > >=", lambda: all((f <= g) == (not g < f) and (f > g) == (g < f) and (f >= g) == (not f < g) for f in V for g in V))
W = [2, 12, x, 2*x, x - 1, x + 1, x^2 - x*y, x^2 - y^2, x*y - y, -x*y, 6*x - 6*y]
show("order of factorizations", lambda: [[factor(M(f)) < factor(M(g)) for g in W] for f in W])
show("sorted factorizations", lambda: ([F.value() for F in sorted(factor(M(f)) for f in W)], [F.value() for F in sorted([factor(x^2 - y^2), factor(x^2 - x*y)])]))
for c in [1, -1, 2, 6, -12, 1/2, -3/4]:
    show("constant %s" % c, lambda: (factor(M(c)), list(factor(M(c))), factor(M(c)).unit(), factor(M(c)).value(), latex(factor(M(c))), factor(M(c)) == factor(c), factor(M(c)) > factor(c), factor(c) < factor(M(c))))
for label, H in [("list", []), ("list of pairs", [(2, 2), (3, 1)]), ("tuple", ()), ("None", None), ("int", 5)]:
    show("order with " + label, lambda: factor(12) < H)
    show("order of " + label, lambda: H >= factor(12.0))

# an integer or a symbolic constant is as before, and a conversion gives the integer
show("integers", lambda: (factor(12), factor(ZZ(12.0)), factor(Integer(float(12))), factor(QQ(12.0)), factor(SR(12)), factor(SR(12.0))))

# the functions built on factor(): each as Sage has it
names = ["is_prime", "prime_divisors", "prime_factors", "divisors", "number_of_divisors", "sigma", "euler_phi", "moebius", "is_squarefree", "radical"]
import warnings
warnings.simplefilter("ignore")
for label, x in [e for e in elements + python if e[0] in ("12.0", "7.0", "-6.0", "2.5", "RDF(12)", "RealField(100)(12)", "CC(12)", "CDF(12)", "float 12", "float 2.5", "complex 12")]:
    for name in names:
        f = globals()[name]
        show(name + " " + label, lambda: f(x))
for label, x in [("1.0", 1.0), ("0.5", 0.5), ("2.0", 2.0), ("RDF(1)", RDF(1)), ("RealField(100)(2)", R100(2)), ("float 1", float(1)), ("-3.5", -3.5), ("RR(nan)", RR(nan)), ("float nan", nan), ("RR(-oo)", RR(-oo))]:
    show("euler_phi " + label, lambda: euler_phi(x))
for label, x in [("CC(0)", CC(0)), ("CC(1)", CC(1)), ("CC(2)", CC(2)), ("CC(-3)", CC(-3)), ("CC(12)", CC(12)), ("CC(2, 1)", CC(2, 1)), ("CDF(1)", CDF(1)), ("CDF(2, 1)", CDF(2, 1)), ("ComplexField(100)(1)", ComplexField(100)(1)), ("complex 1", complex(1))]:
    show("euler_phi " + label, lambda: euler_phi(x))
def error(f, x):
    try:
        return f(x)
    except Exception as e:
        return type(e).__name__ + ": " + str(e)
for label, x in [("RR(oo)", RR(oo)), ("RR(nan)", RR(nan)), ("RDF(oo)", RDF(oo)), ("RDF(-oo)", RDF(-oo)), ("RDF(nan)", RDF(nan)), ("float inf", float("inf")), ("CDF(oo)", CDF(RDF(oo))), ("CC(oo)", CC(RR(oo))),
    ("CC(3, nan)", CC(3, RR(nan))), ("CDF(3, nan)", CDF(3, RDF(nan))), ("CC(2, oo)", CC(2, RR(oo))), ("CC(3, 1)", CC(3, 1)), ("R100(3)", R100(3))]:
    print("euler_phi error", label, "|", error(euler_phi, x))
for label, x in [("0", 0), ("0.0", 0.0), ("RDF(0)", RDF(0)), ("CC(0)", CC(0)), ("float 0", float(0))]:
    print("number_of_divisors", label, "|", error(number_of_divisors, x))
for label, x in [("CDF(nan)", CDF(nan)), ("CDF(0)", CDF(0)), ("complex nan", complex(nan)), ("CC(0, 1)", CC(0, 1)), ("float 0", float(0))]:
    print("is_squarefree", label, "|", error(is_squarefree, x))
for name in ["prime_divisors", "divisors", "moebius", "is_squarefree", "euler_phi", "sigma"]:
    f = globals()[name]
    show(name + " 0.0", lambda: f(0.0))

# a unit u has u * u^-1 = 1: NaN and the infinities aren't units
# (factor() of one: design/sage-deviations.md)
for x in [RR(nan), RR(oo), RR(-oo), RDF(nan), RDF(oo), R100(oo), 12.0, RDF(-6)]:
    print("unit", x, "|", bool(x * x^-1 == 1))
