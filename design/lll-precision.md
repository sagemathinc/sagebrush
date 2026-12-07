# LLL at high precision: design note

The integer-relation corpus (`bench/competition/relations/`) showed that
Sagebrush's LLL keeps pace with fplll up to about 500-digit entries (1.5 to
2.3 times its time), and falls behind as the entries grow: 4.5 times at
1500 digits, 12.6 times at 3750, and about 25 times flatter on 101 values
at 2500 digits. Lattices of about 200 values at 2500 digits don't finish
in 40 minutes, where flatter takes about 2 minutes.

## Target

- **201 x 202 at 2500 digits** (the corpus's P14, P15 and S02): within 3
  times flatter's time on the same machine, under 380 s against its
  123-126 s.
- **P08 to P12 and N04:** within 2 times fplll.
- **No regression** on the 23-problem baseline (`bench/competition/`) or
  the LLL corpus families (knapsack, NTRU, Goldstein-Mayer, uniform).
- **Correctness unchanged:** every result is proved (0.51, 0.99)-reduced by
  the existing checks (intervals, then exact), and the planted relations
  are checked with `check_relations.py`. Heuristics may decide speed, never
  correctness.

## Oracle and harness

- The relations corpus: seeded inputs; fplll, flatter, PARI and Sage
  timings from the same VM; a checker for a basis of the lattice plus the
  planted row or the excluded height.
- `engine/classgroup/examples/lll_bench.rs` in `l2` mode: native times with
  each rung's seconds and the check that proved the result.
- Each round runs the whole table on one spot VM, one core per case, and
  freezes it in `bench/competition/relations/results/`.

## Steps

1. **Profile** P06, P08, N04, P09 and P10: time per rung, the share of the
   exact-Gram rung, row operations against Gram updates against the proof.
2. **A p-bit rung** between double-double and the exact Gram matrix:
   Gram-Schmidt at p of about 1.6 d + 64 bits (L^2's requirement, Nguyen
   and Stehlé 2009, Theorem 2), so the reduction doesn't fall to the
   exact-Gram rung once 106 bits run out.
3. **Gradual feeding** for wide entries: reduce with the large entries
   truncated to their leading bits, then reveal more, applying each
   unimodular transform to the full rows. This is Lehmer-style, after
   Novocin, Stehlé and Villard's lift-and-reduce (2011).
4. **Blocked, recursive reduction** for 150 to 300 dimensions, after Ryan
   and Heninger's paper on flatter (2023), if steps 2 and 3 fall short.
5. **Budgets as for the exact check's own reservation:** admission from the input and fixed limits,
   reservations before allocation, terminal stops, no silent fallback, and
   the limit-sites census.

## Sources

Read: the papers named above. Not read: any implementation (fplll,
flatter, PARI, Sage). Those run only as black-box references.

## Effort prediction (shares)

| share | research | harness | runs | implement | tests | perf | review/CI |
|---|---|---|---|---|---|---|---|
| predicted | 10% | 5% | 10% | 30% | 15% | 10% | 20% |
| actual | | | | | | | |

## As built

### Step 1: the profile (2026-12-06)

Measured natively in release mode with `lll_bench l2`, one core of an
n2-standard-16.

- **The precision hypothesis was wrong.** Every corpus case up to P10
  finishes in rung 0 (f64 scaled by row exponents) and is proved by the
  double-word interval check in milliseconds. No case escalates.
- **`perf` on P09 found a scan, not arithmetic.** `WRow::max_bits` took
  32%: each row operation scanned both rows for their largest entry, to
  size the widening and check the cap. `WRow::sub_mul`, the arithmetic,
  took 22%.
- **WASM was a further 2-4.5 times slower than native,** most of all on
  the widest rows: P10 took 365 s as WASM against 81 s natively.

### First changes

- **Rows keep their largest entry's bits,** updated by `sub_mul` in the
  same pass as the arithmetic.
- **On wasm32, the row operation's 64 x 64 -> 128 products are computed
  inline from four 32 x 32 -> 64 products,** instead of calling the u128
  library routine for every limb.

| case | native before | native after | WASM before | WASM after | fplll | flatter |
|---|---|---|---|---|---|---|
| P08 61 x 1500 | 8.3 s | 6.3 s | 17.6 s | 15.3 s | 3.9 s | 2.3 s |
| P09 77 x 1500 | 17.8 s | 13.4 s | 36.7 s | 31.3 s | 8.7 s | 4.3 s |
| P10 101 x 2500 | 81 s | 62.5 s | 365 s | 161 s | 36.9 s | 14.8 s |

The reduced bases are identical natively. The WASM P10 times are on the build with the exact check's own reservation (before it, P10 was refused), and its result
passes `check_relations.py`.

What remains: natively, 1.7 times fplll and 4.2 times flatter at P10.
`sub_mul` (41%), the reducer loop (19%) and the approximate Gram updates
(11%) are now the profile. Next comes the number of row operations
(steps 3 and 4), not the cost of each.
