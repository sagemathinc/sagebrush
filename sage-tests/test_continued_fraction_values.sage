# Continued fractions of inexact, algebraic and rational numbers: the quotients of the
# simplest rational of the rounding interval, comparison by value, slices, the quotient
# past the end; round() of algebraic reals; their sum with an inexact number (part of #2880)
def show(label, f):
    try:
        r = f()
        print(label, "|", r)
    except Exception as e:
        print(label, "| ERR", type(e).__name__)

show("3 bits", lambda: (continued_fraction(RealField(3)(7/128)).value(), list(continued_fraction(RealField(3)(7/128)))))
show("small", lambda: list(continued_fraction(RR('1e-13'))))
show("RR", lambda: [list(continued_fraction(RR(t))) for t in [1/3, 0.1, -0.1, 2.5, 0, 1e20]])
show("RR(pi)", lambda: continued_fraction(RR(pi)))
show("RealField(20)(e)", lambda: continued_fraction(RealField(20)(e)))
show("not a tuple", lambda: (continued_fraction(1/2) == (0, 2), continued_fraction(1/2) == continued_fraction([0, 1, 1])))
show("order", lambda: (continued_fraction(1/2) < continued_fraction(2/3), continued_fraction(sqrt(2)) > continued_fraction(7/5)))
show("AA", lambda: (continued_fraction(AA(2).sqrt()).convergent(4), continued_fraction(AA(3).sqrt()).convergents()[:5]))
show("AA rational", lambda: list(continued_fraction(AA(-7/3))))
show("slice", lambda: list(continued_fraction([1, 1, 2])[:2]))
show("quotient past the end", lambda: [continued_fraction(1/2).quotient(k) for k in [0, 1, 2, 9]])
show("of a continued fraction", lambda: continued_fraction(continued_fraction(sqrt(2))).convergent(4))
show("round, half to even", lambda: [round(AA(k/2)) for k in [1, 3, 5, -1, -3, -5]])
show("round method", lambda: [AA(k/2).round() for k in [1, 3, -1, -3]])
show("round of a surd", lambda: [round(AA(2).sqrt()*k) for k in [1, 2, 3, -5]])
show("RR + AA", lambda: (RR(1) + AA(2).sqrt(), parent(RR(1) + AA(2).sqrt())))
show("AA * RealField(20)", lambda: (AA(2).sqrt()*RealField(20)(2), parent(AA(2).sqrt()*RealField(20)(2))))
show("QQbar - CC", lambda: (QQbar(I) - CC(1), parent(QQbar(I) - CC(1))))
show("RDF / AA", lambda: parent(RDF(1)/AA(2).sqrt()))

# the simplest rational of a literal can round to a neighbour: then the exact value
for v in (1.2345678901234567890123, -1.2345678901234567890123, 1e-20, 1e-21, 1e-23, 1.7e-17, 1e22, 0.333333333333333333333):
    c = continued_fraction(v)
    print(v, c.value(), parent(v)(c.value()) == v)
print([(c.value(), c.value().parent() is QQ) for c in map(continued_fraction, (3, 3.0, 1e22, 7/2, [3], [1, 2], AA(3)))])
