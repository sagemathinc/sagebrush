# 0 to a zero inexact power is 1.0, in CDF and through an algebraic base, as Sage 10.10 (Codex review of #9255)
def show(l, f):
    try:
        r = f(); print(l, r, parent(r))
    except Exception as e:
        print(l, type(e).__name__)
show("QQbar(0)^RDF(0)", lambda: QQbar(0)**RDF(0))
show("QQbar(0)^float(0)", lambda: QQbar(0)**float(0))
show("QQbar(0)^RR(0)", lambda: QQbar(0)**RR(0))
show("QQbar(0)^RDF(2)", lambda: QQbar(0)**RDF(2))
show("QQbar(0)^RDF(0.5)", lambda: QQbar(0)**RDF(0.5))
show("QQbar(0)^RDF(-1)", lambda: QQbar(0)**RDF(-1))
show("QQbar(2)^RDF(0)", lambda: QQbar(2)**RDF(0))
show("AA(0)^RDF(0)", lambda: AA(0)**RDF(0))
show("AA(0)^float(0)", lambda: AA(0)**float(0))
show("CDF(0)^RDF(0)", lambda: CDF(0)**RDF(0))
show("CDF(0)^CDF(0)", lambda: CDF(0)**CDF(0))
show("CDF(0)^0", lambda: CDF(0)**0)
show("CDF(0)^2", lambda: CDF(0)**2)
show("CDF(0)^-1", lambda: CDF(0)**-1)
show("CDF(0)^-2", lambda: CDF(0)**-2)
show("CDF(0)^-3", lambda: CDF(0)**-3)
show("CDF(0)^Integer(-6)", lambda: CDF(0)**Integer(-6))
show("CDF(0)^QQ(-2)", lambda: CDF(0)**QQ(-2))
show("CDF(0)^RDF(-2)", lambda: CDF(0)**RDF(-2))
show("abs filter", lambda: [z for z in [CDF(0), CDF(1), CDF(2)] if abs(z**(-2)) > 1])
# Every exponent class for CDF(0): integers, rationals, reals, complex, signed zeros (coordinator's ruling on #9255)
z = CDF(0)
for e in [1, 2, 3, -1, -2, -3, -4, Integer(5), Integer(-4)]:
    show("int %s" % e, lambda: z**e)
for e in [QQ(1)/2, QQ(-1)/2, QQ(-2), QQ(3), QQ(0)]:
    show("QQ %s" % e, lambda: z**e)
for e in [RDF(0.5), RDF(-1.5), RDF(2), RDF(-2), RDF(0), RDF(-0.0)]:
    show("RDF %s" % e, lambda: z**e)
for e in [0.5, -2.0, 0.0, -0.0]:
    show("float %s" % e, lambda: z**e)
for e in [CDF(1, 1), CDF(-1, 1), CDF(0, 1), CDF(-1), CDF(0), complex(1, 1), complex(0, 0)]:
    show("complex %s" % e, lambda: z**e)
show("CDF(-0.0)^-2", lambda: CDF(-0.0)**-2)
show("CDF(0,-0.0)^-3", lambda: CDF(0, -0.0)**-3)
# A zero base to an odd integer power at or below -3 is an infinity of its real part's sign, as Sage 10.10:
# CDF(-0.0)^-3 is -infinity, CDF(0, -0.0)^-3 +infinity; even powers stay +infinity (#14213)
for b in [CDF(-0.0), CDF(-0.0, -0.0), CDF(0.0, -0.0), CDF(0)]:
    for e in [-3, -4, -5, Integer(-7), -9]:
        show("%s^%s parts" % (tuple(float(t) for t in (b.real(), b.imag())), e),
             lambda: tuple(float(t) for t in ((b**e).real(), (b**e).imag())))
show("CDF(-0.0)^-3", lambda: CDF(-0.0)**-3)
# Past 2^53 the exponent's parity is its double's, always even: CDF(-0.0)^Integer(-(2^53+1)) is +infinity; an Integer
# past a double's range is +infinity too, a Python int there Sage's OverflowError, as float() of it (Codex review of #15878)
for b in [CDF(-0.0), CDF(-0.0, -0.0)]:
    for l, k in [("2^53-1", 2**53 - 1), ("2^53+1", 2**53 + 1), ("2^53+3", 2**53 + 3), ("2^60+1", 2**60 + 1),
                 ("2^1023+1", 2**1023 + 1), ("2^1024-1", 2**1024 - 1), ("2^1024+1", 2**1024 + 1)]:
        # (a Python int past a double's range is Sage's OverflowError and Sagebrush's +infinity, its int being
        # Sage's Integer: test_aa_zero_pow_b1876.deviations.md, pinned in test/sage-cdf-zero-int-pow.test.ts)
        forms = [("Integer", Integer(-k))] + ([("int", int(-k))] if k < 2**1024 - 2**970 else [])
        for name, e in forms:
            show("%s^%s(-(%s)) parts" % (tuple(float(t) for t in (b.real(), b.imag())), name, l),
                 lambda: tuple(float(t) for t in ((b**e).real(), (b**e).imag())))
