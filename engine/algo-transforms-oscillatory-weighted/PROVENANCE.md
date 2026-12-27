# Provenance

## Adapted
| our function | from | licence |
|---|---|---|
| `src/rules.rs`: `gk15w`, `chebyshev`, `Oscillatory::apply`, `trig_moments` (start values and the recurrence), `cauchy`, `algebraic_moments`, `Algebraic` | QUADPACK `dqk15w.f`, `dqcheb.f`, `dqc25f.f`, `dqc25c.f`, `dqc25s.f`, `dqmomo.f` (netlib.org/quadpack); order of operations from `scipy/integrate/__quadpack.c`, SciPy 1.18.1 (the same names) | public domain; BSD-3-Clause, LICENSE-SCIPY.txt |
| `src/adapt.rs`: `qawo`, `bisect` with `qawc` and `qaws` | `dqawoe.f`, `dqawce.f`, `dqawse.f`; `__quadpack.c` | the same |
| `src/adapt.rs`: `push`, `reorder` (`dqpsrt`), `within`, `final_error`, `sums`, and the repaired sums in the loop of `qawo` | our pack quad.adaptive-gk, `src/adapt.rs`, which adapted them from the same sources | the same |
| `src/fourier.rs`: `qawf` | `dqawfe.f`; `__quadpack.c` (`dqawfe`) | the same |
| `check/quadpack_moments.rs` (used by check/undone.py only) | `dqc25f.f`; `__quadpack.c` (`dqc25f`) | the same |
| the integrands f0o, f1o, f2o, f0f, f0c, f1c, f0s, f1s with their exact values and allowed codes in tests/behaviour.rs, and integrands 16 to 24 of tests/integrands/mod.rs and check/functions.py | SLATEC's quick checks, netlib.org/slatec/chk: `cdqawo.f`, `cdqawf.f`, `cdqawc.f`, `cdqaws.f`, `df0c.f`, `df0f.f`, `df0o.f`, `df0ws.f`, `df1c.f`, `df1f.f`, `df1o.f`, `df1ws.f`, `df2o.f` | public domain |

The epsilon algorithm (`dqelg`) and QAGI are called in the pack quad.adaptive-gk, not copied.

QUADPACK is by R. Piessens, E. de Doncker-Kapenga, C. W. Ueberhuber, D. K. Kahaner. The Fortran files were fetched from netlib.org on Dec 25, 2026; `__quadpack.c` and `_quadpack_py.py` are from SciPy's source archive on PyPI (scipy-1.18.1.tar.gz, sha256 52c4b7422442aba924d03ad4019852b08a92e64ea187b933135687bfe2747307).

Our own: `Angle`; where the system for the moments starts and that it needs no pivoting and no end value (forwards up to the phase, then a tridiagonal system: Dominguez, below, for other moments); the tail of the series at large phases; the logarithm near a pole and where to cut there; large exponents and the peak of the weight (`Algebraic::new`, `hides_peak`, `inner`, `blur`), powers that over- or underflow, the rounding errors near -1; `settle`; the first cycle in pieces (`first_cycle`), `scan`, the sum of cycles and the shifted table, when an extrapolated value is believed (`alternate`, `rising`, `spread`), all of src/fade.rs; errors, cancelling.

## Constants
- `XGK`, `WGK`, `WG` (15 Kronrod points) and `X` (cos(k pi/24)): `dqk15w.f`, `dqcheb.f`. check/rules.py makes the nodes, weights and cosines from their definitions, and check/certificate.py compares the results.
- 200, 3/2, 50, 100, 1000, 1e-5, 0.99, 10, 20, 5, 6, 0.01, 1.1, 0.9 and the 24 of the recurrence's right side: the files above.
- Ours: omega < 1 and the first length 1 (`first_cycle`), `CUTS`, `PLACES`, `AHEAD`, `FAR`, `CALM`, `LEAST`, a third of the cycles and three times their spread, twice the size (`rising`), 1e-6 and 1e-3 (`alternate`), 2^-10 (`CANCELLED` in src/fourier.rs), `ORDER`, `SHORTER`, `KEPT` (src/fade.rs), 64 (`Algebraic::apply`), 1024 (`LARGE_PHASE`), 2^-44 (`RESOLVED`), 0.875, 100 (`LARGE_EXPONENT`), 32 (`PEAK_PIECE`) and 8 widths (`hides_peak`), 2^-40 and 4 eps (`CANCELLED`), 2^-10 and 4 (`shift`), 2^60, 2^50, 25 equations. They were chosen by experiments; none is claimed to be the best.

## Read
- V. Dominguez, I. G. Graham, T. Kim, Filon-Clenshaw-Curtis rules for highly-oscillatory integrals with algebraic singularities and stationary points, arXiv 1207.2283, sections 1 to 2.2: rule (2.2)-(2.4), errors in Theorems 2.1, 2.5, 2.6.
- V. Dominguez, Filon-Clenshaw-Curtis rules for a class of highly-oscillatory integrals with logarithmic singularities, arXiv 1305.1365 (read as ar5iv's HTML): section 3, Algorithms II and III (the recurrence forwards for degrees below k, from there on a tridiagonal system, after J. Oliver, Numer. Math. 9), and Theorem 4.5 on their stability.
- NIST Digital Library of Mathematical Functions, 10.54.2: the integral of P_n(x) e^(izx) is 2 i^n j_n(z) (check/rules.py); 8.17.5 (the incomplete beta function of whole parameters as a finite sum: `fade`); 5.12.1, the beta integral: mean and variance of the density proportional to t^p (1-t)^q follow from it by raising p (the width of the weight's peak in src/rules.rs, and the values in check/known.py).
- `scipy/integrate/_quadpack_py.py`, SciPy 1.18.1: which routine `weight=` calls. Read, not adapted.
- For MERGE.md, documentation only: MathWorks, pages `quadgk` and `integral` (R2026b); R, package stats, page `integrate`. No R program was run.
- Our own `lib/scipy/_quadpack.py`, `lib/scipy/integrate.py`; the pack quad.adaptive-gk.

## Named, not opened
- R. Piessens et al., QUADPACK, Springer 1983, chapters 2.2, 2.3 and 3: no free copy was found. The tests use SLATEC's integrals and closed forms instead of the book's tables.
- R. Piessens, M. Branders, Computation of oscillating integrals, J. Comput. Appl. Math. 1 (1975): the publisher's server refuses our program (error 403). The method is known here through the comments and code of `dqc25f.f`.

## Black boxes
`scipy.integrate.quad` of SciPy 1.18.1 and the compiled routines under it (all fields of their output; the source was read as said above), mpmath (reference values in 60 digits), SciPy's `spherical_jn` (a scan for singular phases).
