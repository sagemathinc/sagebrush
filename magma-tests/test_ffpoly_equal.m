// Equality of a polynomial over a finite field with other polynomials and numbers, and what goes into its ring.
// The .out is Magma's own output.
R<x> := PolynomialRing(GF(7)); Z<z> := PolynomialRing(Integers()); Q<q> := PolynomialRing(Rationals());
print x eq z, z eq x, x eq 8*z + 7, x eq z + 1, x ne z, R!0 eq 7*z, R!0 eq Z!0, R!3 eq Z!10;
print x eq q, q eq x, x + 4 eq q + 1/2, x ne q, x eq 1/2, R!4 eq 1/2, x eq 1;
print x cmpeq z, x cmpne z, x cmpeq q, q cmpne x, x cmpeq q/7;
S<y> := PolynomialRing(GF(9)); p := PolynomialRing(GF(3)).1;
print y eq z, y eq q, p eq y, y eq p, y^2 eq p, y ne p, y cmpeq p;
F<a> := GF(4); K<b> := GF(16); P<w> := PolynomialRing(K);
print P!a, P!(a + 1), P!(GF(256)!b), P!(1/3), P!a eq b^5, P!b^5 eq a, a eq P!b^5, w eq a, P!1 eq GF(2)!1;
print P!PolynomialRing(F).1, P!z, P!q, P!(3*z^2 + 2*z), Parent(P!z) eq P, PolynomialRing(F).1 eq w;
print a in P, GF(2)!1 in P, b in P, w in P, R!(8*z^2 + 7), R!(q/2);
