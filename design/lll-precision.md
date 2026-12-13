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

### Step 3: gradual feeding (2026-12-07)

Integer-relation and knapsack lattices have rows [I | a] (or [a | I]), with
one column far wider than the reduced rows will be: about e / d bits for
e-bit entries on d rows. Reducing them directly does every row operation
on entries as wide as a. Feeding reduces [I | a >> s] with s falling 32
bits at a time. Each stage starts from the previous stage's transform U,
the identity block of its reduced rows, so it reduces [U | U (a >> s)]:
rows already reduced, with 32 new bits of a. The rows handed to the rungs
are [U | U a]: the same lattice whatever the stages did, since U is
unimodular, and reduced and proved there as any other input. So a stage
needs no proof. It runs the rungs below the exact one, and one that runs
out of precision in all of them still leaves a usable U.

- **When it runs:** the shape above, with every entry of the column wider
  than 32 bits a row and 128 bits in all. A zero or narrow entry gives rows
  the stages would only pass over: on an already reduced basis such as
  [I | (0, ..., 0, 2^256)] the stages cost work the rungs don't. And only
  with no work limit set (the default): a limit is set against the direct
  reduction's cost, and feeding can cost a little more on rows it doesn't
  speed up ([I_6 | (2^256, ..., 2^256)]: 920,986 units against 915,994),
  so with a limit the reduction runs as it did without feeding. Below 32 bits a row (80 rows of 216 bits, 60
  rows of 150) the stages cost up to 2.7 times the direct reduction.
- **The step:** 24 to 64 bits are within a few percent of each other on
  101 and 151 rows. On 201 rows, half the stages run out of the rungs'
  precision at 24 to 40 bits, and more at larger steps (64 bits: 602 s on
  P14, 128 bits: 702 s, 402 bits: 745 s, against 485 s at 24 bits).
- **Budgets:** the products U (a >> s) are debited from the work budget
  before they are computed, and their entries are checked against the cap
  before a stage runs. Memory stays within the admission: U moves into a
  stage's rows and back, so only a and a >> s are held beside what the
  rungs hold on that shape, and no stage builds the exact rung's Gram
  matrix, whose term holds them many times over. The allocator-spy test
  has a fed case.

Native, release, one core of an n2-standard-16 each, 10 runs sharing the
machine (so the absolute times are noisy; the quiet-machine P10 is 36.5 s
fed against 62.5 s), every output certified exactly:

| case | direct | fed | ratio |
|---|---|---|---|
| P09 77 x 1500 | 24.7 s | 12.9 s | 0.52 |
| P12 151 x 2500 | 239 s | 103 s | 0.43 |
| N04 24 x 3750 | 6.2 s | 2.1 s | 0.35 |
| N06 197 x 2900 | 1344 s | 457 s | 0.34 |
| S02 201 x 2500 | 1443 s | 538 s | 0.37 |
| P14 201 x 2500 | over 40 min | 483 s | |

What remains on 201 rows: P14 spends 274 s in the stages and 206 s in the
exact rung, because about half the stages, and then the final reduction,
need more than double-double precision. That is step 2, the p-bit rung.
