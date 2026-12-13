// S!x^n is (S!x)^n in Magma 2.18-5: ! binds tighter than ^, and a sign after ! is the operand's.
G := Sym(3);
G!(1, 2)^2;
G!(1, 2, 3)^2;
G!(1, 2, 3)^-1;
G!(1, 2)(2, 3)^2;
K := GF(7);
K!3^2;
K!3^-1;
Type(K!3^2);
K!3^2^2;
-K!3;
K!-3;
K!-3^2;
K!3*2;
K!3 + 1;
Integers()!2^-1;
Rationals()!2^-1;
P<x> := PolynomialRing(Integers());
P!2^3;
Parent(P!2^3);
K!#[1, 2, 3]^2;
2^K!3;
#[1, 2, 3]^2;
#[1, 2, 3]^2^2;
#[1, 2, 3]*2;
-#[1, 2, 3];
y := [1, 2];
#y^2;
2^#[1, 2, 3];
print "end";
// # takes the operand right after it, its ! and @ apply to the cardinality; @'s operand is tight too
Z := Integers(); F := map<Z -> Z | n :-> n+1>;
3 @ F^2;
#[1,2,3] @ F^2;
K := GF(7); #K!3^2;
Integers()!#[1,2,3]^-1;
#[1,2] @ F;
-3 @ F;
3 @ -F;
x := 3 @ F @ F; x;
#{1,2}!3;
#[1,2,3]^2;
GF(7)!-3^2;
// a number, a boolean or a string is no structure for !
"a"!3;
true!3;
(1/2)!3;
7!3;
// a # in #'s operand counts its own operand: the outer # of an integer
Z := Integers(); F := map<Z -> {[1], [1,2,3]} | n :-> [1,2,3]>;
##[1,2,3] @ F;
#(#[1,2,3] @ F);
// the # error at its own #; x @ n of a number at the @
print ##[1,2,3];
3 @ 4;
// a map applied to a number: the error names a map in a map's domain as Map
Z := Integers(); F := map<[1] -> Z | n :-> 0>; G := map<[F,F] -> Z | n :-> 0>;
F @ 4;
G @ 4;
// a map that is a map's domain or codomain is named in full
Z := Integers(); F := map<[1] -> Z | n :-> 0>;
L := map<F -> Z | n :-> 0>;
-L;
K := map<Z -> F | n :-> F>;
-K;
