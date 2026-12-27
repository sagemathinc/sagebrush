// Rewritten from public sources: Magma 2.18's printed answers.
// Matrix(R, A), Matrix(A), ChangeRing(A, R): the ring of a matrix changed; the same of vectors over the integers and the rationals.
A := Matrix(2, 3, [1, 2, 3, 4, 5, 7]); Matrix(GF(5), A); Matrix(Rationals(), A); Matrix(Integers(), A) eq A; Matrix(A); Parent(Matrix(GF(5), A));
B := Matrix(Rationals(), 2, 2, [1/2, 3, 0, 5]); Matrix(GF(7), B); ChangeRing(B, GF(7)); ChangeRing(2*B, Integers()); Parent(ChangeRing(2*B, Integers())); Matrix(B) eq B;
C := Matrix(GF(5), 2, 2, [1, 7, 3, 4]); Matrix(Integers(), C); Matrix(GF(25), C); Matrix(C); Parent(ChangeRing(C, GF(25)));
F<w> := GF(4); D := Matrix(F, 1, 2, [1, 0]); Matrix(GF(2), D); ChangeRing(Matrix(GF(2), D), F);
ChangeRing(A, GF(2)); ChangeRing(ChangeRing(A, GF(2)), Integers()); M := Matrix(1, 1, [10^40 + 7]); Matrix(GF(101), M); Matrix(Rationals(), M)[1, 1];
V := Vector([1, 2, 3]); Matrix(V); Matrix(Rationals(), V); ChangeRing(V, Rationals()); ChangeRing(Vector([1/2, 3]), GF(5)); Matrix(GF(5), V);
// the changed matrix is another one
N := Matrix(A); N[1, 1] := 100; A[1, 1]; N := Matrix(Integers(), A); N[1, 1] := 100; A[1, 1];
// errors
Matrix(Integers(), B);
Matrix(GF(2), B);
Matrix(Rationals(), C);
Matrix(GF(7), C);
Matrix(GF(2), Matrix(F, 1, 1, [w]));
ChangeRing(B, Integers());
ChangeRing(C, Rationals());
ChangeRing(A);
ChangeRing(A, 5);
ChangeRing(Vector([1/2]), Integers());
Matrix(A, 5);
Matrix(5);
