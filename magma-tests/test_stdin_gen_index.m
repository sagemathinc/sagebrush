// a generator by a computed index: S.(expr), S.n, S.#X, as Magma's
P<x> := PolynomialRing(Integers()); P.(1);
k := 1; print P.k + 1;
print P.#[1];
K<w> := GF(4); K.(2-1);
j := 1; print K.j^2;
m := "a"; P.m;
P.(3);
P.3;
I := [1]; P.I[1];
L := [[1], [1,2]]; P.#L[1];
function f() return 1; end function; P.f();
F<w> := GF(4); F.(true);
F.(2);
R<y> := PolynomialRing(F); s := "a"; R.s;
N<a> := NumberField(PolynomialRing(Rationals()).1^2 - 2); N.(2);
F.2;
N.2;
K<z> := CyclotomicField(5); K.(2);
