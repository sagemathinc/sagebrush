// polynomial Gcd, Lcm, factorization and powers as Magma 2.18's (audit B207)
P<x> := PolynomialRing(Integers());
g := GCD([P|]); print g, Parent(g);
g := GCD([x][1..0]); print g, Parent(g);
l := LCM([P|]); print l, Parent(l);
print GCD({P|});
Q<y> := PolynomialRing(Rationals());
g := GCD([Q|]); print g, Parent(g); print LCM([Q|]);
F<t> := PolynomialRing(GF(5));
g := GCD([F|]); print g, Parent(g); print LCM([F|]);
print GCD(x, 1/2);
print LCM(x, 1/2);
print GCD(y, 1/2), GCD(x, 2);
B<w> := PolynomialRing(GF(2));
print GCD(w, true);
// a factorization's universe
Fa, u := Factorization(B!1); print Fa, u; print Universe(Fa);
Fa, u := Factorization(w^2+w); print Universe(Fa);
Fa, u := Factorization(P!1); print Universe(Fa);
Fa := Factorization(x^2-1); print Universe(Fa), Type(Fa);
// a polynomial's exponent: Magma's bound
print (P!1)^(2^30-1), (x-x)^(2^30-1);
print (x-x)^(10^20);
print (P!1)^(2^30);
print (Q!1)^(-2^30);
print (F!0)^(2^30);
print Factorization((x-x)^(10^20));
// Codex review of #2748: ^:= has no bound, negative exponents, chained empty selections, universes compared
f := P!(-1); f ^:= 2^30; print f;
g := F!2; g ^:= 2^30; print g;
print (F!0)^(-2^30);
print (P!1)^(-(2^30-1));
print (x+1)^(-1);
print (F.1+1)^(-1);
print GCD([x][[]][[]]);
print LCM([y][1..0][1..0]);
H<h> := PolynomialRing(GF(25));
U := Universe(Factorization(H!1)); V := Universe(Factorization(F!1)); print U eq V, U eq U;
