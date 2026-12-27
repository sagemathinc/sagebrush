// What meets a polynomial over a finite field, and what comes out.  Rewritten from public sources:
// Magma 2.18's printed answers; division as in D. E. Knuth, The Art of Computer Programming 2, 4.6.1.
F := GF(7); R<x> := PolynomialRing(F); Z<z> := PolynomialRing(Integers()); Q<q> := PolynomialRing(Rationals());
f := 3*x^4 + 2*x + 1; g := 2*x^2 + x + 5;
print "same ring:", f + g, "|", f - g, "|", g - f, "|", f*g, "|", f div g, "|", f mod g, "|", f/g;
print "divides:", f eq (f div g)*g + (f mod g), Degree(f mod g) lt Degree(g), g div f, g mod f;
for c in [3, -2, 7, 10^20] do print "integer:", c, "|", f + c, "|", c - f, "|", f - c, "|", c*f, "|", c div f, "|", c mod f; end for;
print "divided by one:", f/3, Type(f/3), f div 3, f mod 3, f div -1, 3/g, Type(3/g);
print "rational:", f + 1/2, "|", 1/2 - f, "|", f*(2/3), "|", f/(3/5), "|", f div (1/2), "|", (1/2) mod f, "|", f + 7/2;
print "field:", f + F!3, "|", F!3 - f, "|", f*F!3, "|", f/F!3, "|", f div F!3;
print "Z[z]:", f + z, "|", z^2 - f, "|", f*(8*z), "|", f div (z + 3), "|", f mod (z + 3), "|", Parent(z + f) eq R;
print "Q[q]:", f + q/2, "|", f mod (q^2 + 1/3), "|", q*f;
print "by value, only f/c:", f/(GF(7, 3)!2), f/(Integers(21)!5), f/(QuadraticField(5)!(1/2));
r := f; r +:= 5; r -:= x^3; r *:= 2*x; r /:= 3; r +:= z; print "in place:", r;
r := 5; r +:= f; r *:= 1/2; r /:= R!3; print r; r := R!2; r /:= 3; print r, Type(r);
print "powers:", f^0, f^1, f^2, f^7, (R!0)^0, (R!0)^5, (3*x^2)^1000, (R!3)^(2^30 - 1), Degree(f^50);
r := R!3; r ^:= -1; print r; r := R!3; r ^:= -8; print r; r := x + 1; r ^:= 3; print r;
K<a> := GF(9); S<y> := PolynomialRing(K); h := a*y^3 + y^2 + a^3; k := a^2*y + 1;
print "GF(9):", h + k, "|", h - k, "|", k - h, "|", h*k, "|", h div k, "|", h mod k, "|", h eq (h div k)*k + (h mod k);
print h + a, "|", a - h, "|", h*GF(3)!2, "|", h/a, "|", h div a, "|", h/2, "|", h + 1/2, "|", h/(GF(81)!a), "|", h/(Integers(12)!5);
print h + z, "|", h mod (z + 1), "|", h*(q + 1/2), "|", h^3, "|", (a*y)^100, "|", h^2;
r := h; r /:= a; r *:= y; r -:= a^5; print r; r := S!a; r ^:= -3; print r;
L<b> := GF(81); T<t> := PolynomialRing(L); m := b*t^2 + 1;
print "a subfield:", m + a, "|", m*a, "|", m/a, "|", a - m, "|", m div a;
print "its polynomials:", m + y, "|", y*m, "|", m mod (a*y + 1), "|", Parent(y + m) eq T;
p := PolynomialRing(GF(3)).1; print "the prime field's:", h + p^2, "|", h div (p + 1), "|", Parent(p + h) eq S;
B<w> := PolynomialRing(GF(2)); print w - 1, (w + 1)^8, (w^5 + w + 1) div (w^2 + 1), (w^5 + w + 1) mod (w^2 + 1), w + 3, 2*w;
u := (x^12000 + x + 2)^3; print "long:", Degree(u), Coefficient(u, 12002), Coefficient(u, 24001), Degree(u div f), (u div f)*f + (u mod f) eq u;
f + 1/7;
