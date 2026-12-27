# Sources

Read in full or in the sections named:
- B. Fornberg, "Generation of finite difference formulas on arbitrarily spaced grids", Math. Comp. 51 (1988) 699-706: sections 2 to 4, Tables 1 and 2. Read in the Internet Archive's
  copy of the PDF at ams.org (ams.org itself answered with a browser check).
- B. Fornberg, "Calculation of weights in finite difference formulas", SIAM Review 40 (1998) 685-691 (author's copy at colorado.edu): the subroutine `weights`. `examples/bench.rs` has that recursion, written from it, to compare with.
- J. N. Lyness, C. B. Moler, "Numerical differentiation of analytic functions", SIAM J. Numer. Anal. 4 (1967) 202-210: sections 2 (Cauchy integral by the trapezoidal rule) and 5 (rounding error e G(r)/r^n).
- J. J. More, S. M. Wild, "Estimating computational noise", SIAM J. Sci. Comput. 33 (2011) 1292-1314, preprint ANL/MCS-P1721-0210 at optimization-online.org: sections 2 and 3, Table 3.1. Their code was not looked at.
- T. Ogita, S. M. Rump, S. Oishi, "Accurate sum and dot product", SIAM J. Sci. Comput. 26 (2005) 1955-1988, doi 10.1137/030601818: Algorithm 5.3 (Dot2) and Proposition 5.5, for `dot2` in `src/bounded.rs`.
- J.-M. Muller, slides "Error bounds that are certain, sharp... and whose proof is trustable" (CSNC 2023, perso.ens-lyon.fr): read for an earlier version of the double-word sum.
- B. Sadiq, D. Viswanath, "Finite difference weights, spectral differentiation, and superconvergence", arXiv:1102.3203: sections 1 and 2 (products of binomials instead of Fornberg's recursion).

## Double-word arithmetic
`src/shared/dd.rs` is this sprint's shared file, included unedited (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18). As its authors ask, what they say of it:

> `dd.rs` (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18) is written from the papers: error-free transformations
> from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi
> 10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition,
> multiplication and division from Joldes, Muller, Popescu, "Tight and
> rigorous error bounds for basic building blocks of double-word arithmetic",
> 2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as
> proved there and in Muller, Rideau, "Formalization of double-word arithmetic,
> and comments on [that paper]", 2022, doi 10.1145/3484514;
> square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate
> calculation of Euclidean norms using double-word arithmetic", 2023, doi
> 10.1145/3568672 (Algorithm 8).
> Added by us, with derivations: scaling near the ends of the range, the
> division and square root without a fused multiply-add, and an integer square
> root for builds without `std`. No library source was read. Joldes, Muller and
> Popescu note that the QD library also has the algorithms numbered 4, 6 and 10
> in their paper.

`src/bounded.rs` (a number with a bound of its error) is this pack's own, on top of that file; its bounds are derived in SPEC.md, section 1. It was written anew for this version.
Up to the version before, the pack had double-word steps of its own (`src/bd.rs`), written partly from memory: two_sum, fast_two_sum, two_prod, the product and the division; the sum followed AccurateDWPlusDW in Muller's slides. They are gone, none of their steps was carried over, and no file or manual of the QD library was ever opened.
What remains of that file is `src/float.rs`: powers of 2, exponents and neighbours of doubles by their bits. For the record, the sources that match the old steps, looked up afterwards: O. Moller, BIT 5 (1965), and D. E. Knuth, The Art of Computer Programming, vol. 2, section 4.2.2, Theorem B, (48), for the sum of two;
T. J. Dekker, Numer. Math. 18 (1971) 224-242, (4.4), (4.7), (6.1)-(6.4), and Veltkamp's product, given there on p. 234.
`check/` shares none of this: it has its own integers.

## Known algorithms, with their source
- `src/complex.rs`, division: R. L. Smith, "Algorithm 116: Complex division", Comm. ACM 5(8) (1962) 435. The original wasn't seen; the formula is quoted in M. Baudin, R. L. Smith, "A robust complex division in Scilab", arXiv:1210.4539, section 2.4, (6). Looked up after the code was written.
- `derivative`, extrapolation of central differences to h = 0 with the error estimated from neighbours in the table: **the origin is C. J. F. Ridders, "Accurate computation of F'(x) and F'(x)F''(x)", Adv. Eng. Software 4 (1982) 75-76. Not read** (only the abstract is open), and no code after it was seen. What the pack does is derived here:
  1. If f is analytic around x, O(h)/h = (f(x+h) - f(x-h))/(2h) = sum_(i>=0) f^(2i+1)(x)/(2i+1)! h^(2i) by Taylor's series, a power series in t = h^2, and so is E(h)/h^2 = ((f(x+h) + f(x-h))/2 - f(x))/h^2 = sum_(i>=0) f^(2i+2)(x)/(2i+2)! t^i.
  2. Let p_q be the polynomial of degree q - 1 in t through q values at t_1 > ... > t_q. Its coefficient of t^p is sum_i w_i g(t_i), with the w_i of SPEC.md, section 1 (weights at 0 for the p-th derivative, divided by p!). For g(t) = sum c_i t^i the powers i < q are reproduced exactly, so the error is sum_(i>=q) c_i sum_l w_l t_l^i,
     and with t_l = t_1 4^(1-l), for each halving of h all t_l^i shrink by 4^-i and the weights grow by 4^p. So the entry A_iq (q nodes, the last one the i-th) has an error of the order t^(q-p), and the leading part of it falls by 4^(q-p) from A_(i-1)q to A_iq.
  3. Hence, as long as that leading part rules, A_(i,q-1) - A_iq is nearly the error of A_(i,q-1), which is larger than that of A_iq, and A_(i-1,q) - A_iq is nearly 4^(q-p) - 1 >= 3 times the error of A_iq. The largest of the differences to the three neighbours is therefore above the truncation error of A_iq: that is the estimate. The noise is added as sum |w| noise, since each value's error enters linearly.
     It is an estimate, for nobody says that the leading part rules; the tests of SPEC.md, section 2, are there for the cases in which it doesn't.
  4. One-sided differences: the same in t = h, with ratios 2 instead of 4, where the argument is weaker; hence the larger factors.
  There is no safety factor or stopping rule taken from elsewhere: a search on the first day showed a summary which mentioned that Ceres Solver's numeric_diff.h stops when the error grows, and the variant in Numerical Recipes. No code of either was seen, and neither rule is used.
- Later searches showed titles of FLINT documentation pages and of GCC patches. None was opened.

## Adapted from SciPy (BSD 3-clause, full text in LICENSE-SCIPY.txt)
Rewritten in Rust, following the steps of these files:
- `scipy_derivative` (`src/scipy.rs`: nodes, their reuse from step to step, order and step rule, the weights' two sets of nodes, error estimate, stopping tests, defaults in `ScipyOptions`, codes in `ScipyStatus`): adapted from `scipy/differentiate/_differentiate.py`, SciPy 1.18.1. Changed: the weights come from
  `fd_weights`, the status `StepLost` is new, vector outputs are done one by one.
- `scipy_derivative`, the order of the tests in the loop and the counting of `nit` and `nfev`: adapted from `scipy/_lib/_elementwise_iterative_method.py`, SciPy 1.18.1.
- `lib/_packs/approx_taylor_diff.py`, `derivative`, `jacobian`, `hessian`: SciPy's checks, messages, order of steps and results from the same two files, rewritten for NumPy alone; the weights, the test of roundings and the status -5 are new there.
Nothing else in the pack follows SciPy's code; `derivative`, `jacobian` and `hessian` are this pack's own.

Known by title, abstract or from the papers above only; nothing here rests on having read them:
- W. Squire, G. Trapp, "Using complex variables to estimate derivatives of real functions", SIAM Review 40 (1998) 110-112 (abstract). The formula follows from Taylor's series in one line.

Documentation only, seen as excerpts of web pages by a search (no source file was opened), for the comparison of first steps in SPEC.md, section 2: numdifftools (numdifftools.readthedocs.io), statsmodels (statsmodels.org, the page of `tools.numdiff`), Math.NET Numerics (numerics.mathdotnet.com),
FiniteDiff.jl (docs.sciml.ai/FiniteDiff). None of their rules is used.

This pack's own: the constant of the steps (`tools/step_constant.py`), the check of a result at other points, the treatment of coarse functions and of coarse parts, the roughness test at unequal distances and the use of real values in `complex_step`, the noise of the argument (derived in SPEC.md, section 2, from backward stability), the height of a staircase's steps and the search for the first jump (SPEC.md, section 2), the Hermite weights by products, the error bounds, the tests for fit and slope, the constants in `src/line.rs` (chosen by experiment, RESULTS.md section 2).

Black boxes: SciPy 1.18.1 with NumPy 2.5.1 (`tests/data/scipy.txt` by `tools/make_scipy.py`; `tools/compare_scipy.py`, `sweep_scipy.py`, `time_scipy.py`), mpmath 1.3.0 (`tests/data/real.txt`, `complex.txt` by
`tools/reference.py`). `tests/data/fixed.txt` is by `tools/fixed.py`: exact fractions (Python's `fractions`) and, for its lines `scipy`, SciPy as a black box; `tests/data/recorded.txt` by this pack itself. There are no tables of constants in `src/`: the extrapolation weights are computed when first used. numdifftools was not run, nor its source read. The constants in `src/` that aren't tolerances: STEP, found by `tools/step_constant.py`; PLACES (the six points of the check, from 0.008 to 0.755 of the step, both signs: 1/p, 1/p^2 and 1 - 0.68233 with the real roots p = 1.32472 of x^3 = x + 1 and 0.68233 of x^3 = 1 - x, and the powers 4, 7, 10 of (sqrt 5 - 1)/2; irrational, so that no period fits them all);
FAR (about 14, 24, 44, 97, 11000: how far out the noise is measured again) and SPOTS (the points of the roughness test in `complex_step`), this pack's own choice, by hand, of unequal distances; LONGER and LONGEST (2 and 12: how many longer steps are looked at for jumps) and the 12 points further out in `beyond`, chosen by hand and by the runs of RESULTS.md, 2h.
