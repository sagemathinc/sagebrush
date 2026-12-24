// n ^:= -1 stays in n's ring, so it is refused for an integer and inverts a unit polynomial (#2961, #2924); a negative
// power of zero in Magma's words.
P<x> := PolynomialRing(Rationals());
Z<t> := PolynomialRing(Integers());
G<u> := PolynomialRing(GF(7));
n := 2; n ^:= -1; n;
n := 1; n ^:= -1; n;
n := 0; n ^:= -2; n;
n := 2; n ^:= 3; n; n := 0; n ^:= 0; n;
q := 2/1; q ^:= -1; q; q := 3/2; q ^:= -2; q; q := 1.5; q ^:= -1; q;
q := 0/1; q ^:= -1; q;
s := [2, 3]; s[1] ^:= -1; s; s[2] ^:= 2; s;
l := [* 2 *]; l[1] ^:= -1; l;
f := x; f ^:= -1; f;
f := P!2; f ^:= -1; f; Parent(f); f := P!(1/3); f ^:= -2; f;
f := P!0; f ^:= -1; f;
g := Z!1; g ^:= -5; g; g := Z!-1; g ^:= -3; g; g ^:= -2; g;
g := Z!2; g ^:= -1; g;
h := G!3; h ^:= -1; h; h ^:= -2; h;
h := u; h ^:= -1; h;
0^-1;
(0/1)^-3;
0^(-1/2);
0.0^-2;
(GF(7)!0)^-1;
(GF(4)!0)^-1;
2^-1; (-1)^-3; (1/2)^-3; (GF(7)!3)^-1; 0^0; (0/1)^0;
