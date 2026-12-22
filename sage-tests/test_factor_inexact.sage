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
import numpy
show("is_squarefree numpy", lambda: (is_squarefree(numpy.float64(0)), is_squarefree(numpy.float64(12))))
for name in ["prime_divisors", "divisors", "moebius", "is_squarefree", "euler_phi", "sigma"]:
    f = globals()[name]
    show(name + " 0.0", lambda: f(0.0))

# a unit u has u * u^-1 = 1: NaN and the infinities aren't units
# (factor() of one: design/sage-deviations.md)
for x in [RR(nan), RR(oo), RR(-oo), RDF(nan), RDF(oo), R100(oo), 12.0, RDF(-6)]:
    print("unit", x, "|", bool(x * x^-1 == 1))
