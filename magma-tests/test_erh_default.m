// expected output written by hand from Sage 10.10 proof=False
P<x> := PolynomialRing(Integers());
for K in [* QuadraticField(-84), QuadraticField(10), NumberField(x^3-11),
           NumberField(x^4-18*x-1), CyclotomicField(5) *] do
    A := ClassGroup(K : Proof := "Full");
    B := ClassGroup(K : Proof := "Bound");
    C := ClassGroup(K : Proof := true);
    U := UnitGroup(K);
    #A, #B, #C, ClassNumber(K), UnitRank(K), Round(10^13 * Regulator(K));
    A;
    U;
end for;
// Proof := "GRH" is the ERH-backed default, as true and "Full" (see lib/_erh.py)
K := QuadraticField(-23);
Invariants(ClassGroup(K : Proof := "GRH")) eq Invariants(ClassGroup(K));
Invariants(ClassGroup(QuadraticField(-5) : Proof := "GRH"));
