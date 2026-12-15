// expected output written by hand for the maximal order proof gate
P<x> := PolynomialRing(Integers());
K := NumberField(x^2-2*(2^89-1)^2);
Regulator(K);
Regulator(QuadraticField(-23)) eq 1;
