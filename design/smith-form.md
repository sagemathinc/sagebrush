# Smith normal form over ZZ in the engine

## Contract

`A.smith_form()` for an integer matrix A (r x c) returns (D, U, V) with U*A*V == D, U and V unimodular
(determinant +-1), and D diagonal with nonnegative entries d_1 | d_2 | ..., zeros last, equal to
`A.elementary_divisors()`.  These are the shape and conventions of Sage 10.10.  U and V are not unique.
Where Sage's choice can't be reproduced from its documentation, Sagebrush's may differ, and the docstring
says so.

Speed target: within 2x of Sage 10.10 for 100 x 100 random integer matrices (Sage's
`random_matrix(ZZ, 100)`), reported also at 50 and 200 and on the whole benchmark corpus.
`elementary_divisors()` (no transforms) gets faster too.

Steps:
- (a) the benchmark corpus, the Sage reference timings, the independent checker and the harness;
- (b) a correct engine version wired into `smith_form` and `elementary_divisors` (the first PR);
- (c) performance rounds to the target.

## Benchmark (`bench/smith/`)

- `gen.py` writes the seeded corpus. The families are uniform [-100, 100]; small [-2, 2]; singular (rank
  n - 3); wide and tall rectangles; "chain" (P*diag(d)*Q with known divisors and unimodular P, Q); and
  edge cases. Sizes run from 10 to 200.
- `gen_sage.sage` writes Sage's own `random_matrix(ZZ, n)` family.
- `oracle.sage` records Sage's times (min of 3 below n = 100, one run above) and its diagonal.
- `check.py` certifies a result exactly, with python-flint as a benchmark-only dependency. It checks the
  shapes, U*A*V == D, |det U| = |det V| = 1, that D is diagonal, nonnegative, with zeros last and the
  divisibility chain, and that the diagonal equals FLINT's `snf()` and Sage's `elementary_divisors()`.
  `--selftest` corrupts certified results six ways (a D entry; a U row doubled with D; a U row negated
  with D; a column operation applied to V and D; two diagonal entries swapped by a permutation on both
  sides; a missing row). Most corruptions keep U*A*V == D, so each must be refused by its own check.
- `run.py` times Sagebrush on each case in a child process, certifies each output and writes
  `table.md`: per-case times and ratios, the bit sizes of U and V, and geometric means and worst
  ratios per family.

The corpus is regenerated from its seeds; `SHA256SUMS` pins it.

## Algorithm (planned)

1. **The determinant**, multimodular. For a nonsquare or singular A, first a maximal nonsingular
   minor: the rank profile modulo a random prime, checked by the end result.
2. **The Hermite form modulo the determinant** (Domich, Kannan and Trotter): all arithmetic on
   entries reduced modulo d = |det|, then the diagonal is fixed by gcds with d. The row transform U1
   with U1*A = H follows by solving H = U1*A, i.e. U1 = H*A^-1, through p-adic lifting (Dixon); it is
   integral and unimodular because H is the Hermite form of A.
3. **The Smith form of H with transforms**: H is triangular with det H = d and usually only a few
   nontrivial diagonal entries, so the elimination works on a small trailing block. Column and row
   operations are accumulated into V and U2. Then U = U2*U1, and the entries of U and V are
   size-reduced, as Sage's are bounded.
4. **`elementary_divisors`** uses steps 1 and 2 without transforms, then a Smith form of H modulo d.

Sources: the published algorithms of Domich, Kannan and Trotter (Hermite form modulo the
determinant, 1987), Dixon (p-adic linear solving, 1982), Kannan and Bachem (polynomial Smith and
Hermite forms, 1979), and Cohen, *A Course in Computational Algebraic Number Theory*, section 2.4.
Sage is a black box: run as the oracle, its source not read.

## Risks

- Entry growth in U and V: Sage's are about 650 and 1300 bits at n = 100. Size reduction has to keep
  ours comparable, or the time goes to products of large entries.
- Rectangular and singular inputs: the minor choice and the extension of U and V to full unimodular
  matrices.
- wasm: no timers or threads on the production path.

## Effort (predicted, then actual)

| share | predicted | actual |
|---|---:|---:|
| research | 5% | |
| benchmark and harness | 15% | |
| running benchmarks | 10% | |
| implementing | 25% | |
| tests | 10% | |
| performance | 15% | |
| review, CI and integration | 20% | |

Total predicted: about 4 working days, the first PR after about 1.5.

## As built

(Filled in with each step.)
