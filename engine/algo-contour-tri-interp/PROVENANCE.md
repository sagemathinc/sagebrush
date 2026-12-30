# Sources

All code was written for this pack. No source code of any other program was opened, permissively licensed or not.
There are no tables of constants. The numbers in tests/numbers/mod.rs are written by check/fixed.py (rational arithmetic and mpmath).

Opened and used:
- J. Kosinka, M. Barton, *Gaussian quadrature for C1 cubic Clough-Tocher macro-triangles*, J. Comput. Appl. Math. 351 (2019) 6-13,
  author copy https://www.cs.rug.nl/~jiri/papers/17KoBa.pdf . Section 2.1 (Bezier triangles), section 2.2 with equations (5), (6)
  (continuity across the inner edges). Used in `interp.rs` (`net`, `value`) and in check/verify.py.
- K. Vlachkova, *Interpolation of scattered data in R3 using minimum Lp-norm networks, 1 < p < infinity*, arXiv:1902.07264. Sections 1
  and 2: Nielson's method, the problem (P_p), of which p = 2 is Nielson's minimum norm network; Theorem 1 (existence and uniqueness). Used in `gradient.rs`.
- J. R. Shewchuk, *Robust Adaptive Floating-Point Geometric Predicates*, Proc. 12th Symp. Computational Geometry (1996),
  https://www.wias-berlin.de/people/si/course/files/Shewchuk96-predicates.pdf . Theorems 2 (TWO-SUM, Knuth), 4 (SPLIT, Dekker),
  5 (TWO-PRODUCT, Veltkamp), and the idea of stages with error bounds. Used in `exact.rs`, and TWO-SUM and TWO-PRODUCT also in `gradient.rs` (`residual_twice`). The bounds in SPEC.md section 7, the
  comparison of pairs and the integer accumulator are our own. His C code was not opened.
- R. Barrett, M. Berry, T. F. Chan, J. Demmel, J. Donato, J. Dongarra, V. Eijkhout, R. Pozo, C. Romine, H. van der Vorst, *Templates for the
  Solution of Linear Systems: Building Blocks for Iterative Methods*, SIAM, https://www.netlib.org/linalg/html_templates/node44.html to node46.html
  (section "Chebyshev Iteration" with "Comparison with other methods" and "Convergence"): that the method needs no inner products but bounds of the
  spectrum. Only this text was read, not its pseudocode or programs. The recurrence in `gradient.rs` is derived and proved in SPEC.md, Proposition 7.
- SciPy documentation, pages of `CloughTocher2DInterpolator`, `LinearNDInterpolator`, `griddata` and `Delaunay.find_simplex`. The last two, and the next item, only for the comparison in MERGE.md.
- MATLAB documentation (R2026b), pages of `scatteredInterpolant`, `griddata`, `pointLocation` and `neighbors` of `triangulation`, https://www.mathworks.com/help/matlab/ .
- entry.json: the rule for the derivative across an edge, and the edge energy.

Named in the entry but **not opened**:
- G. M. Nielson, Math. Comp. 40 (1983) 253-271: the publisher and a second site refused the download (403).
- G. Farin, CAGD 3 (1986) 83-127, and P. Alfeld, CAGD 1 (1984) 169-181: not tried; nothing here rests on them.
- R. J. Renka, A. K. Cline, Rocky Mountain J. Math. 14 (1984) 223-237 (named by SciPy): the server did not deliver the paper.

Our own, proved in SPEC.md: Proposition 1, the formula for r, Theorems 2 to 6, Propositions 7 and 8 (the plain steps that come to rest), the test at every vertex, the frame along the shortest edge, the linear
continuation outside.

Run as black boxes: SciPy 1.18.1 (`Delaunay`, `LinearNDInterpolator`, `CloughTocher2DInterpolator`), NumPy 2.5.1 (`lstsq`), mpmath.
