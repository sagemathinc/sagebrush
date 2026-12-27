# Sage mode: on which side of a cut lambert_w, dilog, polylog, exp_integral_e1 and log_gamma are, at 53 and at 100 bits, and
# hurwitz_zeta's zeros.  Up to "Sagebrush only" sage_cuts.expected is what Sage 10.10 prints for this file.
try:
    from sage.all import CC, RR, SR, ComplexField, I, RealField, dilog, exp_integral_e1, hurwitz_zeta, lambert_w, log_gamma, parent, polylog
    OURS = False
except ImportError:
    from sage_all import CC, RR, SR, ComplexField, I, RealField, dilog, exp_integral_e1, hurwitz_zeta, lambert_w, log_gamma, parent, polylog
    OURS = True

C, R = ComplexField(100), RealField(100)
half, tiny = SR(1) / 2, I * SR(10) ** -400


def show(rows):
    for row in rows.split("\n"):
        try:
            print(row, "=", eval(row))
        except Exception as e:
            print(row, type(e).__name__, str(e)[:150] if OURS else "")


# a number of CC or ComplexField(100): the sign of its zero imaginary part doesn't count
show("""lambert_w(CC(-1))
lambert_w(-CC(1))
lambert_w(CC(-1, -0.0))
lambert_w(C(-1))
lambert_w(-C(1))
lambert_w(C(-1, -0.0))
lambert_w(SR(-C(1)))
lambert_w(SR(-C(1))).n(100)
lambert_w(1, -CC(1))
lambert_w(1, -C(1))
lambert_w(-1, CC(-1))
lambert_w(-1, -CC(1))
lambert_w(-1, -C(1))
lambert_w(-1, -CC(0.125))
dilog(CC(2))
dilog(CC(2, -0.0))
dilog(-CC(-2))
polylog(2, CC(2, -0.0))
polylog(3, -CC(-2))
polylog(half, CC(2, -0.0))
exp_integral_e1(CC(-1))
exp_integral_e1(-CC(1))
log_gamma(-CC(1.5))""")
# an exact number whose imaginary part is no double: it does
show("""polylog(half, 2 + tiny).n()
polylog(half, 2 - tiny).n()
polylog(half, 2 + I * SR(10) ** -310).n()
polylog(half, SR(2)).n()
polylog(3, 2 + tiny).n()
polylog(3, 2 - tiny).n()
dilog(2 + tiny).n()
dilog(2 - tiny).n()
exp_integral_e1(-1 + tiny).n()
exp_integral_e1(-1 - tiny).n()
log_gamma(-3 * half + tiny).n()
log_gamma(-3 * half - tiny).n()
lambert_w(-1 + tiny).n()
lambert_w(1, -1 - tiny).n()""")
# a branch of a number of RealField(p) or ComplexField(p)
show("""lambert_w(1, C(1, 1))
lambert_w(-1, C(1, 1))
lambert_w(2, SR(C(1, 1)))
lambert_w(1, ComplexField(200)(1, 1))
lambert_w(1, ComplexField(30)(1, 1))
parent(lambert_w(1, C(1, 1)))
lambert_w(1, R(2))
lambert_w(-1, R(-1) / 8)""")
show("\n".join("hurwitz_zeta(%d, RR(%s))" % (s, a) for s, a in ((-2, 0.5), (-4, 0.5), (-6, 0.5), (-8, 0.5), (-10, 0.5), (-200, 0.5), (-202, 0.5), (-2, 1), (-1, 0.5), (-2, 0.25))))

print("Sagebrush only")
# exactly, this argument is below the cut (Sage 10.10 gives the value above it); and more than 53 bits, which Sage has
if OURS:
    show("""lambert_w(-1 - tiny).n()
lambert_w(-1 - tiny).n(100)
dilog(C(2, -0.0))
polylog(half, C(2, -0.0))
exp_integral_e1(-C(1))""")
