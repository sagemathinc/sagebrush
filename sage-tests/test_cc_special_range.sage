# gamma, erf, erfc and E1 in CC where the value leaves the doubles, and Taylor polynomials
# in two variables of order 0 (part of #3086, #3029); see test_cc_special_range.deviations.md
def show(label, f):
    try:
        r = f()
        print(label, "|", r)
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
show("gamma(1 + 500*I)", lambda: gamma(CC(1, 500)))
show("gamma(-200.5 + I)", lambda: gamma(CC(-200.5, 1)))
show("erfc(28 + I)", lambda: erfc(CC(28, 1)))
show("erf(27*I)", lambda: erf(CC(0, 27)))
show("E1(800 + I)", lambda: exp_integral_e1(CC(800, 1)))
show("in range", lambda: [gamma(CC(1, 1)), erfc(CC(2, 1)), erf(CC(0, 0))])
x, y = var('x, y')
show("order 0, x + y", lambda: taylor(x + y, (x, 0), (y, 0), 0))
show("order 0, exp(x + y)", lambda: taylor(exp(x + y), (x, 0), (y, 0), 0))
