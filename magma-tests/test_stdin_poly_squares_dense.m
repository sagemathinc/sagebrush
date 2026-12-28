// Rewritten from public sources: Magma 2.18's printed answers (this output is Magma's own).
// Squares with many terms: whether there is a root, and that it is one; near-squares; minimal polynomials' own rules.
sq := function(f) a, b := IsSquare(f*f); return a and (b eq f or b eq -f); end function;
near := function(f, g) a := IsSquare(f*f + g); return a; end function;
G<g> := PolynomialRing(GF(101));
[sq(G![(i^3 + 7*i + 1) mod 101 : i in [0..n]]) : n in [3, 30, 31, 32, 33, 255, 256, 300, 600]];
[near(G![(i^3 + 7*i + 1) mod 101 : i in [0..n]], g) : n in [3, 30, 31, 32, 33, 255, 256, 300, 600]];
S<s> := PolynomialRing(GF(3));
[sq(S![(i^3 + i^2 + 1) mod 3 : i in [0..n]] + s^(n+1)) : n in [3, 30, 32, 33, 257, 700]];
[near(S![(i^3 + i^2 + 1) mod 3 : i in [0..n]] + s^(n+1), s) : n in [3, 30, 32, 33, 257, 700]];
E<w> := GF(9); H<h> := PolynomialRing(E);
[sq(H![w^(i^2 mod 7) : i in [0..n]]) : n in [3, 20, 33, 90]];
T<y> := PolynomialRing(GF(2));
IsSquare((y^300 + y^7 + 1)^2);
IsSquare(y^300 + y^7 + 1);
Z<z> := PolynomialRing(Integers());
[sq(Z![(i^5 mod 23) - 11 : i in [0..n]] + 2*z^(n+1)) : n in [3, 30, 33, 200]];
[near(Z![(i^5 mod 23) - 11 : i in [0..n]] + 2*z^(n+1), 1) : n in [3, 30, 33, 200]];
Q<x> := PolynomialRing(Rationals());
[sq(Q![((i^5 mod 23) - 11)/(i mod 5 + 1) : i in [0..n]] + 2*x^(n+1)) : n in [3, 30, 33, 200]];
mr := function(X) m := MinimalPolynomial(X); return IsZero(Evaluate(m, X)) and IsDivisibleBy(CharacteristicPolynomial(X), m); end function;
X := Matrix(4, 4, [1, 2, 0, 0, 3, 4, 0, 0, 0, 0, 1, 2, 0, 0, 3, 4]);
mr(X); MinimalPolynomial(X);
X := Matrix(4, 4, [1, 2, 1, 0, 3, 4, 0, 1, 0, 0, 1, 2, 0, 0, 3, 4]);
mr(X); MinimalPolynomial(X) eq CharacteristicPolynomial(X);
Y := Matrix(Rationals(), 4, 4, [1/2, 2, 0, 0, 3, 4, 0, 0, 0, 0, 1/2, 2, 0, 0, 3, 4]);
mr(Y); MinimalPolynomial(Y);
V := Matrix(GF(9), 4, 4, [w, 2, 0, 0, w^3, 1, 0, 0, 0, 0, w, 2, 0, 0, w^3, 1]);
mr(V); MinimalPolynomial(V);
