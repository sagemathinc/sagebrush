# Generated from ../test_factor_inexact.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_100 = Integer(100); _sage_const_20 = Integer(20); _sage_const_12p0 = RealNumber('12.0'); _sage_const_6p0 = RealNumber('6.0'); _sage_const_2p5 = RealNumber('2.5'); _sage_const_1p0 = RealNumber('1.0'); _sage_const_7p0 = RealNumber('7.0'); _sage_const_0p0 = RealNumber('0.0'); _sage_const_1e30 = RealNumber('1e30'); _sage_const_1en5 = RealNumber('1e-5'); _sage_const_12p0000000000000000000000000000 = RealNumber('12.0000000000000000000000000000'); _sage_const_12 = Integer(12); _sage_const_6 = Integer(6); _sage_const_10 = Integer(10); _sage_const_400 = Integer(400); _sage_const_0 = Integer(0); _sage_const_7 = Integer(7); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_0p5 = RealNumber('0.5'); _sage_const_2p0 = RealNumber('2.0'); _sage_const_3p5 = RealNumber('3.5')# factor() over the real and complex fields (#14572): a nonzero element of a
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
R100, R20, C100 = RealField(_sage_const_100 ), RealField(_sage_const_20 ), ComplexField(_sage_const_100 )
elements = [("12.0", _sage_const_12p0 ), ("-6.0", -_sage_const_6p0 ), ("2.5", _sage_const_2p5 ), ("1.0", _sage_const_1p0 ), ("-1.0", -_sage_const_1p0 ), ("7.0", _sage_const_7p0 ), ("0.0", _sage_const_0p0 ), ("-0.0", -_sage_const_0p0 ),
    ("1e30", _sage_const_1e30 ), ("1e-5", _sage_const_1en5 ), ("30 digits", _sage_const_12p0000000000000000000000000000 ), ("RR(12)", RR(_sage_const_12 )), ("RR(-6)", RR(-_sage_const_6 )),
    ("RR(10)^400", RR(_sage_const_10 )**_sage_const_400 ), ("RR(10)^-400", RR(_sage_const_10 )**-_sage_const_400 ),
    ("RDF(12)", RDF(_sage_const_12 )), ("RDF(-6)", RDF(-_sage_const_6 )), ("RDF(2.5)", RDF(_sage_const_2p5 )), ("RDF(0)", RDF(_sage_const_0 )),
    ("RealField(100)(12)", R100(_sage_const_12 )), ("RealField(100)(-7/2)", R100(-_sage_const_7 /_sage_const_2 )), ("RealField(100)(0)", R100(_sage_const_0 )),
    ("RealField(20)(12)", R20(_sage_const_12 )), ("RealField(20)(0)", R20(_sage_const_0 )),
    ("CC(12)", CC(_sage_const_12 )), ("CC(-6)", CC(-_sage_const_6 )), ("CC(1, 2)", CC(_sage_const_1 , _sage_const_2 )), ("CC(0)", CC(_sage_const_0 )),
    ("CDF(12)", CDF(_sage_const_12 )), ("CDF(1, -2)", CDF(_sage_const_1 , -_sage_const_2 )), ("CDF(0)", CDF(_sage_const_0 )), ("CDF(nan)", CDF(nan)),
    ("ComplexField(100)(12)", C100(_sage_const_12 )), ("ComplexField(100)(1, 2)", C100(_sage_const_1 , _sage_const_2 )), ("ComplexField(100)(0)", C100(_sage_const_0 ))]
python = [("float 12", float(_sage_const_12 )), ("float -6", float(-_sage_const_6 )), ("float 2.5", float(_sage_const_2p5 )), ("float 0", float(_sage_const_0 )), ("float 1e30", float(_sage_const_1e30 )),
    ("complex 12", complex(_sage_const_12 )), ("complex 1+2j", complex(_sage_const_1 , _sage_const_2 )), ("complex 0", complex(_sage_const_0 ))]

for label, x in elements + python:
    show("factor " + label, lambda: factor(x))
for label, x in elements + python:
    show("method " + label, lambda: x.factor())
for label, x in [e for e in elements + python if e[_sage_const_1 ] and e[_sage_const_1 ] == e[_sage_const_1 ]]:
    def parts():
        F = factor(x)
        return list(F), len(F), F.unit(), parent(F.unit()), F.value(), F.expand(), F.prod(), prod(F), bool(F), latex(F)
    show("parts " + label, parts)

# the options of the integer algorithm are accepted and unused; others aren't options
for label, x in [("12.0", _sage_const_12p0 ), ("RDF(12)", RDF(_sage_const_12 )), ("CC(12)", CC(_sage_const_12 )), ("float 12", float(_sage_const_12 )), ("0.0", _sage_const_0p0 )]:
    show("proof=True " + label, lambda: factor(x, proof=True))
    show("proof=False " + label, lambda: factor(x, proof=False))
    show("algorithm " + label, lambda: factor(x, algorithm='pari'))
    show("int_, verbose " + label, lambda: factor(x, int_=True, verbose=_sage_const_0 ))
    show("limit " + label, lambda: factor(x, limit=_sage_const_10 ))
    show("method proof " + label, lambda: x.factor(proof=True))

# equality counts the unit
S = QQ['t']; (t,) = S._first_ngens(1)
show("==", lambda: (factor(_sage_const_12p0 ) == factor(_sage_const_12p0 ), factor(_sage_const_12p0 ) == factor(_sage_const_2p5 ), factor(_sage_const_12p0 ) != factor(_sage_const_2p5 )))
show("== polynomials", lambda: (factor(_sage_const_2 *t) == factor(_sage_const_3 *t), factor(_sage_const_2 *t) == factor(_sage_const_2 *t)))
# ... and an object that is no factorization isn't equal to one
for label, F in [("12.0", factor(_sage_const_12p0 )), ("t^2 - 1", factor(t**_sage_const_2  - _sage_const_1 )), ("2*t", factor(_sage_const_2 *t)), ("squarefree", (t**_sage_const_2  - t).squarefree_decomposition())]:
    show("== others " + label, lambda: [F == y for y in (_sage_const_5 , None, 'a', (_sage_const_1 , _sage_const_2 ), _sage_const_12p0 , t)] + [y == F for y in (_sage_const_5 , None, 'a', (_sage_const_1 , _sage_const_2 ), _sage_const_12p0 , t)] + [F != y for y in (_sage_const_5 , None, 'a')])
    show("in " + label, lambda: (F in [_sage_const_1 , None, 'a'], F in [None, F], [_sage_const_1 , _sage_const_2 ].count(F)))
show("== empty lists", lambda: (factor(_sage_const_12p0 ) == [], [] == factor(_sage_const_12p0 ), factor(_sage_const_12p0 ) == factor(_sage_const_1 ), factor(_sage_const_1p0 ) == factor(_sage_const_1 ), factor(_sage_const_12p0 ) != []))

# an integer or a symbolic constant is as before, and a conversion gives the integer
show("integers", lambda: (factor(_sage_const_12 ), factor(ZZ(_sage_const_12p0 )), factor(Integer(float(_sage_const_12 ))), factor(QQ(_sage_const_12p0 )), factor(SR(_sage_const_12 )), factor(SR(_sage_const_12p0 ))))

# the functions built on factor(): each as Sage has it
names = ["is_prime", "prime_divisors", "prime_factors", "divisors", "number_of_divisors", "sigma", "euler_phi", "moebius", "is_squarefree", "radical"]
import warnings
warnings.simplefilter("ignore")
for label, x in [e for e in elements + python if e[_sage_const_0 ] in ("12.0", "7.0", "-6.0", "2.5", "RDF(12)", "RealField(100)(12)", "CC(12)", "CDF(12)", "float 12", "float 2.5", "complex 12")]:
    for name in names:
        f = globals()[name]
        show(name + " " + label, lambda: f(x))
for label, x in [("1.0", _sage_const_1p0 ), ("0.5", _sage_const_0p5 ), ("2.0", _sage_const_2p0 ), ("RDF(1)", RDF(_sage_const_1 )), ("RealField(100)(2)", R100(_sage_const_2 )), ("float 1", float(_sage_const_1 )), ("-3.5", -_sage_const_3p5 ), ("RR(nan)", RR(nan)), ("float nan", nan), ("RR(-oo)", RR(-oo))]:
    show("euler_phi " + label, lambda: euler_phi(x))
for label, x in [("CC(0)", CC(_sage_const_0 )), ("CC(1)", CC(_sage_const_1 )), ("CC(2)", CC(_sage_const_2 )), ("CC(-3)", CC(-_sage_const_3 )), ("CC(12)", CC(_sage_const_12 )), ("CC(2, 1)", CC(_sage_const_2 , _sage_const_1 )), ("CDF(1)", CDF(_sage_const_1 )), ("CDF(2, 1)", CDF(_sage_const_2 , _sage_const_1 )), ("ComplexField(100)(1)", ComplexField(_sage_const_100 )(_sage_const_1 )), ("complex 1", complex(_sage_const_1 ))]:
    show("euler_phi " + label, lambda: euler_phi(x))
import numpy
show("is_squarefree numpy", lambda: (is_squarefree(numpy.float64(_sage_const_0 )), is_squarefree(numpy.float64(_sage_const_12 ))))
for name in ["prime_divisors", "divisors", "moebius", "is_squarefree", "euler_phi", "sigma"]:
    f = globals()[name]
    show(name + " 0.0", lambda: f(_sage_const_0p0 ))

# a unit u has u * u^-1 = 1: NaN and the infinities aren't units
# (factor() of one: design/sage-deviations.md)
for x in [RR(nan), RR(oo), RR(-oo), RDF(nan), RDF(oo), R100(oo), _sage_const_12p0 , RDF(-_sage_const_6 )]:
    print("unit", x, "|", bool(x * x**-_sage_const_1  == _sage_const_1 ))