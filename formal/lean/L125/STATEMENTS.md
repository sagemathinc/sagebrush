# L125: `nmod_poly::gcd_table_len`, the gcd's transform-table length

Source: `8e1ef22864c9a80256643ece8d41a3753d32910b`. Actual unchanged `engine/arith/src/nmod_poly.rs` lines 582-588,
`pub fn gcd_table_len(la: usize, lb: usize) -> usize { if la.min(lb) <= GCD_CUTOFF { 0 } else { 2 * la.max(lb) } }`
with `GCD_CUTOFF = 1000` (line 619). Git blob `7465165320765b774ad08bfffb62bae72dfda8fc`, SHA256
`14a849451aa8c633b1cf80221a9786fda67218557a07febc4396d66c4940b3a6`. It was extracted from `sagebrush-arith` with
`--start-from sagebrush_arith::nmod_poly::gcd_table_len`. Charon/Aeneas/plain Lake pass in dev and release, and no
External template is emitted.

**The two profiles generate different Lean, and both are bound.** The dev profile (overflow checks on) gives a
checked `2#usize * i1`, where overflow is `fail .integerOverflow`, the model of the debug panic. The release profile
(`[profile.release]` has overflow checks off, as in the shipped build) gives `Usize.wrapping_mul 2#usize i1`. The
shipped engine is wasm32, so 32 bits is the shipped usize width.

**Provenance of `Release/`.** The packet keeps the dev Lean as `Engine/` (namespace `L125`), byte-identical to
`extractions/dev/Engine/`. It keeps the release Lean as `Release/` (namespace `L125Release`). Aeneas regenerated it
from the UNCHANGED release LLBC (`extractions/release/source.llbc`) with only `-namespace L125Release -subdir
Release` changed. It therefore differs from `extractions/release/Engine/` in exactly two ways: the namespace lines
(`namespace`/`end L125` become `L125Release`), and the generated import `import Engine.Types`, which becomes
`import Release.Types`. The strict independent check enforces exactly those two rewrites and compares Engine/ with the dev extraction
byte for byte. SOURCE_CHECK.json records the bindings; the original extraction records are retained in the
accepted packet archive. The published source-only tree omits those intermediate extraction files.

Status: proved and independently rebuilt on 2026-12-09. All 18 headers passed lead, independent Opus and
coordinator statement review; see ACCEPTANCE.md. Proofs/Table.lean proves the contracts and support lemmas.
REQUIRED_THEOREMS.lean preserves the approved headers. SOURCE_CHECK.json records both retained profile
extractions, the release namespace/import conversion and the independent proof/axiom checks.

Notation: small = min(la, lb), big = max(la, lb), C = 1000. W = `Usize.max`, which is 2^32 − 1 or 2^64 − 1; the
backend's usize is symbolic and every statement holds for both unless it assumes a width. Values are natural numbers.

## Checked (debug) behavior and release (wrap) behavior, stated separately

| Case | Checked/debug (`L125.…`) | Release (`L125Release.…`) |
|---|---|---|
| small ≤ C | `ok 0` (1) | `ok 0` (5) |
| small > C, 2·big ≤ W | `ok` with exactly 2·big (2) | `ok` with exactly 2·big (6, 8) |
| small > C, 2·big > W | `fail .integerOverflow`, the debug panic (3) | `ok` with 2·big − 2^bits, the wrap (6) |

1. **`gcd_table_len_small`.** If small ≤ C the result is exactly 0. The theorem states the value only. That this
   branch performs no multiplication ("never doubles") is read from the source and generated code, not proved.
2. **`gcd_table_len_large`.** If small > C and 2·big ≤ W, the result is exactly 2·big.
3. **`gcd_table_len_overflow`.** If small > C and 2·big > W, the checked multiplication fails with integer
   overflow, the debug-build panic.
4. **`gcd_table_len_ok_iff`: exact checked success domain.** The result is `ok` iff small ≤ C or 2·big ≤ W.
5. **`gcd_table_len_release_small`.** Release with small ≤ C returns 0.
6. **`gcd_table_len_release_large`.** Release with small > C returns `ok` with (2·big) mod 2^bits (2^bits = W + 1)
   for EVERY such pair, and never fails. On overflow this value is 2·big − 2^bits, because 2·big < 2·2^bits.
7. **`gcd_table_len_release_ok`: release totality.** Every pair returns `ok`.
8. **`gcd_table_len_profiles_agree`.** ON the checked success domain the two profiles return equal results. This is
   an equality on that domain, not an iff; off it, statements 3 and 6 give the two different behaviors.
9. **`gcd_table_len_comm`.** Both functions are symmetric in (la, lb).
10. **`gcd_table_len_u64_slices`.** On lengths with 8·la, 8·lb ≤ W/2 (u64 slices: byte size ≤ isize::MAX), 2·big
    fits and the two profiles return equal results (equality on this domain, not an iff). The result is exactly
    `if small ≤ C then 0 else 2·big`.
11. **`gcd_table_len_crate_tests`.** The crate's own asserted values: (16384, 1000) gives 0 and (1001, 16384) gives
    32768.
12. **`gcd_table_len_cutoff`.** (1000, 5000) gives 0 and (1001, 1001) gives 2002.
13. **`gcd_table_len_last_fit_64` (numBits = 64, non-vacuous).** la = lb = 2^63 − 1 gives 2^64 − 2 in both
    profiles.
14. **`gcd_table_len_first_overflow_64` (numBits = 64, non-vacuous).** la = lb = 2^63: checked fails with
    integer overflow, and release wraps to 0.
15. **`gcd_table_len_last_fit_32` (numBits = 32, the shipped width; NEW).** la = lb = 2^31 − 1 gives 2^32 − 2 in
    both profiles.
16. **`gcd_table_len_first_overflow_32` (numBits = 32; NEW).** la = lb = 2^31: checked fails, and release wraps
    to 0.
17. **`gcd_table_len_max_overflow` (every width, non-vacuous; NEW).** (1001, W): checked fails, and release returns
    W − 1.
18. **`gcd_table_len_max_at_cutoff` (every width, non-vacuous; NEW).** (1000, W) gives 0 in both profiles.

## Audited callers, separate from the proofs (corrected in revision 2)

`gcd_table_len` is reached through `web/src/bin_ops.rs::bound(kind, la, lb)`, which takes `usize` lengths. Its
`Kind::Gcd` arm (line 186) adds `tables(gcd_table_len(la, lb))` to the memory bound.
- **Shipped request path.** `run_with` calls `bound` on the two polynomial VIEW counts BEFORE decoding them.
  `poly_view` has already rejected counts that are 0 or above `op.max_len`, which is `GCD_MAX_LEN` = 2^14 for gcd.
  The counts are therefore ≤ 2^14, inside statement 10's domain at either width. Both profiles agree there, and
  there is no wrap.
- **Exported `pub fn reservation(op, la, lb)`** (bin_ops.rs:195) forwards UNBOUNDED caller lengths to `bound`. Its
  only caller at the pin is a test (`web/tests/bin_alloc.rs:216`). `bound` first evaluates
  `words(la.checked_add(lb)?)`, so a balanced pair such as la = lb = 2^31 returns `None` there on 32-bit usize and
  never reaches `gcd_table_len`. The path witness on wasm32 release is the UNBALANCED pair la = 2^31,
  lb = 1001. Its checked sum is 2^31 + 1001, which fits; `gcd_frame_bytes` gives `Some(320·2^31)` in u64; the
  reply's 1001 words fit; and `gcd_table_len` wraps 2·2^31 to 0 (statement 6). `reservation` then returns
  `Some(704374656682)`, without the 128·2^32 bytes of the tables. (With lb = 2^31 − 1 the table length wraps too,
  but `reservation` returns `None`, because the reply's 8·(2^31 − 1) bytes do not fit a 32-bit usize.)
  The memory bound therefore under-counts the tables. This is filed as issue #7450 and is not fixed here. A debug
  build panics at the same point (statement 3). Statement 16
  (la = lb = 2^31) is only a `gcd_table_len` witness, not a witness for this path.
- **Decoded vectors.** Only the last two calls pass decoded `Vec` lengths: `web/src/bin_ops.rs:281` and
  `web/src/nmod_ops.rs:430`. Both choose `gcd_classical` iff the result is 0.
- **Tests.** The calls at nmod_poly.rs:1504, 1516 and 1519-1520 are in the crate's `#[cfg(test)]` module.

Not proved: the doc comment's claim that every half-gcd product is shorter than 2·max(la, lb), and that the table
length bounds the gcd's transforms. Nor `LocalTables` sizing, NTT correctness, allocation, or the soundness of
`bound`/`reservation` as memory bounds. This is a returned-formula theorem with exact checked and wrapping overflow
semantics.
