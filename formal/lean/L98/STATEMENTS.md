# L98: `nmod_poly::gcd_frame_bytes`, the polynomial-gcd frame size formula

Source: `8e1ef22864c9a80256643ece8d41a3753d32910b`. Actual unchanged `engine/arith/src/nmod_poly.rs` lines 1124-1132,
`pub const fn gcd_frame_bytes(la: usize, lb: usize) -> Option<u64>` with `GCD_CUTOFF = 1000` (line 619). Git blob
`7465165320765b774ad08bfffb62bae72dfda8fc`, SHA256 `14a849451aa8c633b1cf80221a9786fda67218557a07febc4396d66c4940b3a6`.
It was extracted from the `sagebrush-arith` crate with `--start-from sagebrush_arith::nmod_poly::gcd_frame_bytes`,
in dev and release. Charon/Aeneas/plain Lake pass in both, and the generated Types/Funs are byte-identical across
profiles. There is no External template. The extraction relies on the pinned backend's `UScalar.cast .U64` (usize
to u64) and `U64.checked_mul` models. `GCD_CUTOFF` is extracted as an irreducible constant `1000#usize`.

Status: proved and independently rebuilt on 2026-12-09. The lead and coordinator accepted the 16 revised headers
following the independent Opus review; see ACCEPTANCE.md. Proofs/Frame.lean proves them and eleven support lemmas.
REQUIRED_THEOREMS.lean preserves the approved headers. SOURCE_CHECK.json records both extraction profiles,
the independent build/axiom audit and the published source hashes.

Let A = la, B = lb, big = max(A, B), small = min(A, B) and C = 1000, read as natural numbers. `U64.max` = 2^64 - 1.
Usize is the backend's symbolic word, 32 or 64 bits, and every statement holds for both. `f ⦃ o => P o ⦄` is the
pinned total-correctness triple: `ok o` with `P o`.

**Overflow semantics, debug versus release.** The usize-to-u64 casts are lossless for both word sizes. The only
arithmetic is two `checked_mul`s, which report overflow as `None`, never by a panic or wrap, independent of
`overflow-checks`. Debug and release are therefore identical on every input, and the two profiles' generated Lean is
byte-identical. With 64-bit usize, refusal (`None`) is reachable: small = 0 with big > (2^64-1)/8, or small > C with
big > (2^64-1)/320. With 32-bit usize it is unreachable (statement 12). Statements 13-16 pin the exact 64-bit
boundaries. Each asserts that such usize values exist, so it cannot hold vacuously, and gives the result for every
pair with those values.

## Statements (Lean names in `namespace L98`; the generated function is `L98.nmod_poly.gcd_frame_bytes`)

1. **`gcd_frame_bytes_ok`: totality.** For EVERY pair of usize lengths the function returns `ok o`; it never panics
   and never diverges.
2. **`gcd_frame_bytes_zero`: zero length.** When small = 0 the result is the checked 8·big: `some` with exactly
   8·big if it fits u64, else `none`. (This is a numeric formula only. The source comment reads it as the size of the
   other operand's monic associate, a new vector; that claim about the polynomial output is not proved here.)
3. **`gcd_frame_bytes_small`: Euclid branch with both lengths nonzero.** When 0 < small ≤ C the result is exactly
   `some (8·small)`, which always fits.
4. **`gcd_frame_bytes_large`: half-gcd branch.** When small > C the result is the checked 320·big: `some` with
   exactly 320·big if it fits u64, else `none`.
5. **`gcd_frame_bytes_none_iff`: exact refusal domain.** The result is `none` iff (small = 0 and 8·big > u64::MAX)
   or (small > C and 320·big > u64::MAX). In every other case it is `some`.
6. **`gcd_frame_bytes_comm`: symmetry of the actual function.** Swapping the arguments, including across the
   `la >= lb` tie-break, gives equal results.
7. **`gcd_frame_bytes_some_of_lt`: no refusal below 2^32.** If both lengths are < 2^32 the result is `some`.
   Statement 12 is the 32-bit-usize corollary.
8. **`gcd_frame_bytes_zero_zero`: (0, 0) gives `some 0`.**
9. **`gcd_frame_bytes_at_cutoff`: small = C < big.** (2000, 1000) is still the Euclid branch and gives
   `some 8000` = 8·small. That distinguishes it from 8·big = 16000 and from 320·big.
10. **`gcd_frame_bytes_past_cutoff`: small = C + 1.** (1001, 2000) is the half-gcd branch and gives
    `some 640000` = 320·2000.
11. **`gcd_frame_bytes_zero_witness`: (0, 2000) gives `some 16000`.** This is 8·big, the zero-length branch,
    pinned against the 320·big branch.
12. **`gcd_frame_bytes_some_of_32`: under `System.Platform.numBits = 32` (usize = 32 bits, wasm32), every input
    gives `some`.**
13. **`gcd_frame_bytes_zero_last_fit` (numBits = 64): big = 2^61 − 1, small = 0 gives `some 18446744073709551608`**
    (= 2^64 − 8).
14. **`gcd_frame_bytes_zero_first_overflow` (numBits = 64): big = 2^61, small = 0 gives `none`.**
15. **`gcd_frame_bytes_large_last_fit` (numBits = 64): la = lb = 57646075230342348 = ⌊(2^64−1)/320⌋ gives
    `some 18446744073709551360`.**
16. **`gcd_frame_bytes_large_first_overflow` (numBits = 64): la = lb = 57646075230342349 gives `none`.**

## Audited callers and exclusions, separate from the proofs

At the source pin the callers are:
- `poly/src/modp.rs:133`: `np::gcd_frame_bytes(len, len)?`, so small = big = len; `None` propagates.
- `web/src/bin_ops.rs:185` (`Kind::Gcd`): `gcd_frame_bytes(la, lb)?` and then further checked additions.
- `web/src/nmod_ops.rs:134`: in a const context, `GCD_FRAMES = match gcd_frame_bytes(GCD_MAX_LEN, GCD_MAX_LEN)
  { Some(x) => x as usize, None => panic!("overflow") }`, plus the compile-time assertion
  `GCD_FRAMES == 320 * GCD_MAX_LEN`. The `as usize` conversion, that panic and that assertion are compile-time
  facts of that crate, not proved here.
- `nmod_poly.rs:1413`: `let _ = gcd_frame_bytes(a, b);`, result discarded.

**`engine/poly/src/modp.rs:60` overstates what is proved.** Its doc comment says the half-gcd's frames are bounded
by "(nmod_poly::gcd_frame_bytes, proved there)". This packet proves ONLY the returned formula and its exact refusal
domain. It does NOT prove that the gcd's actual allocations stay within that many bytes. Correcting that comment is
a separate follow-up, not part of this packet. This is a formula theorem only. The
doc comment's claim that the gcd allocates at most this many bytes is NOT proved: the 16.5L+33 / 11L+20 frame words,
the 23L+1024 recursion bound, the 188L+8208 ≤ 320L step, and the const assertion at line 1133. No
allocator-peak, OOM or capacity guarantee is made. The gcd/half-gcd algorithms, Euclid's in-place behavior and the
caller's use of the `?` are excluded.
