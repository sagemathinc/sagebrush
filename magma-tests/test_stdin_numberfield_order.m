// NumberField of a maximal order is its field; of a field, the field; of Z, Q.
R<x> := PolynomialRing(Rationals());
K := NumberField(x^2 + 5); M := MaximalOrder(K);
L := NumberField(M); Basis(L); L eq K; L;
Type(L); NumberField(M) eq NumberField(MaximalOrder(K));
K3<a> := NumberField(x^3 - 2); O3 := MaximalOrder(K3);
NumberField(O3); NumberField(O3).1; NumberField(O3) eq K3;
NumberField(Integers(K3)) eq K3;
NumberField(K);
NumberField(Integers());
Q := QuadraticField(5); O := MaximalOrder(Q);
NumberField(O) eq Q;
// The errors: a type with no NumberField, and parameters where none are taken.
NumberField(5);
NumberField(M : Check := false);
NumberField(O : Check := false);
NumberField(K : Check := false);
NumberField(Integers() : Check := false);
NumberField(Q : Check := false);
NumberField(x^2 - 3 : Check := false);
// Any parameter, of any name or value, where none are taken.
NumberField(Integers() : Check := 1);
NumberField(Integers() : Foo := false);
NumberField(M : Foo := false);
NumberField(K : Check := 1);
// Collections, matrices and a polynomial over a finite field.
NumberField([1,2]);
NumberField({1,2});
NumberField([1..2]);
NumberField({x^2+1});
NumberField([]);
NumberField(Matrix(GF(5),1,1,[1]));
NumberField(Matrix(Integers(),1,1,[1]));
P<y> := PolynomialRing(GF(5)); NumberField(y^2+2);
NumberField(5 : Check := false);
NumberField([1,2] : Check := false);
