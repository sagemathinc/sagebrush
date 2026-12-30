# Sources

Read (sections used):
- J. R. Shewchuk, "Adaptive Precision Floating-Point Arithmetic and Fast Robust Geometric Predicates", Discrete Comput. Geom. 18 (1997) 305-363,
  report CMU-CS-96-140R: section 2 (Theorems 6, 7, 13, 17-19: TWO-SUM, FAST-EXPANSION-SUM, SPLIT, TWO-PRODUCT, SCALE-EXPANSION; zero
  elimination), section 4 (filters). And "Robust Adaptive Floating-Point Geometric Predicates", SoCG 1996. The algorithms were written from
  the paper, not from its C code; the filters' coefficients are derived in `src/space.rs`, not taken over.
- The four papers on double-word arithmetic: see "Double-word arithmetic" below.
- O. Devillers, S. Pion, M. Teillaud, "Walking in a Triangulation", IJFCS 13 (2002) 181-199, inria-00102194: sections 1 and 5.
- N. Amenta, S. Choi, G. Rote, "Incremental Constructions con BRIO", SoCG 2003: section 2 (order), Theorem 4 (cost).
- H. Edelsbrunner, E. P. Muecke, "Simulation of Simplicity", arXiv math/9410209: the abstract and the idea of infinitesimals of decreasing order; the rule used here
  perturbs the lifts only, and its properties are proved in SPEC.md.
- G. M. Nielson, "A Method for Interpolating Scattered Data Based Upon a Minimum Norm Network", Math. Comp. 40 (1983) 253-271: section 2
  (Theorem 2.1, equations (2.4), Corollary 2.2).
- L. Liang, D. Hale, "A stable and fast implementation of natural neighbor interpolation", CWP-657 (2010): areas from edge contributions
  (equation 4), and the instability near edges.
- T. Bobach, G. Umlauf, "Natural Neighbor Interpolation and Order of Continuity" (2006): sections 3.1-3.6 (definitions, properties).
- T. Bobach, G. Farin, D. Hansford, G. Umlauf, "Natural neighbor extrapolation using ghost points", CAD 41 (2009): section 1.
- SciPy 1.18.1 (BSD 3-clause, `LICENSE-SCIPY.txt`), source distribution from PyPI:
  - `element` in `src/cubic.rs`: adapted from scipy/interpolate/_interpnd.pyx, 1.18.1 (`_clough_tocher_2d_single`): the Bernstein-Bezier coefficients; the terms multiplied by g are regrouped.
  - `Interp::directions` in `src/cubic.rs`: adapted from the same function: the choice of the direction across a side; the formula for g is a rearrangement derived in the code.
  - `Interp::gradients` and `solve` in `src/cubic.rs`: adapted from scipy/interpolate/_interpnd.pyx, 1.18.1 (`_estimate_gradients_2d_global`): the Gauss-Seidel scheme and its stopping
    rule, changed for data flatter than 1 (SPEC.md, section 6). The frames, the arithmetic, the residual test and the refinement are not from there.
  - `rescale`, in `data` in `src/lib.rs`: adapted from scipy/interpolate/_interpnd.pyx, 1.18.1 (`NDInterpolatorBase.__init__`): the mean as offset, the range as scale, 1 for a range of 0. The error for a range that overflows is not from there.
  - `SCIPY_TOL` in `src/lib.rs`: adapted from the same file (`_do_evaluate`): its value, 100 times DBL_EPSILON.
  - Read, not adapted: scipy/interpolate/_ndgriddata.py: which methods and options `griddata` has. The Qhull wrapper was not read.
- MathWorks' pages for `scatteredInterpolant` and `griddata` (R2026b): coincident points, NaN values, extrapolation methods.

Known by title only, not available to me; nothing here rests on having read them:
- R. Sibson, "A brief description of natural neighbour interpolation" (1981) and "A vector identity for the Dirichlet tessellation" (1980): the
  definition used is that of Bobach and Umlauf's section 3.6.
- P. Alfeld, "A trivariate Clough-Tocher scheme for tetrahedral data", CAGD 1 (1984); G. Farin, "Triangular Bernstein-Bezier patches", CAGD
  3 (1986); R. J. Renka, A. K. Cline (1984): cited by SciPy for the element and the gradients. The checker's version of the element comes from
  its defining conditions as SciPy's comments state them.
- O. Devillers, M. Teillaud, "Perturbations for Delaunay and weighted Delaunay 3D Triangulations" (2011): the same kind of perturbation.
- H. Edelsbrunner, "An acyclicity theorem for cell complexes in d dimension" (1990); A. Bowyer, D. F. Watson (1981).

Textbook algorithms written from their definitions: schoolbook products (`src/big.rs`), k-d tree, Morton order, merge sort, best-first search, weighted
Gram-Schmidt orthogonalization and iterative refinement (`src/cubic.rs`). The bound for the error of the gradients, the search at the hull and the scores for
distant nearest queries were derived for this pack; the derivations are in SPEC.md and next to the code.
Rounds 2 to 5 answer two reviews each; their reports and the small inputs in them were read, and some of these inputs are now tests.
Constants: those of `src/dd.rs` (see below), 2^64 over the golden ratio (computed: floor(2^64 (sqrt 5 - 1)/2)).

Black boxes: SciPy 1.18.1 with NumPy 2.5.1 (and through it Qhull): `tools/compare_scipy.py`, `tools/probe_scipy.py`, `tools/rim_exact.py`, `tools/stress.py --scipy`, `tools/fixed.py`.
The numbers in `tests/fixed_values/mod.rs` are written by `tools/fixed.py` (NumPy, mpmath; SciPy only to compare).

## Double-word arithmetic (`src/dd.rs`)
`dd.rs` (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18) is written from the papers: error-free transformations from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi
10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition, multiplication and division from Joldes, Muller, Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic",
2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as proved there and in Muller, Rideau, "Formalization of double-word arithmetic, and comments on [that paper]", 2022, doi 10.1145/3484514;
square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate calculation of Euclidean norms using double-word arithmetic", 2023, doi 10.1145/3568672 (Algorithm 8).
Added by us, with derivations: scaling near the ends of the range, the division and square root without a fused multiply-add, and an integer square root for builds without `std`. No library source was read. Joldes, Muller and
Popescu note that the QD library also has the algorithms numbered 4, 6 and 10 in their paper.

**What was here before.** Up to round 4 this pack had its own double-double type (`Dd` in `src/exp.rs`: sum, product, quotient, square root, and the error-free sums and products). Its first version was written from memory, before any of these papers had been read, and its author
can't say where that memory came from. All of it has been removed; the file above, written independently of it, takes its place. No file of the QD library, nor its manual, was opened for this pack. What is left in `src/exp.rs` are Shewchuk's expansions, on the sums and products
of `dd.rs`. Other code here on double-word numbers: `exp::apart` (a - b by `Dw::from_sum`), `scaled` in `src/cubic.rs` (both parts times a power of two, then `Dw::from_sum`), and sums of products made of the operations of `dd.rs`.

**The bounds used here, against those of `dd.rs`** (u = 2^-53, relative; u^2 = 1.2e-32):

| used in | assumed | `dd.rs` | |
|---|---|---|---|
| `src/natural.rs`, R, for each sum, product, quotient | 2^-100 = 64 u^2 | 3 u^2 / (1 - 4 u), 5 u^2, 9.8 u^2 | enough |
| `src/cubic.rs`, 1e-29, for E.x / l | 811 u^2 of the largest product in E.x | two products, a sum, a quotient (by a double: 3 u^2), and l from two products, a sum and a root: below 40 u^2 | enough |
| the same, for a term (E.x / l) (t / l) (w / l) and its place in the sum | 811 u^2 of the sizes of the terms | below 60 u^2, and 3 u^2 for each later term | enough for vertices with up to 250 edges; for more it relies on the errors not all having one sign |
| `space::distance` | no bound claimed | - | see below |

The former type had the same sum, product and root, and a quotient with a bound of 14 u^2; no constant had to grow. The filters of the predicates (`src/space.rs`) are in plain doubles and don't depend on any of this.

**Its conditions on the range.**
- *Expansions.* They need the exact product, for which `dd.rs` asks e_a + e_b >= -970. That is sufficient, not necessary. Let a and b be multiples of 2^i and 2^j with i + j >= -1074. Every product of parts and every difference in Algorithm 3.3 is then a multiple of 2^(i+j) with at most 53 bits, so it is a double, and
  nothing is lost; in Algorithm 3.5 the error a b - RN(a b) is such a number, and is returned exactly. In `Space` the coordinates are multiples of 2^-264 below 2^240 in the plane, where the determinants have degree 4, and of 2^-210 below 2^185 in space, degree 5: all products are multiples of 2^-1056 or 2^-1050. They stay
  below 2^980, so that the split is in its range (2^996). Other coordinates go to the integers. Tested with operands down to that limit, with both forms of the product.
- *`natural.rs`.* A product or quotient that underflows is off by at most a few 2^-1074 and what a low part of that size does; TINY = 1e-300 = 2^-997 is added each time. Below 2^-968 a quotient can have a low part that isn't at most half an ulp of the high part, off by 2^-1074. In a later operation that counts like an error of the operand of 2^-1074,
  and the operand carries at least TINY as its error already, multiplied on as it should. If a result overflows, its error is infinite or not a number, and the query goes to the exact computation. `the_error_bounds_hold_near_the_ends_of_the_range` compares chains of operations with exact values.
- *`cubic.rs`.* The operands start as exact differences. Lengths used are at least 1e-270, 1 / l at most 2^897, their weighted sums below 2^930, and quotients by them are rescaled inside `dd.rs`. E, d, n and the terms of the residual are scaled to sizes near 1 before products are taken that matter relative to their own size; where E.x is much smaller,
  the error is counted relative to the products and not to E.x. Numbers that are scaled down go through `Dw::from_sum`, so that they are double-word numbers also if a part has become subnormal. Values below 1e-290 after scaling, which could lose digits, make `converged` false.
- *`space::distance`* sorts cells that admit a query outside the hull. Squares of cross products can fall below 2^-969 there: with coordinates of size 2^-211 or more only for distances below 2^-62 of that size. The error is then at most the root of 2^-1070 over the length, about 2^-324, which is nothing in that comparison.
  Against exact values, 60000 segments and queries with exponents from -305 to 210: error below 1e-15 of the distance, or, when the query is nearly on the segment, below 1.2e-16 of the size.
- The square root's argument is a sum of squares, or a quotient of two, and never negative.

## Spread
When `converged` may be true (SPEC.md, section 6), derived for this pack. Notation of SPEC.md: l an edge's length, J_i the exact step of equation i, s_i the largest slope at p_i, N(x)^2 = sum over i and the edges E at p_i of (x_i.E / l)^2 / l,
m the number of terms in that sum (twice the number of edges), R the longest over the shortest edge, u = 2^-53.

*What one edge gets from the bound in the mean.* The test gives |J_i.E / l| <= 4 tol s_i for every term, so N(J)^2 <= 16 tol^2 sum s_i^2 / l <= 16 tol^2 s_max^2 m / l_min. One term of N(e)^2 is at most the sum: |e_i.E / l| <= sqrt(l) N(e), and with
N(e) <= 2 N(J) (SPEC.md): **|e_i.E / l| <= 8 tol s_max sqrt(m l / l_min) <= 8 tol s_max sqrt(m R)**.
*The limit R <= 1e26* (`SPREAD`). A tolerance is at least 1e-14, and m >= 6 (a triangle). At R = 1e26 the bound is at least 8e-14 * 1e13 * sqrt 6 = 2 times s_max. A computed slope of size s_max along the longest edge could then be all error, for every tolerance a caller can ask for. So
beyond it no `converged` could mean anything for that edge. Below it, a small enough tolerance bounds it for some m; the limit could be put lower for larger tolerances, but the promise is about N(e) and J, which hold there, and sets with R up to 3e22 occur in usual units.
The double-double arithmetic gives a limit of the same size. In the test of J the element q01 of the local matrix (below) is a sum in f64 of terms that cancel; its error is up to u sum 4 |o0 o1| / l. As |o0 o1| / l summed is at most sqrt(q0 q1) / 4 (Cauchy), the error of q01 / q1 is up
to u sqrt(q0 / q1), and q0 / q1 can be as large as the number of edges times R: the step across is off by u sqrt(R) = 1e-3 of the step along the shortest edge at R = 1e26, and by all of it from R = 1e32 on.

*The rounding of the local system.* In the frame d (along the shortest edge at p_i) and n, with o0 = E.d / l, o1 = E.n / l, the matrix is q0 = sum 4 o0^2 / l, q1 = sum 4 o1^2 / l, q01 = sum 4 o0 o1 / l, and the sweeps use the factors
c = (o0 / q0 - (q01 / q0) o1 / q1, o1 / q1 - (q01 / q1) o0 / q0) / (l^2 det), det = 1 - q01^2 / (q0 q1). If the short edges at p_i are nearly in one line, only the long ones give q1: q0 is about 4 / l_min, q1 about 4 / l_max.
An error u in the o1 of a short edge then changes o1 / q1 / l^2 by u l_max / l_min relative to the size it should have beside a long edge: the second component of J is wrong by up to 12 u (l_max / l_min) s_i, although each term is right.
In round 4 the f64 test left that out. At 1e6 between the sizes it exceeds a tolerance of 1e-12, at 1e10 one of 1e-9, and `converged` was true with an exact J up to 5e12 times too large (`converged_beside_short_edges_in_one_line` in `src/cubic.rs`: 203 of 1329 sets that counted as converged).
Now each factor has a bound for its error (`vague`). With h0, h1 the errors of o0, o1 (1e-15 of the frame vector's size if o was computed in f64, as |E.x| <= |E| |x|, five roundings with those of E and l; else 1e-15 |o| for rounding a double-double and 1e-29 of the frame
vector's size for the cancellation in it): dq0 = sum 4 (2 |o0| + h0) h0 / l, dq1 likewise, dq01 = sum 4 (|o0| h1 + (|o1| + h1) h0) / l, plus u for each term summed. Writing a = o0 / (l q0), b = o1 / (l q1), r0 = q01 / q0, r1 = q01 / q1, w0 = dq0 / q0, w1 = dq1 / q1, to first order:
da = h0 / (l q0) + |a| w0, db = h1 / (l q1) + |b| w1, dr0 = dq01 / q0 + |r0| w0, dr1 = dq01 / q1 + |r1| w1, and the error of (a - r0 b) / (det l) is at most (da + dr0 (|b| + db) + |r0| db) / (det l), that of the other with a and b exchanged. The code takes 3 / l for 1 / (det l): det > 1/2 is required, and w0, w1 < 1/100,
which leaves a factor of 1.5 for det's own error and the second order. Otherwise the factor counts as unknown. The f64 test adds |t| times this to its error, t the term of the edge; if it then fails, the test in double-double decides. That one uses the matrix only to
divide the finished sums, so that the matrix's error counts relative to J; it refuses if that is more than 1/10, or if det <= 1/2.
*The frame in f64* (`FAT` = 1e24). For edges far from one line, d and n are doubles, and columns that should be orthogonal have q01 of up to u q0. det = 1 - q01^2 / (q0 q1) is then off from 1 by u^2 q0 / q1, about u^2 l_max / l_min: 1e-8 at 1e24, 1 at 1e32. Beyond 1e24 the frame is computed in double-double.
*Another error found on the way*: in the double-double test the largest slope s_i was taken from 6 df - 4 E.g_i - 2 E.g_j, divided twice by l, in place of E.g_i, through a name used twice. For edges shorter than 1 (after scaling) it could make s_i too large, and the test too weak.

## Long division (`Big::div`)
`Big::div` is Knuth's Algorithm D: D. E. Knuth, The Art of Computer Programming (TAOCP), vol. 2, Seminumerical Algorithms, 3rd ed. (1998), section 4.3.1. The book was not at hand; the steps were written from general knowledge, and this shows that they are right. Digits
to the base B = 2^32. Shift u and v so that the top digit v1 of v has its top bit set; v2 is the next one. In each step the current part of u is below B v, so the digit wanted, q = floor(u / v), is below B. Let U3 be the top three digits of
u, and start with Q = floor(top two digits of u / v1), R the remainder.
- Q >= q, as v is at least v1 followed by zeros. While Q >= B, or Q v2 > B R + (third digit), that is Q (v1 B + v2) > U3, Q is too large (Q v > u), and the loop takes 1 from Q and adds v1 to R. It may stop when R >= B, as then
  Q v2 < B^2 <= B R; at that point Q < B: at the start Q <= B + 1, and Q = B + 1 leaves R < B after one step.
- After it Q (v1 B + v2) <= U3, so Q v < Q (v1 B + v2 + 1) B^(n-2) <= u + Q B^(n-2) < u + v. So Q <= q + 1: after multiplying and subtracting, a negative result means that Q was 1 too large, and adding v once repairs it.
The other operations are sums, differences, products digit by digit, and shifts. `arithmetic` in `src/big.rs` tests all of them against i128, and the division also by (q d + r) / d = q with long operands.

## SciPy's notice
The full text is in `LICENSE-SCIPY.txt`.
