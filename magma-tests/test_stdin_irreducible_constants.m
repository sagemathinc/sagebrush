// expected output written by hand (run.py --regen keeps it): Magma 2.18-5 says false for a prime constant over Z
// IsIrreducible of a constant polynomial: over Z, a prime p or -p is a prime element of Z[x], so irreducible (as
// newer Magma has it); a unit or a composite is not.  Over a field a nonzero constant is a unit: never.
P<x> := PolynomialRing(Integers());
IsIrreducible(P!2);
IsIrreducible(P!-2);
IsIrreducible(P!3);
IsIrreducible(P!-7);
IsIrreducible(P!101);
IsIrreducible(P!1);
IsIrreducible(P!-1);
IsIrreducible(P!4);
IsIrreducible(P!-6);
IsIrreducible(P!9);
IsIrreducible(x^2 + 1);
IsIrreducible(2*x + 2);
Q<y> := PolynomialRing(Rationals());
IsIrreducible(Q!2);
IsIrreducible(Q!-1);
IsIrreducible(Q!(1/3));
F<z> := PolynomialRing(GF(5));
IsIrreducible(F!1);
IsIrreducible(F!2);
IsIrreducible(F!4);
