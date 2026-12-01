// a generator by a computed index: S.(expr), S.n, S.#X, as Magma's
G := Sym(4); G.(1+1);
n := 2; G.n;
G.#[1,2];
G.0;
G.(-1);
m := "a"; G.m;
P<x> := PolynomialRing(Integers()); P.(1);
k := 1; print P.k + 1;
