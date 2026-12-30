# Provenance of al.c-predicates

Papers (read for this pack):
- J. R. Shewchuk, *Adaptive Precision Floating-Point Arithmetic and Fast Robust Geometric Predicates*, Discrete &
  Computational Geometry 18 (1997) 305-363, author copy robustr.pdf. Section 2 (Theorems 7, 17, 18, 19) and Appendix A
  (Theorem 24): `src/kernel.rs`; Theorem 13 (`check/theorem13.py`), 4.2 (definitions, expressions 6 to 9: `src/expansion.rs`), 4.3 (error analysis:
  `src/filter.rs`), 5 (caveats).
- T. Bartels, V. Fisikopoulos, M. Weiser, *Fast Floating-Point Filters for Robust Predicates*, arXiv:2208.00497,
  section 3 (error rules, underflow protection, one comparison that also handles overflow and NaN): the idea of
  `src/filter.rs`; rules and constants are derived in SPEC.md section 4.
- L. Kettner, K. Mehlhorn, S. Pion, S. Schirra, C. Yap, *Classroom Examples of Robustness Problems in Geometric
  Computations*, author copy of June 17, 2008, section 3: the grid of neighbours of (0.5, 0.5) with the points
  q = (12, 12), r = (24, 24) and q = (0.50000000000002531, 0.5000000000000171), r = (17.300000000000001, 17.300000000000001)
  (figure 2) in `tests/fixed.txt`. The family "ulpgrid" of `examples/cases.rs` is only modelled on it: it uses the numbers 12,
  24, 17.3 and 0.50000000000002531 in other combinations.

Constants: the filter factors and windows are checked by `check/constants.py`. 2^27+1 is Theorem 17 with p = 53.

Reference program: Shewchuk's `predicates.c` (May 18, 1996; its header places it in the public domain),
https://www.cs.cmu.edu/afs/cs/project/quake/public/code/predicates.c . It was compiled and run by
`check/reference.py`. Of its text only the start of the header comment and a search listing of function names,
`#include` and `#define REAL` lines were seen. Nothing was adapted, and the file is not in the pack.

`tests/fixed.txt` is written by `check/make_fixed.py`: exact Python integers for signs, sums and products, Python floats for
the filter's expressions as SPEC.md section 4 describes them. It never runs the crate.

No black box (Sage, PARI, ...) was asked. Checks use Python integers and fractions only.
