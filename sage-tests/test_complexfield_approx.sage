# ComplexField approximation and printing against Sage (audit B1855 P1 items 1-6): signed zero's argument, prec over
# digits, fractional digits at a rounding boundary, parents of approximations of CC values and of real symbolic
# values, unary plus on CC
def show(label, f):
    try:
        r = f()
        print(label, "|", r, "|", r.parent() if hasattr(r, "parent") else type(r).__name__)
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
show("arg of -0.0 from SR", lambda: ComplexField(2)(SR(RR(-0.0))).arg())
show("arg of -0.0 from RR", lambda: ComplexField(2)(RR(-0.0)).arg())
show("prec over digits", lambda: numerical_approx(ComplexField(20)(0, QQ(1)/3), prec=2, digits=1))
show("prec over digits real", lambda: numerical_approx(QQ(1)/3, prec=10, digits=1))
show("fractional digits boundary", lambda: numerical_approx(ComplexField(20)(0, QQ(1)/3), digits=0.204119982656r).imag().exact_rational())
for d in [0.1, 0.204119982656r, 0.3, 1, 1.5, 2.4, 7.5, 15, 15.5, 50]:
    show("digits %s" % d, lambda: numerical_approx(QQ(1)/3, digits=d).parent().precision())
show("CC digits", lambda: numerical_approx(CC(1), digits=1))
show("CC(1,2) prec", lambda: numerical_approx(CC(1, 2), prec=10))
show("SR complex zero imag", lambda: numerical_approx(SR(ComplexField(20)(1)), digits=1))
show("SR CC(2,0)", lambda: numerical_approx(SR(CC(2, 0))))
show("SR complex", lambda: numerical_approx(SR(ComplexField(20)(1, 1)), digits=3))
show("unary plus CC", lambda: +CC(0, 1))
show("unary plus CC real", lambda: +CC(2, 0))
show("N python complex", lambda: N(complex(1, 2)))
show("CC n prec 100", lambda: CC(1, 2).n(prec=100))
show("CC n prec 20", lambda: CC(1, 2).n(prec=20))
show("python complex prec 100", lambda: numerical_approx(complex(1, 2), prec=100))
show("python complex digits 20", lambda: numerical_approx(complex(1, 2), digits=20))
show("python complex digits 3", lambda: numerical_approx(complex(1, 2), digits=3))
