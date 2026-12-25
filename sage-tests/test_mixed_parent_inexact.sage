# A fraction over ZZ, QQ, a number field or AA and an inexact number or polynomial, in either order: over the
# fractions of the polynomials over the inexact field where the two meet, as in Sage 10.10.
import operator
x = QQ['x'].gen(); z = ZZ['x'].gen(); y = AA['x'].gen(); k = QuadraticField(2)['x'].gen()
def show(f):
    try:
        r = f()
        return "%s | %s" % (r, r.parent())
    except (TypeError, ZeroDivisionError) as e:
        return type(e).__name__
inexact = [RR(3/2), RR(0), RDF(3)/2, CC(1, 2), CDF(1, 2), RealField(20)(1/2), ComplexField(100)(1, 2), float(1.5), complex(1, 2), CC['x'](1), RDF['x'].gen(), CDF['x'].gen() + 1, CC['y'].gen()]
for a in [QQ['x'].fraction_field()(1), x/(x + 2), ZZ['x'].fraction_field()(1), z/(2*z + 1), y/(y + 2), 1/k]:
    for b in inexact:
        for op in [operator.add, operator.sub, operator.mul, operator.truediv]:
            print(a, op.__name__, b, "::", show(lambda: op(a, b)), "||", show(lambda: op(b, a)))
        print(a, "==", b, "::", a == b, b == a, a != b)
