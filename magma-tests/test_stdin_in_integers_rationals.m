// Membership in the integers and the rationals is by value: a constant polynomial, a residue, a finite field's or a
// number field's element; Magma has none between rings that don't meet.
P<x> := PolynomialRing(Rationals());
Z<t> := PolynomialRing(Integers());
G<u> := PolynomialRing(GF(7));
P!1 in Rationals(); P!0 in Rationals(); P!(1/2) in Rationals(); x in Rationals(); P!2 in Integers(); P!(1/2) in Integers(); x in Integers();
Z!3 in Integers(); t in Integers(); G!3 in Integers(); u in Integers(); GF(7)!1 in Integers(); GF(9)!2 in Integers(); GF(9).1 in Integers(); Integers(6)!5 in Integers();
3 in Integers(); 3 in Rationals(); 1/2 in Integers(); 4/2 in Integers(); 1/2 in Rationals();
1.0 in Integers(); -3.0 in Integers(); 1.5 in Integers(); 10.0^40 in Integers(); 0.0 in Integers(); 1.0 in Rationals(); 1.5 in Rationals();
K<a> := NumberField(x^2 - 2); K!1 in Rationals(); a in Rationals(); K!1 in Integers(); K!(1/2) in Integers(); K!(1/2) in Rationals(); a in Integers();
F<w> := FunctionField(Rationals()); F!1 in Rationals(); F!(1/2) in Rationals(); w in Rationals(); F!2 in Integers(); F!(1/2) in Integers(); 1/w in Integers();
P!1 notin Rationals(); x notin Integers(); 1.0 notin Integers(); GF(7)!1 notin Integers();
[c : c in [P!1, x, P!(1/2)] | c in Integers()]; [c : c in [P!1, x, P!(1/2)] | c in Rationals()];
Matrix(Integers(), 1, 1, [2]) in Integers();
Z!3 in Rationals();
t in Rationals();
G!3 in Rationals();
GF(7)!1 in Rationals();
Integers(6)!1 in Rationals();
GF(7)!1 notin Rationals();
true in Integers();
"a" in Integers();
[1] in Integers();
{1} in Rationals();
Integers() in Integers();
