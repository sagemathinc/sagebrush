// the session ring over Q, unnamed: printed by the oldest global holding it, a name beginning with _ too
K<a> := QuadraticField(2);
f := MinimalPolynomial(a); print f;
_local := PolynomialRing(Rationals()); print f;
P := PolynomialRing(Rationals()); print P.1, f;
delete _local; print f;
