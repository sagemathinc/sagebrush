# Provenance
No program source was read or adapted, apart from this project's own crate `engine/bigint`, which is used as a library. No licence files are needed.

## The method
Enumeration of the vectors of bounded value, coordinate by coordinate from the last, is known under the names of U. Fincke and M. Pohst (Mathematics of Computation 44, 1985) and C. P. Schnorr and M. Euchner (Mathematical Programming 66, 1994). Neither paper was opened. The derivation in SPEC.md, with integers in place of square roots and its proofs, was written for this crate from elementary linear algebra (Sylvester's determinant identity, completing the square, the inequality of Cauchy and Schwarz).

## The tests
- Forms, targets and changes of basis are made by a generator with a fixed seed (splitmix64, S. Vigna, public domain; its three constants).
- Theta series come from formulas: Jacobi's for four squares, 240 sigma_3 for E8 (its theta series is a modular form of weight 4 for the whole modular group, a space of dimension 1), 24 times the sum of the odd divisors for D4.
- No published table and no manual's example was used.
