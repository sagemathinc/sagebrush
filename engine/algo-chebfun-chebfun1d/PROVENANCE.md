# Provenance

## Papers and books
| source | read | used for |
|---|---|---|
| J. L. Aurentz, L. N. Trefethen, *Chopping a Chebyshev series*, arXiv 1512.01803 | Sections 1-5, 8.1; the appendix in round 1 only, see below | `chop.rs` and `chop` in `check/chop_noise.py` (Section 4), construction, two-point test, tolerance of pieces |
| Z. Battles, L. N. Trefethen, *An extension of MATLAB to continuous functions and operators*, SIAM J. Sci. Comput. 25 (2004), copy on Trefethen's Oxford page | Section 7, note added in proof, end of Section 5 | roots, max, 1-norm; the note describes Boyd's subdivision |
| R. Pachon, R. Platte, L. N. Trefethen, *Piecewise smooth chebfuns*, Oxford report NA-08/07 | Section 2 | `edge.rs`, splitting and merging in `construct.rs`, written from the printed description |
| L. N. Trefethen, *Approximation Theory and Approximation Practice*, first six chapters (author's page) | Exercise 3.16 | Clenshaw's recurrence |
| A. Townsend, M. Webb, S. Olver, *Fast polynomial transforms based on Toeplitz and Hankel matrices*, arXiv 1604.07486 | formulas (1.2) and (5.1) of the arXiv version | connection coefficients in `convert.rs` |

**Not read, because only behind a paywall:** J. P. Boyd (2002); Chapter 18 of Trefethen's book (colleague matrix); C. W. Clenshaw (1955).
What they would be cited for is proved in SPEC.md 4.1 and 4.2 or taken from the sources above.
Proved or derived here and not taken from a source: the running error bound, the search for roots of even order at the least |p| (`least` in `roots.rs`), certified brackets, the clustering of roots, the
packing of the cosine transform (comments in `dct.rs`), and the plain radix-2 FFT.

## Permissively licensed code
| our function | adapted from | licence |
|---|---|---|
| `eig.rs: hqr` | adapted from LAPACK 3.2 `dlahqr.f` (netlib) | LICENSE-LAPACK.txt |
| `eig.rs: reflector` | adapted from LAPACK 3.2 `dlarfg.f`: beta, tau and the division; written for lengths 2 and 3, without the rescaling loop | LICENSE-LAPACK.txt |
| `eig.rs: two_by_two` | adapted from LAPACK 3.2 `dlanv2.f`: the steps for real eigenvalues; scaled by the sum of the entries, eigenvalues only | LICENSE-LAPACK.txt |
| `eig.rs: balance` | adapted from LAPACK 3.2 `dgebal.f`, scaling loop | LICENSE-LAPACK.txt |
| `eig.rs: colleague` | scaling by sqrt(1/2) adapted from NumPy 2.5.1 `numpy/polynomial/chebyshev.py`, `chebcompanion` | LICENSE-NUMPY.txt |

LICENSE-LAPACK.txt is the file `LICENSE` of lapack-3.2.tgz from netlib.org, unchanged. Up to round 4 it was the text of a later LAPACK (years 1992-2013).
Up to round 3 this file called `dlanv2.f` "read, not adapted" and didn't name `dlarfg.f`; a reviewer compared the code with both files.

**The chopping rule.** In round 1 `standard_chop` and its Python double were adapted from the listing in the appendix of arXiv 1512.01803, whose
licence I couldn't confirm. Both were removed and written again from the text of Section 4; what the text leaves open (range of the line, lowest level)
was decided here and is described in SPEC.md 2. The appendix wasn't opened in round 2, but the author had the round 1 code before them, so this
isn't a rewrite by somebody who never saw it. Still taken from the appendix: five pairs of input and result, used as test values in
`tests/basic.rs`. A second version, written by somebody else from the text of Section 4 and the two choices of SPEC.md 2 before they opened `src/`, gave the same length for 400 series.
Whether this is enough is the decision of whoever merges (MERGE.md). If it isn't, a person who hasn't seen the listing has to write `chop.rs`, and that test goes; the lengths in `tests/fixed.rs` hold the results fixed.

## Constants
The factors 64, 32, 20, 8, 256, 1024 and 128 and the check grid of 257 points in the acceptance test of `construct.rs` and the 1/100 in `chop.rs` are our choices, tried on the functions in
`tests/sweep.rs`, `tests/round2.rs` and `tests/round3.rs`; no source. The factors 16 and 32 at breakpoints and the cap 2^-36 for complex zeros in `roots.rs` are chosen in the same way (`tests/round4.rs`), and so are the distance 1e-3 and the 60 steps
of the search for least |p| (`tests/round5.rs`).
The two test points in `construct.rs` are computed there from the golden ratio by the rule in SPEC.md 2. Up to round 2 there were two 15-digit constants instead; a reviewer recognised
them as those of Chebfun's `sampleTest`. This file had called them arbitrary, and where the first author had them from isn't recorded. They are gone.
The cut -0.012718467 in `roots.rs` is an arbitrary choice without a source. No tables.

## Black boxes asked (never read)
None of Sage, PARI, Magma, GAP, FLINT, R. The check uses mpmath, SymPy (Sturm counts), SciPy (Gauss-Legendre nodes, zeros of J_0) and `numpy.polynomial`.
The integral of J_0 in `check/check.py` is a Gauss-Legendre sum of mpmath values; the closed form with Struve functions, which had no source, is gone.
The coefficients of 1/(1+25x^2) and exp there have no source either; a wrong formula would show as a refusal, because the values of p are checked against f as well.
