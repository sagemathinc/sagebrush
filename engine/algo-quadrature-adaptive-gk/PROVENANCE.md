# Provenance

## Adapted
| our function | from | licence |
|---|---|---|
| `src/rule.rs`: `gk21`, `gk15i`, `finish` | QUADPACK `dqk21.f`, `dqk15i.f` (netlib.org/quadpack); order of operations from `scipy/integrate/__quadpack.c`, SciPy 1.18.1 (`dqk21`, `dqk15i`) | public domain; BSD-3-Clause, LICENSE-SCIPY.txt |
| `src/epsilon.rs`: `Epsilon::extrapolate` | `dqelg.f`; `__quadpack.c` (`dqelg`) | the same |
| `src/adapt.rs`: `reorder` | `dqpsrt.f`; `__quadpack.c` (`dqpsrt`) | the same |
| `src/adapt.rs`: `run` | `dqagse.f`, `dqagie.f`, `dqagpe.f`; `__quadpack.c` (the same names). That the three share one loop: our own `lib/scipy/integrate.py`, `_qags` | the same |
| `src/lib.rs`: `quad` | which routine is called, points sorted and dropped, ends exchanged: `scipy/integrate/_quadpack_py.py`, SciPy 1.18.1 (`quad`, `_quad`) | BSD-3-Clause |
| integrands `s1`, `s2`, `p1`, `t0` to `t5` in examples/run.rs and check/functions.py, the list `QUICK` in check/families.py | SLATEC's quick checks, netlib.org/slatec/chk: `cdqags.f`, `cdqagi.f`, `cdqagp.f`, `df0s.f` to `df5s.f`, `dt0.f` to `dt5.f`, `df1p.f` to `df4p.f` | public domain |

QUADPACK is by R. Piessens, E. de Doncker-Kapenga, C. W. Ueberhuber, D. K. Kahaner. The Fortran files were fetched from netlib.org on Dec 25, 2026, `__quadpack.c` from SciPy's source archive on PyPI (scipy-1.18.1.tar.gz, sha256 52c4b7422442aba924d03ad4019852b08a92e64ea187b933135687bfe2747307).

The order in which the rules call f is that of `__quadpack.c`; on the whole line x, y, -x, -y for each pair of nodes.

Our own: `quad_rows` (all nodes of a rule at once), `middle`, `half_length`, `sums`, `within`, `final_error` and their use (when a sum is made again, and a new table after NaN), dropped points in `qagp`, the limits of the table, `limit` = 1 in `qagp`, errors, cancelling (SPEC.md, Differences).

check/replay.py runs the same algorithm (so the same QUADPACK routines are its source) but was written anew from SPEC.md's Method, with other arithmetic; it shares no code with src/, but has the same author.

## Constants
src/table.rs is written by tools/gen_rules.py (mpmath, 80 digits) from the definition: the added nodes are the zeros of the polynomial E of degree n + 1 with integral P_n E x^k = 0 for k = 0 .. n; the weights are the interpolatory ones. The other constants (200, 3/2, 50, 100, 1000, 1e-5, 0.99, 10, 20, 5, 0.375, 1e-4, 50 terms, 0.01, 100) are those of the QUADPACK files above.

## Read
- NIST Digital Library of Mathematical Functions, 3.9(iv): the epsilon algorithm (3.9.11), Table 3.9.1 (used in tests/fixed.rs).
- P. Gonnet, A review of error estimation in adaptive quadrature, arXiv 1003.4629: section 2.4 (QUADPACK's error estimate), 3.4 (de Doncker's use of the epsilon algorithm, (47), (48)), 5.1 (test functions: jumps, kinks), 5.3 (the peak 0.1/(0.01 + (x - p)^2) of Lyness and Kaganove, Waldvogel's floor(e^x)).
- P. Wynn, The epsilon algorithm and operational formulas of numerical analysis, Math. Comp. 15 (1961) 151-158 (ir.cwi.nl/pub/9533): sections 3 and 4.
- The pack spf.gauss-rules, SPEC.md.
- For MERGE.md, documentation only: R, package stats 4.7.0, help page `integrate`; MATLAB R2026b, pages `quadgk` and `integral`. Nothing was run or copied.

## Named, not opened
- R. Piessens et al., QUADPACK, Springer 1983: no free copy was found. Its chapter 4 with the test integrals was not available; the tests are SLATEC's and our own families instead.
- P. Wynn, On a device for computing the e_m(S_n) transformation, MTAC 10 (1956) 91-96: the journal's server refuses our program (error 403). Used through Wynn 1961 and DLMF.

## Black boxes
scipy.integrate.quad of SciPy 1.18.1 (all fields of its output; its source was read as said above), mpmath (reference values).
