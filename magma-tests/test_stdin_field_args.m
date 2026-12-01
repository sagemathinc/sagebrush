// Number-field intrinsics given an integer or a polynomial: Magma's Bad argument types, at the call's (
P<x> := PolynomialRing(Integers()); f := x^2 + 5;
Q<y> := PolynomialRing(Rationals());
Signature(f);
Signature(5);
IntegralBasis(f);
IntegralBasis(5);
ClassGroup(f);
ClassGroup(5);
UnitGroup(f);
UnitGroup(5);
Regulator(f);
Regulator(5);
UnitRank(f);
UnitRank(5);
MaximalOrder(5);
ClassNumber(f);
Signature(y^2 - 2);
Decomposition(f, 2);
Decomposition(7, 2);
// a polynomial over a finite field; the argument before a parameter; one argument for Decomposition
F<t> := PolynomialRing(GF(5));
Signature(t^2 + 2);
ClassNumber(t^2 + 2);
Decomposition(t^2 + 2, 3);
MaximalOrder(t^2 + 2);
ClassGroup(5 : Bound := 100);
ClassGroup(x^2 + 5 : Bound := 100);
Decomposition(5);
