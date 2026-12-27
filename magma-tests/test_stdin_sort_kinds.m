// Rewritten from public sources: Magma 2.18's printed answers.
// Sort of polynomials, vectors, elements of number fields and finite fields, multisets, and tuples and sequences of these.
P<x> := PolynomialRing(Rationals()); Z<y> := PolynomialRing(Integers());
Sort([x^2, x, x+1, -x, 3*x^2-1, P!0, P!5, P!-7, x^2-x, 2*x, x/2]);
Sort([x^3/2-x, x^3/3, x^3/2-x^2, x^3/2+x^2/7, x^3/2+x^2/6, x^3/2-x/2, -5*x^3, x^3/2-x+1/2, x^3/2-x-1/2, P!(1/2), P!(1/3), P!0, P!-(1/3)]);
Sort([y^2, y, y+1, -y^2, 10*y, 9*y, Z!3, y^3-y, y^3+y, y^3-2*y]);
K<a> := QuadraticField(5); Sort([a, a+1, K!2, -a, a/2, K!-3, a/3, (a+3)/5, (9-a)/4, K!0, K!(-1/2), K!(1/3)]);
C<c> := NumberField(y^3-2); Sort([c, c^2, c^2+c, c^2-c, c^2-1, c^2/2, -c^2, C!7, C!0, c+1, c-1, -c, 5*c, c/3, c^2/3+c, C!-1, C!(1/9), 2*c^2-9*c]);
C<d> := NumberField(y^3-y^2+4*y-7); Sort([d, d^2, d^2+d, d^2-d, d^2/2, -d^2, C!7, C!0, d^3, d+1, -d]);
C<e> := NumberField(2*y^2-3); Sort([e, 2*e, e/2, e+1, -e, C!3, e^2, 1/e]);
C<z> := CyclotomicField(5); Sort([z, z^2, z^3, z^4, z^5, -z, z+1, z^2-z, C!3, C!-3, z^3/2]);
Sort([Vector([3,1]), Vector([1,2]), Vector([1,-2]), Vector([-3,9])]); Sort([Vector(Rationals(),v) : v in [[1/2,3],[1/3,9],[-1/2,0],[1/2,-3],[0,0],[1/2,3/2]]]);
F<w> := GF(9); Sort([w, w^2, F!1, F!0, F!2, w+2, w^5, w^6, w^7]);
F<w> := GF(4); Sort([w^2, w, F!1, F!0]); F<w> := GF(8); Sort([f : f in F]) eq [F|0] cat [w^i : i in [0..6]]; F<w> := GF(25); Sort([f : f in F]) eq [F|0] cat [w^i : i in [0..23]];
F<w> := GF(1024); Sort([w^(37*i) : i in [1..100]]) eq [w^k : k in Sort([37*i mod 1023 : i in [1..100]])]; F<w> := GF(1021^2); Sort([w^100000, w^99999, F!7, w]) eq [w, w^99999, w^100000, F!7], Log(F!7);
// (more than 2^20 elements: by the coefficients)
F<w> := GF(2^21); for f in Sort([w^3, w^2+w, w^20, w^3+1, F!1, w^2, F!0, w^20+w^19]) do f; end for; F<w> := GF(103^3); for f in Sort([w^2, 2*w, w+5, F!100, 50*w, w^2+3, w^2+102*w]) do f; end for;
G<t> := PolynomialRing(GF(5)); Sort([t^2, t, t+1, 4*t, G!3, t^2+4*t, G!0]);
F<w> := GF(9); H<t> := PolynomialRing(F); Sort([t^2, w*t, t+w, H!w, t+1, t, t+w^5]);
Sort([{*1,2*},{*1*},{*2*},{*3*},{*1,1*},{*1,1,1*},{*0*},{*1,3*},{*2,3*},{*1,2,3*},{*2,2*},{*Integers()|*},{*-1*}]);
Sort([{*"b"*},{*"a"*},{*"a","b"*},{*"c"*}]); Sort([{*1/2*},{*1/3*},{*1,1/2*},{*2*}]);
Sort([[x,x^2],[x],[1,x]]); Sort([<x^2,1>,<x,2>,<x,1>]); Sort([[a,1],[a],[K!1,2],[a,-1]]); Sort([<w,2>,<w^2,1>,<w,1>]); Sort([<Vector([1,2]),1>,<Vector([0,2]),1>]);
S := [x^2, x, 1, x+1]; Sort(~S); S; S := [x^2, x, 1, x+1]; Sort(~S, ~p); S; p; S := [w^3, w, 1]; Sort(~S, ~p); S; p; S := [{*2*}, {*1*}]; Sort(~S, ~p); S; p;
S := [a+1, a, 1]; T := ["a+1", "a", "1"]; ParallelSort(~S, ~T); S; T; S := [Vector([2]), Vector([1])]; T := [1, 2]; ParallelSort(~S, ~T); S; T; S := [t^2, t]; T := [2, 1]; ParallelSort(~S, ~T); S; T;
