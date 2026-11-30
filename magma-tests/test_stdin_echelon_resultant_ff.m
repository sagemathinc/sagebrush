// EchelonForm's transformation T, T * M = E, over Z, Q and GF(p)
E, T := EchelonForm(Matrix(Integers(),1,1,[-2])); print E; print T;
E, T := EchelonForm(Matrix(Rationals(),1,1,[2])); print E; print T;
E, T := EchelonForm(Matrix(GF(5),1,1,[2])); print E; print T;
M := Matrix(Integers(),2,2,[2,4,6,8]);
E, T := EchelonForm(M); print E; print T; print T*M eq E;
A := Matrix(Rationals(),2,3,[0,2,1,1,1,1]);
E, T := EchelonForm(A); print E; print T; print T*A eq E;
Z := Matrix(Integers(),2,3,[0,2,1,1,1,1]);
E, T := EchelonForm(Z); print E; print T; print Type(T), Parent(T);
F := Matrix(GF(5),2,3,[0,2,1,1,1,1]);
E, T := EchelonForm(F); print E; print T; print Type(E), Type(T);
// the echelon form alone, rows dependent
print EchelonForm(Matrix(GF(7),3,2,[1,2,2,4,3,6]));
print EchelonForm(Matrix(Rationals(),2,2,[1,2,2,4]));
// Resultant over a finite field: an element of the field
P<t> := PolynomialRing(GF(5));
r := Resultant(t, t+1); print r, Type(r), Parent(r);
print Resultant(t^2+1, t^2+3), Resultant(t^3+2*t+1, 3*t^2+4), Resultant(t^2+1, t^2+1);
print Resultant(t^2+1, 2), Resultant(3, t^3+t), Resultant(P!0, t), Resultant(P!2, P!3);
print Resultant(2*t^4+t+3, 4*t^3+2*t^2+1), Resultant(4*t^3+2*t^2+1, 2*t^4+t+3);
G<u> := PolynomialRing(GF(7));
print Resultant(u^5+3*u+1, u^4+6*u^2+2);
print Resultant(t, GF(5)!2);
// the transformation discarded: never refused
A := Matrix(Rationals(),2,2,[1,2,2,4]); E, _ := EchelonForm(A); print E;
// a subfield's element, embedded
G<a> := GF(4); H<b> := GF(16); P<x> := PolynomialRing(H); print Resultant(x, a), Resultant(a, x^2+1);
// a scalar of a field with no embedding: Magma's Bad argument types
P<x> := PolynomialRing(GF(5));
Resultant(x,GF(7)!2);
Resultant(GF(7)!2,x);
