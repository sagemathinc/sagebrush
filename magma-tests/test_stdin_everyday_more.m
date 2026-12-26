// Matrices: parts of one, minors and cofactors, a row assigned
A := Matrix(3, 3, [1, 2, 3, 4, 5, 6, 7, 8, 10]);
RowSubmatrix(A, 2, 2); ColumnSubmatrix(A, 2); RowSubmatrixRange(A, 2, 3); ColumnSubmatrixRange(A, 3, 3);
SubmatrixRange(A, 2, 1, 3, 2); Submatrix(A, [3, 1], [2, 2, 1]);
Minor(A, 1, 1), Minor(A, [2, 1], [1, 3]), Cofactor(A, 1, 2);
Cofactors(A); Cofactors(A, 2) eq Cofactors(A); Minors(A, 0); Minors(A, 4);
Minor(A, [1], [1, 2]);
RowSubmatrix(A, 0);
RowSubmatrix(A, 3, 2);
A[1] := 0; A; A[2] := A[1] + A[3]; A;
B := Matrix(GF(7), 2, 2, [1, 2, 3, 4]); B[1] := 3*B[2]; B; Minor(B, 1, 1);
A[2] := 5;
A[4] := A[1];
A[1] := Vector([1, 2]);
// Polynomials
P<x> := PolynomialRing(Integers());
ChebyshevT(5); ChebyshevU(5); HermitePolynomial(5); DicksonFirst(4, 2); DicksonSecond(4, 2);
CyclotomicPolynomial(12); SwinnertonDyerPolynomial(3);
&*[CyclotomicPolynomial(d) : d in Divisors(30)] eq x^30 - 1;
Content(-4*x - 6), PrimitivePart(-4*x - 6); Contpp(4*x + 6); Terms(x^3 + 2*x - 1); Monomials(x^2 + 1);
ChebyshevT(-1);
Q<t> := PolynomialRing(Rationals());
LegendrePolynomial(4); LaguerrePolynomial(3); LaguerrePolynomial(4, -1/3); GegenbauerPolynomial(3, 1/2); BernoulliPolynomial(4);
R<u, v> := PolynomialRing(Integers(), 2);
LeadingMonomial(-3*u*v^2 + u^2); Degree(u*v^2, v), Degree(u*v^2, 1), Degree(R!0, u); Content(6*u*v - 9*v^2);
Degree(u*v, u + v);
// Sequences, sets, strings
S := [3, 1, 2]; T := ["c", "a", "b"]; ParallelSort(~S, ~T); S; T;
S := [1, 2]; ChangeUniverse(~S, GF(3)); Universe(S);
ChangeUniverse([1/2], Integers());
S := [1, 2]; S[4] := 1; IsComplete(S); Isetseq({@ 3, 1 @}), Isetset({@ 3, 1 @}), SetToIndexedSet({1});
[1, 2] subset [3, 2, 1], {1, 4} subset [1], [1] subset {1}, [1, 2] notsubset [1];
[1] subset ["a"];
Join(["a", "b", "c"], ", "); Eltseq("abc");
Regexp("([a-z]+)=([0-9]+)", "abc=12"); Regexp("z", "hello"); Regexp("x(y)?z", "xz"); Regexp("^a.c$", "abc");
ok, m, b := Regexp("l+", "hello"); ok, m, #b;
Regexp("a**", "a");
S := [2..10 by 2]; S[2..4]; Reverse(S); S[[1, 3]]; #S[2..4]; Reverse([1..1]);
Explode(<1, "x">); Explode([* 5 *]);
Explode(<>);
// Groups and rings
Id(Sym(3)), Id(AbelianGroup([2])), Id(Integers()), One(GF(5)); Category([1]); Identity(MatrixRing(GF(5), 2));
A := AbelianGroup([6, 4]); Invariants(A); Exponent(A);
G := sub<Sym(9) | (1, 2, 3, 4), (5, 6), (7, 8, 9)>; Invariants(G); Exponent(G);
[Exponent(Sym(5)), Exponent(Alt(5)), Exponent(DihedralGroup(6)), Exponent(sub<Sym(7) | (1, 2, 3, 4, 5, 6, 7), (2, 3, 5)(4, 7, 6)>)];
Invariants(Sym(3));
