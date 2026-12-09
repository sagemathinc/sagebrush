// MinimalPolynomial of a number field element is in the session's one polynomial ring over Q, printed in its current name
K<z> := CyclotomicField(5);
MinimalPolynomial(z);
P<y> := PolynomialRing(Rationals());
f := MinimalPolynomial(z); f;
print Parent(f) eq P;
_<t> := PolynomialRing(Rationals());
f;
F<a> := NumberField(MinimalPolynomial(z + 1/z));
F;
MinimalPolynomial(a^2);
