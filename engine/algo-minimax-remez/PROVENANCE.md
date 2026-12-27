# Sources

- S.-I. Filip, Y. Nakatsukasa, L. N. Trefethen, B. Beckermann, *Rational minimax approximation via
  adaptive barycentric representations*, SIAM J. Sci. Comput. 40 (2018) A2427-A2455; read as the
  TeX source of arXiv:1705.10132. Used: the rational Remez algorithm (section "The rational Remez
  algorithm"), the symmetric eigenproblem and the sign test (section "Computing the trial
  approximation", its parts on the barycentric basis and on m != n), support points x_1, x_3, ...
  for m = n, starting from lower degrees with references spread by index (section
  "Initialization"), test functions and published errors (section "Numerical results").
- R. Pachon, L. N. Trefethen, *Barycentric-Remez algorithms for best polynomial approximation in the
  chebfun system*, BIT 49 (2009) 721-741; read as the authors' PDF
  people.maths.ox.ac.uk/trefethen/remez_new2.pdf. Used: Theorem 2.2 (de la Vallee Poussin),
  Section 2.2 (choice of the new reference), Section 3.3 (closed formula for h), Section 3.4
  (scaling by the capacity), the value for exp|x| in Section 1. The paper prints a short
  Matlab listing (Figure 3.1); it was seen, not translated.
- The closed errors for x^(m+1) and 1/(x-c), and Bernstein's constant 0.2801694990, are those
  given in entry.json, which cites L. N. Trefethen, *Approximation Theory and Approximation
  Practice* (SIAM 2019). The book itself was not opened. The tests confirm the values numerically.

Derived here (no source read): the one-matrix form of the weighted eigenproblem, the
type-exact form of r with two supports, the choice of supports by pivoted Gram-Schmidt, the
extension of the lower bound to defect d, the insertion of points in gaps (proofs, where something is claimed, are in SPEC.md).

The proof that q has no zero (`variations`, `pole_free` in `src/exact.rs`) is a known method, Descartes' rule of signs after a
Moebius map, with bisection (Vincent, Collins, Akritas). It was written without a source and compared in round 4 with M. Sagraloff,
K. Mehlhorn, *Computing Real Roots of Real Polynomials*, arXiv:1308.4088 (TeX source), section "Descartes' Rule of Signs in
Monomial and in Bernstein Basis". Only the case of no sign variation is used; SPEC.md proves it.

Textbook steps were written first and then compared with these pages:
- double-double sum: AccurateDWPlusDW as printed in F. Stloukal,
  F. Jezequel, *Lord of the Precision, the Two Floats: Double-Word Arithmetic for
  Complex Numbers*, arXiv:2611.08371 (TeX source, section
  "Arithmetic operators on double-word numbers"), which takes them from Joldes,
  Muller, Popescu. No error bound is claimed for our code.
- `two_sum`, `fast_two_sum`, `split`, `small_prod`: the standard error-free transformations TwoSum, FastTwoSum, Veltkamp's
  splitting and Dekker's product. arXiv:2611.08371 (above) names them in its introduction and its section on notation, and
  attributes them to Dekker (1971) and Knuth (1998), which were not opened.
- double-double product `Mul for Dd`: DWTimesDW1, Algorithm 10 in Section 5 of M. Joldes, J.-M. Muller, V. Popescu,
  *Tight and rigorous error bounds for basic building blocks of double-word arithmetic*, ACM TOMS 44 (2017), read as
  hal-01351529v3 (read: Algorithm 8 in Section 4 and the opening of Section 5); they attribute it to Dekker (1971, "mul2"). Both products of the
  low-order term are rounded, and no FMA is used there. (Rounds 1 and 2 named DWTimesDW2 here. That was wrong:
  DWTimesDW2 has an FMA in the low-order term. The code did not change.)
- double-double division `Dd / Dd`: follows DWDivDW2 of arXiv:2611.08371 (above), section "Division of two double-word
  numbers"; its inner product is our `scale` (next entry), not DWTimesFP1. It replaced (round 2) a division with
  three quotients, recorded as derived here. The QD library
  was not opened.
- double-double times double `Dd::scale`: the steps of DWTimesFP2, Algorithm 8 in Section 4 of Joldes, Muller and Popescu
  (above): the exact product 2Prod(xh, y), the rounded product xl y, one rounded sum and one Fast2Sum. The paper says that the QD
  library has this algorithm; that library was not opened.
- double-double square root: x = sqrt(hi) and one Newton correction (a - x^2)/(2x); derived here.
- Gram-Schmidt done twice (`orthonormalize`): the idea that a second pass restores orthogonality is stated in the
  summary of L. Giraud, J. Langou, M. Rozloznik, J. van den Eshof, *Rounding error analysis of the classical Gram-Schmidt
  orthogonalization process*, Numer. Math. 101 (2005), read as the technical report ICL-UT 250 / CERFACS TR-PA-04-77, for the
  classical form. Ours is the modified form; nothing is claimed for it.
- Wikipedia: "Jacobi eigenvalue algorithm", "Clenshaw algorithm", "Golden-section search", "Successive
  parabolic interpolation", "Sturm's theorem" (the last for check/check.py only).

Constants: the 7 sample positions in `src/exchange.rs` are (1 - cos((2i+1) pi/14))/2, i = 0..6; the
golden section constant is (3 - sqrt 5)/2; 134217729 = 2^27 + 1; 1.0463951242053392e298 = 2^990.

Black boxes and tools: SciPy 1.18.1 (`signal.remez`, `optimize.linprog`), NumPy 2.5.1 and mpmath are
called by check/, their source was not read. The fixed numbers in tests/fixed.rs come from check/fixed.py (own code
on mpmath) or are derived in the comments there. No GPL or LGPL program was run or read. No code was
adapted from anywhere, so there is no licence file.
