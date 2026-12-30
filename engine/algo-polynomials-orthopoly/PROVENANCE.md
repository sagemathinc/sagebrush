# Provenance
## Mathematics
- NIST Digital Library of Mathematical Functions (dlmf.nist.gov), chapter 18: Table 18.3.1 (weights, norms, leading coefficients), 18.5.7-18.5.13
  (explicit sums), 18.7 (relations between the families), 18.9.1-18.9.2 and Table 18.9.1 (recurrences), 18.9.5, 18.9.7, 18.9.13 (tests),
  18.9.15-18.9.27 (derivatives). Chapter 15: 15.4.20-15.4.23 (z = 1), 15.8.1 (Pfaff, Euler), 15.9 (polynomials and Jacobi functions as 2F1), 15.10.1 (the
  equation). Chapter 13: 13.2.23 (growth of 1F1), 13.2.39 (Kummer). Chapter 5: 5.11.1 (Stirling, in check/).
- W. Gautschi, Orthogonal Polynomials: Computation and Approximation, Oxford 2004, ch. 1-2: named by the entry for the three-term recurrence as a
  method; the book was not opened, and nothing here depends on it.
- JMP: M. Joldes, J.-M. Muller, V. Popescu, Tight and rigorous error bounds for basic building blocks of double-word arithmetic, ACM Trans. Math. Softw. 44(2),
  2017, article 15res (HAL hal-01351529v3). Opened.
- ORO: T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26(6), 2005, 1955-1988 (the authors' copy at tuhh.de). Opened.
- The double-double steps of rounds 1 and 2 were from memory (the quotient of round 1 followed the QD library's, as a review found; that of round 2 was an own derivation with Dekker's steps). For round 3 they were removed and all of them written
  again, line by line, from the listings of these two papers. The author had seen the old code, so this isn't an independent rewrite. Another author finished round 3 (tests and documents, no change in src/) and wrote round 4.

| Loop or algorithm | Where from |
|---|---|
| `two_sum`, `fast_two_sum` (src/dd.rs) | ORO Algorithms 3.1 (TwoSum) and 1.1 (FastTwoSum; JMP Algorithm 1, Fast2Sum, with two signs turned) |
| `split`, `two_product` | ORO Algorithms 3.2 (Split) and 3.3 (TwoProduct) |
| `Dd::add`, `Dd::sub` | JMP Algorithm 6 (AccurateDWPlusDW); bound 3u^2/(1 - 4u): Theorem 3.1 |
| `Dd::mul` | JMP Algorithm 10 (DWTimesDW1); bound 7u^2: Theorem 5.1 |
| `Dd::times` | JMP Algorithm 7 (DWTimesFP1); bound 1.5u^2 + 4u^3: Theorem 4.1 |
| `Dd::div` | JMP Algorithm 17 (DWDivDW2) with Algorithm 7 at its line 2; bound 15u^2 + 56u^3: Theorem 7.1 |
| Square roots of double-doubles | none; the ball crate's `sqrt` and the hardware's for estimates |
| Three-term recurrences, double-double and complex (src/core.rs `recurrence`, `fast_complex`) | DLMF 18.9.1, 18.9.2, Table 18.9.1; scaling and error estimate: own (SPEC.md, Method) |
| Division-free recurrences in balls (`ball`) | the same equations times k!; own |
| Nested Jacobi sum (`ball`, `Kind::Jac`) | DLMF 18.5.7 in Horner's form; own derivation in its comment |
| Chebyshev by doubling (`cheb_fast`, `cheb_ball`) | the addition formulas of cos and sin, in the comment; own |
| Series of 2F1 and 1F1, tails (src/hyp.rs `series`, `series_dd`) | DLMF 15.2.1, 13.2.2; tail bound: own, at the head of the file |
| Taylor steps towards z = 1 (`inside`, `inside_dd`) | DLMF 15.10.1; recurrence of the terms and bound: own derivation in the comment |
| Recurrence in the degree (`Climb`) | DLMF 18.9.2 at real degrees; growth estimate: own, in the comment |
| Limits: `gamma_limit`, negative degrees, l = 1/2 - M, x = -1 | own derivation in the comments and in SPEC.md, Definitions |
| Limits at infinity (`at_infinity`) | DLMF 15.8.2, 13.7.1, 13.7.2; cases: own, in the comment |
| Gamma function | the ball crate's `lgamma`; shift of negative arguments: DLMF 5.5.1, and the reflection formula 5.5.3 below -20000 |
| Constant factors (`Fac::ball`, `Fac::sure`, `Fac::pole` in src/core.rs; `first_two` in src/real.rs) | products (x)_k, or Gamma(x+k)/Gamma(x) (DLMF 5.2.5); precision raised until 110 bits are right: own, in the comments |
| check/orthocheck.py (rationals, integers and decimals: no double-double step) | explicit sums DLMF 18.5.7-18.5.13; Stirling's series 5.11.1; Newton's interpolation; own code |

- In rounds 1 and 2 the DLMF's equations were cited from general knowledge. The round 1 check review looked up 13.2.23, 13.2.39, 15.4.20-23, 15.8.1, 18.5.7-13, 18.9.1-27 and
  Table 18.3.1 and found them as claimed. For round 3 the author opened 5.5.1, 5.11.1, 13.2.2, 13.7.1, 13.7.2, 15.2.1, 15.4.20, 15.8.2, 15.9.1, 15.9.2, 15.9.5, 15.9.6 and 15.10.1 on
  dlmf.nist.gov and compared them with the code. The tests check each formula by numbers. No text or code was copied.
## Software
- Crates of the frozen engine, by path: sagebrush-ball, sagebrush-bigint, sagebrush-interrupt.
- SciPy 1.18.1 (BSD 3-Clause, Copyright (c) 2001-2002 Enthought, Inc., 2003- SciPy Developers): `scipy/special/_orthogonal.py`: read, not adapted.
  Taken from it: the conventions of `orthopoly1d` (which hn, kn, limits, weight and monic scaling each family uses). No function here follows its steps. The `eval_*` functions were only run.
  The Python side, lib/_packs/polynomials_orthopoly.py, does adapt its argument checks, messages and weight functions (NOTICE.txt).
- Reference values: mpmath 1.3.0 arithmetic and hyp2f1, hyp1f1; Python's fractions and decimal.
- tests/values.txt: written by tools/make_test_values.py, which shares no code with src/: explicit sums (DLMF 18.5.8, 18.5.10, 18.5.12, 18.5.13) in Python's fractions; the series 15.2.1 and 13.2.2 with 15.8.1 and, near
  z = 1, 15.8.4 (opened) in mpmath's arithmetic with its gamma function, not its hyp2f1. tools/factor.py: 18.5.7, 18.5.10 and 18.5.12, differentiated term by term.
- MATLAB: the documentation pages (R2026b) of legendreP, chebyshevT, chebyshevU, jacobiP, gegenbauerC, hermiteH and laguerreL, read through a page
  summariser: arguments and special values. The values in tests/worked.rs are our own (exact fractions, mpmath). MATLAB itself was not available.
- PARI, FLINT, GSL, Octave and R were neither read nor run by the author. (In a review PARI/GP was used as a calculator.)
## Constants
No tables. The numbers in the code are powers of two, limits chosen here (degrees, work), the factor 16 (n+2)^2 of the error estimate (chosen here, tested
in src/core.rs), and in check/orthocheck.py the digits of pi, which its test recomputes by Machin's formula.
