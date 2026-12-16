# L99: `coprime::workspace_words`, the gcd workspace size

Source: `8e1ef22864c9a80256643ece8d41a3753d32910b`. Actual unchanged `engine/arith/src/coprime.rs` lines 67-72,
`pub const fn workspace_words(l: u64) -> Option<u64>`, whose body is `match l.checked_add(1) { Some(s) =>
s.checked_mul(2), None => None }` (Git blob `d26c29fdefa97efbefa92ae7d633539133d63a22`, SHA256
`a1e10ffa1a7288289231abebdcc4c4ebd3c89dc4bba97b13bbe1d437f27aa99e`). It was extracted from the `sagebrush-arith`
crate with `--start-from sagebrush_arith::coprime::workspace_words`, in dev and release. Charon/Aeneas/plain Lake
pass in both, and the generated Types/Funs are byte-identical across profiles. There is no External template and
no new trusted primitive. The extraction relies on the pinned backend's `U64.checked_add` and `U64.checked_mul`
models (pure `Option` results).

Status: proved and independently rebuilt on 2026-12-09. All nine headers were accepted by the lead, an independent
Opus reviewer and the coordinator; see ACCEPTANCE.md. Proofs/Workspace.lean proves them using the unchanged
extracted definition and the pinned checked-add/multiply models. REQUIRED_THEOREMS.lean preserves the approved
headers. SOURCE_CHECK.json records the extraction profiles, independent rebuild and published source hashes.

Words are read as natural numbers (`x.val`), and `U64.max` = 2^64 - 1. `f ⦃ o => P o ⦄` is the pinned backend's
total-correctness triple: `f` returns `ok o` with `P o`. Failure and divergence never satisfy it.

**Overflow semantics, debug versus release.** Both operations are `checked_*`. Overflow is reported as `None`, never
by a panic and never by wrapping, and this is independent of `overflow-checks`. The shipped debug and release
behavior is therefore identical on every input, and the two profiles' generated Lean is byte-identical. There is
no release-wrap case to state.

## Statements (Lean names in `namespace L99`; the generated function is `L99.coprime.workspace_words`)

1. **`workspace_words_ok`: totality and exact success domain.** For EVERY u64 `l` the function returns `ok o`
   (no panic, no divergence), and `o` is `some` exactly when 2(l+1) fits u64.
   `∃ o : Option Std.U64, coprime.workspace_words l = ok o ∧ (o.isSome ↔ 2 * (l.val + 1) ≤ U64.max)`
2. **`workspace_words_fits`: exact value when it fits.** If 2(l+1) ≤ u64::MAX, the result is `some w` with
   w = 2(l+1).
   `(h : 2 * (l.val + 1) ≤ U64.max) : coprime.workspace_words l ⦃ o => ∃ w : Std.U64, o = some w ∧ w.val = 2 * (l.val + 1) ⦄`
3. **`workspace_words_overflow`: refusal.** If 2(l+1) > u64::MAX the result is `none`. This covers both the
   overflowing addition and the overflowing multiplication.
   `(h : U64.max < 2 * (l.val + 1)) : coprime.workspace_words l = ok none`
4. **`workspace_words_some_iff`: the domain as a bound on l.** The result is `some` iff l ≤ 2^63 - 2.
   `coprime.workspace_words l ⦃ o => (o.isSome ↔ l.val ≤ 2^63 - 2) ⦄`
5. **`workspace_words_steps`: value decomposition of the checked operations (not an observable trace).** At l = u64::MAX the add refuses, so the
   result is `none`. Otherwise the result is exactly `checked_mul(l+1, 2)` of the successful sum.
   `(l.val = U64.max → … = ok none) ∧ (l.val < U64.max → ∃ s, s.val = l.val + 1 ∧ … = ok (U64.checked_mul s 2#u64))`
6. **`workspace_words_zero`: l = 0 gives `some 2`.**
7. **`workspace_words_last_fit`: the largest admitted input.** l = 2^63 - 2 gives `some (2^64 - 2)`.
8. **`workspace_words_first_mul_overflow`: the first refused input.** At l = 2^63 - 1 the addition fits
   (s = 2^63) and the multiplication overflows, so the result is `none`.
9. **`workspace_words_max`: l = u64::MAX.** The addition overflows, so the result is `none`. This is the case the
   crate's own test `wire_decode/tests.rs:207` asserts.

## Audited callers, separate from the proofs

At the source pin the callers are `qpoly.rs` (lines 267, 413, 537, 712, 795, 893, 905, 1081), `wire_decode.rs`
(119, 235) and `zseries.rs` (361). They `?`/`ok_or` the `None`, chain a further `checked_mul(8)`, or `unwrap()` it
(qpoly 1081). They then convert the result with `as usize`, which truncates on 32-bit targets. None of these uses is
proved. In particular, whether a caller's `l` is in the admitted domain, whether the `unwrap` at qpoly 1081 can
panic, the `as usize` conversion, the allocation itself, and whether 2(l+1) words is ENOUGH workspace for the gcd
code (the doc comment's sizing claim) all remain caller obligations. This packet proves only the returned formula and
its exact refusal domain.

Excluded: the `const fn` compile-time evaluation context, any allocator/OOM behavior, and the gcd algorithms that
use the workspace.
