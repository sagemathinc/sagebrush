// EllipticCurve(f) is y^2 = f, EllipticCurve(f, h) is y^2 + h y = f, for f monic of degree 3
P<x> := PolynomialRing(Rationals());
E := EllipticCurve(x^3 + x); E;
EllipticCurve(x^3 + x, x);
EllipticCurve(x^3 - 2*x^2 + 1/2, x + 1);
aInvariants(EllipticCurve(x^3 - x + 1));
Conductor(EllipticCurve(x^3 - x));
print "END";
