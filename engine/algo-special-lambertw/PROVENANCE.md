# Provenance

No program source was adapted, and none of Arb, FLINT, mpmath, SciPy or any other implementation of Lambert W was opened.

## Papers read
- C = R. M. Corless, G. H. Gonnet, D. E. G. Hare, D. J. Jeffrey, D. E. Knuth, On the Lambert W function, Adv. Comput. Math. 5 (1996) 329-359, from an authors' copy: Section 3 (derivatives, (3.1) to (3.8)), Section 4 (branches, asymptotics, series at the branch point), Section 5 (numerical analysis).
- J = F. Johansson, Computing the Lambert W function in arbitrary-precision complex interval arithmetic, arXiv:1705.03266: all sections.

## Each part
- `target.rs`, SPEC.md section 3: the branches as defined in C, Section 4. The proof by the curves Im F = const is this pack's own; so are the coordinates log z + 2 pi i k, suggested by C (4.20).
- `step.rs`: backward error as in C (5.2), (5.3) and J, Section 2.1. The differential equation in s, the disc, the third order correction with its remainder and the test of the sheet are own (SPEC.md, section 4).
- `ball.rs`: |W'| = |W/(z (1 + W))|, J, Section 3.4; the bound by |1 + e z| is the idea of J, Theorem 8, with own constants; the other bounds are own. The bound of the change by a root near -1/e (`change_by_root`), the bound of |1 + e z| from the ends (`branch_gap`), and the enclosures of W' (monotone at real ends, mean value with W'') are own (SPEC.md, sections 5 and 6). When an input ball gains bits by the size of z or k: J, Algorithm 2, step 5.
- `trial.rs`: `mu` is C (4.23), (4.24); which sheet takes which sign of the root: C, after (4.25), and J, Section 3.2; the first two terms of C (4.18) as a start; the rest is own, with Newton's method for w + log w.
- `taylor.rs`: own, from E' = E W'.
- `double.rs`: raising the precision until the rounding is certain (Ziv's strategy, named in J, Section 7; Ziv's paper was not opened).
- `elem.rs`: argument reduction, repeated doubling, Machin's formula pi = 16 atan(1/5) - 4 atan(1/239) and log 2 = 2 atanh(1/3): common knowledge, no source used. Machin's formula and log 2 are also what the engine's documentation names; the tests compare with the engine's values. The evaluation of a series with about 2 sqrt(n) long products is a known method; the paper it goes back to was not opened.
- `check/`: interval Newton from the textbook definition, no book opened; the curves are C (4.4), (4.5) and Figure 4; the Taylor coefficients by C (3.3), (3.4). pi by Stoermer's formula, which a test proves in integers.
- No table of constants in `src/`. 0.567143290409783872999968662210 in the tests is from the entry, and is confirmed by the check.
- `tests/common/table.rs` is written by `tools/values.py`: values of mpmath 1.3.0 at 120 digits, used only after w e^w = z and the branch (w + log w = log z + 2 pi i k) are confirmed at that precision, and Taylor coefficients by C (3.3), (3.4). The 30 digits in `a_hundred_thousand_bits` are from `tools/omega.py` in the same way, at 30050 digits. The radii in `widths_over_complex_balls` are this pack's own, to hold them fixed.

The engine's crates `ball` and `bigint` are used as libraries, and their source was read. `trial.rs` uses the engine's pi and logarithm at 160 bits; the proofs use neither.

## Black boxes
SciPy and mpmath (versions in RESULTS.md), only their results and times: `tools/compare.py`, `tools/values.py`, `tools/omega.py`; SciPy 1.18.1 also at the special arguments in MERGE.md. MATLAB: only its public documentation page of `lambertw` (R2026b).
