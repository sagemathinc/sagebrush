# Provenance

All code in this pack was written for it. No source code of any other program was read or adapted.

## Papers, books, notes that were read

- S. Boyd, L. Vandenberghe, *Convex Optimization*, 2004, Section 5.6 (perturbed problem, convexity of
  the optimal value, multipliers as derivatives). https://web.stanford.edu/~boyd/cvxbook/
- G. Sagnol, *Introduction to Linear and Combinatorial Optimization*, lecture slides, chapter 16, Sensitivity Analysis for LPs: 16.1
  (ratio tests for one cost or right-hand side), 16.2 (convexity, concavity, subgradients = dual optima), 16.3 (parametric LP).
  https://www.zib.de/userpage/sagnol/uploads/adm/16_sensi.pdf (the author is taken from the address; the slides read do not name one)
- R. J. Vanderbei, *Linear Programming: Chapter 7, Sensitivity and Parametric Analysis*, lecture slides, 2007 (ranging, parametric
  simplex method). https://vanderbei.princeton.edu/542/lectures/lec7.pdf (dated October 17, 2007)
- B. Istace, G. Derval, B. Miftari, Q. Louveaux, *Analyzing changes in optimal variables in linear programming with uncertain
  parameters*, arXiv 2606.18830: Theorems 1 and 8 (shape of the value function), Theorem 6 (exponentially many pieces, after Murty 1980).
- S. Lahiri, *The Non-Substitution Theorem, Uniqueness of Solution and Convex combinations of basic optimal solutions for linear
  optimization*, arXiv 2408.14150 (uniqueness, after Theorem 1 of Mangasarian 1979). Background only: nothing in
  SPEC.md rests on it.
- D. Davis (scribe C. Hssaine), *ORIE 6300 Mathematical Programming I, Lecture 14*, Cornell, 2016 (Bland's rule with proof).
  https://people.orie.cornell.edu/dsd95/teaching/orie6300/lec14.pdf

- F. Stloukal, F. Jézéquel, *Lord of the Precision, the Two Floats: Double-Word Arithmetic for Complex Numbers*, arXiv 2611.08371 (read as
  text extracted from the PDF): Section 2.2 (TwoSum, FastTwoSum, TwoProd and that they need no underflow), Algorithm 2
  (AccurateDWPlusDW, relative error 3u^2 + O(u^3), after Joldes, Muller, Popescu), Algorithm 4 (DWTimesDW2). In `src/num.rs`: `Dd::add`
  is Algorithm 2; `Dd::mul` is Algorithm 4 with its fused multiply-add replaced by two rounded operations, so the bound
  given there is not claimed; a test compares all operations with exact fractions.
- Y. Hida, X. S. Li, D. H. Bailey, *Library for Double-Double and Quad-Double Arithmetic*, May 8, 2008,
  https://www.davidhbailey.com/dhbpapers/qd.pdf (the paper only, read as extracted text; not the library): Section 2, Algorithms 3 to 6 (Quick-Two-Sum, Two-Sum,
  Split, Two-Prod: `fast_two_sum`, `two_sum`, `two_prod`), Section 3.5 (long division: `Dd::div`).

- D. Bu, *CS711008Z Algorithm Design and Analysis, Lecture 8: An example of cycling in simplex algorithm*, slides, Institute of Computing
  Technology, Chinese Academy of Sciences, slide 4 (read as text extracted from the PDF): the data of the test `beale`, which slide 3 ascribes to
  E. M. L. Beale, 1955. The optimum -1/20 is not from there: the test proves it by an optimal basis in exact arithmetic.
  https://deltadbu.github.io/UCAS_algorithm_course/Lectures/Lec8-simplex-cycling.pdf

## Named in the entry or cited through the above, not read

- J. Nocedal, S. J. Wright, *Numerical Optimization*, Chapter 13; R. J. Vanderbei, *Linear Programming*, 5th ed., Chapter 7 (only
  his slides were read); R. G. Bland, *New finite pivoting rules for the simplex method*, Math. Oper. Res. 2 (1977) 103-107.

## Without a source

- The proof of Bland's rule for the dual method with two-sided bounds (SPEC.md, P3, sides), the uniqueness test by one face step (P6), and
  the exception to the 100 percent rule (P7) are our own derivations; SPEC.md has the proofs.
- The LU (elimination in the order of Markowitz counts with threshold pivoting) and the product form of the inverse are standard
  methods, written without a source at hand. The same holds for the scales and thresholds, which are our own choices, set by the tests.
- `Rat::add` and `Rat::mul` take the common divisors out before they multiply, and `signed` in `src/core.rs` mixes an index with two odd-looking
  constants. The first is the usual schoolbook scheme, written without a source at hand; the constants only have to be irregular, no property of them is used.
- The numbers in `tests/fixed.txt` are written by `check/fixed.py`, from the list of all bases, in fractions; the textbook case is that of
  the entry, and the first of the curves cut at a breakpoint and inputs A and B of `a_tie_that_gives_a_wrong_price_is_marked`
  were found by trying to break the pack. The other fixed numbers in `tests/fixed.rs` and in the unit tests are worked out by hand, as said there.

## Black boxes

- SciPy 1.18.1: `linprog` (marginals), `linear_sum_assignment`, and the HiGHS solver inside it (`_highspy`: run, basis, ranging).
  Only called, and its public docstrings read.

## Documentation read for MERGE.md

Only the public pages, no code: SciPy 1.18.1, docstring of `linprog`; MathWorks, Optimization Toolbox, pages `linprog`, *Lagrange Multiplier Structures* and
`SensitivityAnalysis` (https://www.mathworks.com/help/optim/ug/linprog.html, .../lagrange-multiplier-structures.html, .../optim.linprog.sensitivityanalysis.html);
R package lpSolve, pages `lp` and `lp.object` (https://search.r-project.org/CRAN/refmans/lpSolve/html/lp.html, .../lp.object.html). Nothing in the pack is computed or taken from them.

## Dependencies

- `base/engine/bigint` (frozen engine crate: big integers and rationals) and std. Nothing else.
