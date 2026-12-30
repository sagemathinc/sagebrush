# Provenance

All Rust and Python in this pack was written for it. No library source was read (SciPy was run, not read), no code was adapted, so no licence file is needed.

## Formulas and theorems, with where they were read
| Source | Used for |
|---|---|
| M. Abramowitz, I. A. Stegun (eds.), Handbook of Mathematical Functions, ch. 21 (A. N. Lowan, Spheroidal Wave Functions), page images: 21.6.1-21.6.4 (equations), 21.7.1-21.7.3 (expansion, recurrence), 21.7.13, 21.7.14 (Flammer's scaling), 21.9.1, 21.9.4, 21.9.5 (radial functions) | definitions, `coef.rs`, `eval.rs` |
| The same, tables 21.1 to 21.4, pages 760, 761, 767-769, "from C. Flammer, Spheroidal wave functions, Stanford Univ. Press, 1957" | `tests/published.rs`, `check/flammer.py` |
| NIST Digital Library of Mathematical Functions: 10.21.3, 10.51.2, 10.54.2, 14.10.3, 18.9.19, 18.14.4, 30.2.1, 30.3.4, 30.4, 30.11.7 | bounds, recurrences, Wronskian, order of the eigenvalues |
| R. Adelman, N. A. Gumerov, R. Duraiswami, Software for computing the spheroidal wave functions using arbitrary precision arithmetic, arXiv 1408.0074 | read for the formulas of R2 and the Wronskian; nothing taken over. Its program was not looked at |
| A. J. Menezes, P. C. van Oorschot, S. A. Vanstone, Handbook of Applied Cryptography, ch. 14, algorithm 14.20 | long division in `num.rs` |

The local series of R2 (prolate: about x = 1 with a logarithm; oblate: Taylor about 0.8 with the norm for the rounding errors), the change of coefficients to e_r, and all bounds for what is cut off were derived here; SPEC.md has the proofs. The series for sin, cos, atanh and Machin's formula are elementary; `src/tables.rs` (pi, ln 2) is written by `tools/constants.py`, and a unit test compares it with the engine's values.

## Named in the task but not read
- C. Flammer, Spheroidal Wave Functions (1957): the book was not at hand, only its tables as reprinted in Abramowitz and Stegun.
- A. L. Van Buren, J. E. Boisvert, Quart. Appl. Math. 60 (2002): no full text at hand; not used. Of A. L. Van Buren, arXiv 1708.07929, only the abstract was read.
- S. Zhang, J. Jin, Computation of Special Functions (1996), ch. 15: not opened.

## Numbers in tests/
- `tests/reference.txt`: written by `check/make_table.py` with `check/reference.py` (mpmath, 40 digits: shooting and integration of the differential equation; no Legendre or Bessel function, no code of `src/`).
- `tests/published.rs`: the printed tables above, and two values of `check/reference.py`.
- `tests/edges.rs`: closed forms for c = 0; subnormal slopes at x = 1: radial from the leading term for c -> 0 with fractions (`tools/slopes.py`, derived there), angular from `check/reference.py`; the tie at x = 5e-324 from S'(0) = P_4^1'(0) (A&S 21.7.14); the three numbers for x = 1e300 and the largest double are from R1 ~ cos(cx - (n+1) pi/2)/(cx), as computed by `check/asymptotic.py`. The characteristic values for n or c above 1000 are from `check/reference.py` (shooting); the other checks there are P_n(0), the Wronskian, and the first terms of DLMF 30.9.1 and 30.9.4 for large c.

## Read for form only
SPEC.md, RESULTS.md and PROVENANCE.md of the pack `spf.legendre`.
Engine crates used: `sagebrush-ball`, `sagebrush-bigint`.
