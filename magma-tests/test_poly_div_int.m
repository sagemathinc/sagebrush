// A polynomial over the integers div and mod an integer: each coefficient by itself, the quotient its floor, the
// remainder with the sign of the divisor.  Rewritten from public sources: Magma 2.18's printed
// answers; the floor and its mod are those of D. E. Knuth, The Art of Computer Programming 1, 1.2.4.
P<x> := PolynomialRing(Integers());
f := 5*x^3 - 7*x^2 + 6*x - 1;
for b in [1, -1, 2, -2, 3, -3, 5, -5, 7, -7, 100, -100, 10^20, -10^20] do
    print b, "|", f div b, "|", f mod b, "|", f eq b*(f div b) + (f mod b);
end for;
g := 3*x + 7;
print g div 2, g mod 2, g div -2, g mod -2;
print -g div 2, -g mod 2, -g div -2, -g mod -2;
print "zero:", P!0 div 5, P!0 mod -5, (2*x^2 + 1) div 3, (6*x^2 + 3) mod -3;
print "constants:", P!7 div 2, P!-7 div 2, P!7 mod -2, P!-7 mod 2, Type(P!7 div 2), Type(P!7 mod 2);
h := 10^30*x^2 - 10^29*x + 1;
print h div 2^64; print h mod 2^64; print h div -2^64; print h mod -2^64;
print "degrees fall:", (x^5 + 4) div 2, (4*x^5 + x) mod 4;
g div 0;
