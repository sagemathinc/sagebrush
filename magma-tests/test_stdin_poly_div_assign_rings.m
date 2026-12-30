// f div:= g and f mod:= g for polynomials of two rings, a number beside one, and one ring
// (origin: Magma 2.18's own output)
R<x> := PolynomialRing(GF(7)); Z<z> := PolynomialRing(Integers()); S<s> := PolynomialRing(GF(49)); Q<q> := PolynomialRing(Rationals());
f := x^2 + 1; f div:= z + 1;
f mod:= z + 1;
f div:= s + 1;
f mod:= q + 1;
f;
h := z^2 + 1; h div:= x + 1;
h mod:= q + 1;
h;
k := q^2 + 1; k mod:= z + 1;
k div:= x + 1;
k;
u := s^2 + 1; u div:= x + 1;
u;
u div:= 3; u, Parent(u);
u mod:= GF(7)!3; u;
f div:= 2/3; f, Parent(f);
f mod:= x + 1; f;
