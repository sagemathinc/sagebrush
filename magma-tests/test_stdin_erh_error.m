// expected output written by hand for the maximal order proof gate (a probable prime above 2^128, which
// Miller's test does not discharge: lib/_erh.py)
P<x> := PolynomialRing(Integers());
K := NumberField(x^2-2*(2^521-1)^2);
Regulator(K);
Regulator(QuadraticField(-23)) eq 1;
