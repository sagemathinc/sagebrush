# Big integers: output and scratch reuse, and explicit squares (BEAT-SOTA lever 1)

The first lever of the BEAT-SOTA track (William, Dec 7 2026: beat the state of the art with our Rust kernel; the
dashu fork against GMP is the first gap measured). Assigned Dec 8 2026.

## Where it starts

An off-repository comparison (Sagebrush bcddf24f, dashu 36ff7ad5, GMP 6.3.0 called through its documented C ABI as
a black box; median of five single-core batches, eight seeded inputs per size) put Sagebrush at 1.6-4x GMP's time
for add, multiply and square at 1-300 words, 4.95x on a sum of 256 rational products, and 2.23x on a 50x50 Bareiss
determinant. Part of the gap is allocation: the facade and dashu make a fresh big integer for almost every result,
where the reference reuses its destination; an explicit square `&a * &a` reaches dashu's squaring kernel only after
comparing the operands word by word (and not at all at two words). A probe that reused outputs took the rational
workload from 2.97 ms to 0.60 ms.

Comparisons with GMP (an LGPL library) stay off the repository: they are run from the off-repository harness on a
spot VM when we want one, against GMP as a black box, and never from its source. This repository's bench times
Sagebrush alone.

## The contract

- Scope: portable changes (native x86-64 and wasm32), no new kernels: (1) rational and matrix loops write into an
  existing destination and reuse scratch where one exists, through dashu's fused `add_mul_assign` /
  `sub_mul_assign` and exact division; (2) an explicit square reaches the squaring kernel directly.
- Targets (ratios to GMP 6.3.0 on the off-repository harness, same machine): the sum of 256 rational products at
  most 1.5x (from 4.95x); add at 1-32 words in loops that can reuse their destination at most 1.6x; square at 1-2
  words at most 1.9x. (Revised 2026-12-08: the 50x50 Bareiss determinant's target, at most 1.6x from 2.23x, is not
  this lever's. A probe of the fused update with exact division gave about 9% (108.8 to 98.5 ms on the bench's
  matrix): its entries grow to about 78 words, where the time is the multiply and division kernels themselves
  (1.6-1.9x and 2.7-3.7x GMP in the report), the report's levers 3 and 4, not allocation.)
- Correctness: every result identical to today's; the bench checks both workloads against the values the harness
  recorded (where they agreed with GMP), and each grid operation against another way to compute it.
- Resources: nothing refused that is refused today, nothing newly refused; scratch bounded by its operands and
  freed by the end of each call; the engine's work metering and Budget unchanged.
- One concern per pull request, each reviewed in the ENGINE lane, each with before and after numbers.

## The bench

`engine/arith/examples/medium_bench.rs`: add, multiply and square of eight seeded inputs at 1, 2, 4, 8, 16, 32,
64, 128 and 300 words; the sum of 256 rational products (`acc += a * b` on the facade's BigRational); the 50x50
determinant by the engine's `det_bareiss`. Its inputs are the harness's, seed for seed (the same splitmix64 stream
and draw order), so the two line up. Native, and wasm32-wasip1 under Node's WASI; CI's engine-rust job runs it with
`--quick` and puts its table in the job summary, report only.

Baseline, this repository at master 2026-12-08, release profile, one CPU of a shared 4-CPU Xeon @ 2.80 GHz (single
runs, a loaded machine: read as indications), ns per operation:

| words | add | mul | sqr | add (wasm) | mul (wasm) | sqr (wasm) |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 9.1 | 13.2 | 13.3 | 31.1 | 78.3 | 34.7 |
| 2 | 18.7 | 22.9 | 22.5 | 42.4 | 75.5 | 71.0 |
| 4 | 24.0 | 51.3 | 43.5 | 47.3 | 119.2 | 106.0 |
| 8 | 26.7 | 94.8 | 73.3 | 56.9 | 287.1 | 219.0 |
| 16 | 34.0 | 273.4 | 175.6 | 79.4 | 1005.8 | 946.2 |
| 32 | 48.2 | 928.0 | 646.1 | 156.1 | 3593.4 | 3075.4 |
| 64 | 78.0 | 3076.7 | 2218.0 | 244.0 | 11311.9 | 8923.4 |
| 128 | 147.2 | 10130.4 | 6754.9 | 423.4 | 35807.4 | 27476.8 |
| 300 | 327.6 | 38929.5 | 28360.0 | 1145.4 | 212782.9 | 111293.1 |

| workload | native | wasm |
|---|---:|---:|
| sum of 256 rational products | 2.94 ms | 6.17 ms |
| 50x50 Bareiss determinant | 109.5 ms | 355.9 ms |

The native workload times match the harness's own Sagebrush times (2.97 ms and 109.4 ms).

## Where the allocations are (the code as of 2026-12-08)

- `BigInt` and `BigUint` are newtypes over dashu's `IBig` / `UBig`: two words inline, larger values on the heap.
  Every `*` and `*=` builds a fresh product; `+=` and `-=` reuse the left buffer; `&a + &b` copies.
- dashu's fork has `add_mul_assign` / `sub_mul_assign`, accumulating into the destination's buffer (allocating only
  while it is still inline); the facade exposes them, and seven call sites use them, none in a rational or
  Bareiss loop.
- Squares: the facade exposes none; `pow(2)` reaches dashu's `sqr`; `&a * &a` multiplies inline at one word, does
  a general product at two, and from three words compares the operands before squaring.
- Rationals are crates.io `num-rational` over the facade: `&a op &b` clones both operands; add takes an lcm, two
  products and a full reduction; multiply two cross-gcds, four divisions and a reduction.
- `det_bareiss` (and its copies in classgroup, galois and nf) updates each entry with two fresh products, a
  subtraction and a truncating division, though the division is exact.

## Order of work

1. This bench, its checks and its CI report.
2. Explicit squares: a facade `square`, equal operands routed to it, a two-word square.
3. Rational arithmetic: the facade's `rational` module, products and sums of reduced fractions by Knuth's algorithms
   (TAOCP vol. 2, 4.5.1; gcds only with the small common factors, results reduced, cross products accumulated in
   place), then the engine's loops that sum products of rationals moved onto it, each its own pull request.
   num-rational's sum takes an lcm and reduces the whole result, its product reduces twice: the probe measured the
   256-product sum at 2.91 ms with num-rational's operators and 0.89 ms with these.
4. Bareiss: the fused update into a reused buffer and exact division into the destination, in det_bareiss and its
   copies (about 9%).
5. Others the bench shows (dot products over ZZ, `ZMat::mul`), each its own pull request.

## Effort (agent-days)

| share | predicted | actual |
|---|---:|---:|
| research (code paths, dashu's APIs) | 0.4 | 0.3 |
| bench, checks, CI report | 1.0 | 0.3 |
| running benchmarks (native and wasm) | 0.4 | 0.2 (one spot-VM session so far) |
| implementing (2-5) | 1.2 | |
| tests (identity, checks, mutants) | 0.5 | |
| performance rounds | 0.6 | |
| review, CI, integration | 1.2 | |
| total | 5.3 | |
