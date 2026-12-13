# L86: `coprime::gcd_u64`, the word gcd

Source: `8e1ef22864c9a80256643ece8d41a3753d32910b` (the lane's target pin; module byte-identical to the survey pin
`4e9fc5b0`). Actual unchanged `engine/arith/src/coprime.rs` lines 730-735, private `fn gcd_u64(mut a: u64, mut b: u64)
-> u64` (Git blob `d26c29fdefa97efbefa92ae7d633539133d63a22`, SHA256 `a1e10ffa1a7288289231abebdcc4c4ebd3c89dc4bba97b13bbe1d437f27aa99e`).
Extracted from the `sagebrush-arith` workspace crate with `--start-from sagebrush_arith::coprime::gcd_u64`, dev and
release profiles. Charon/Aeneas/plain Lake pass in both. Generated Types/Funs are byte-identical across profiles.
There is no External template and no new trusted primitive. The extraction relies on the pinned backend's `%` model
(fails on a zero divisor) and its `loop` (a `partial_fixpoint`: nontermination would be `div`, so termination must be
proved, not assumed).

Status: proved and independently rebuilt on 2026-12-09. All 11 headers were accepted by the lead, an independent
Opus reviewer and the coordinator; see ACCEPTANCE.md. Proofs/Gcd.lean proves them, plus five support lemmas and a
maximum-word witness. REQUIRED_THEOREMS.lean preserves the approved headers for the required-type checker.
SOURCE_CHECK.json records the independent source-tool rebuild, both extraction profiles and published source hashes.

Words are read as natural numbers (`x.val`). `gcd` is `Nat.gcd` (core Lean, re-exported by Mathlib), so
`Nat.gcd 0 0 = 0`. `f ⦃ g => P g ⦄` is the pinned backend's total-correctness triple: `f` returns `ok g` with `P g`.
Failure (`fail`) and divergence (`div`) never satisfy it. Statement 4 gives the plain-equation form; statement 5 records the no-failure/no-divergence consequence.

## Statements (Lean names in `namespace L86`; the generated function is `L86.coprime.gcd_u64`)

1. **`gcd_u64_loop_body_spec`: one iteration, exactly as extracted.** When `b = 0` the body returns `done a`, so the
   loop stops with `a` unchanged. When `b ≠ 0` the actual checked `a % b` succeeds: no division by zero, and u64
   remainder cannot overflow. The body returns `cont (b, r)` with `r = a mod b`. The conjunct `r.val < b.val` is the
   measure fact: the loop's second component strictly decreases, which is what makes the loop terminate.
   ```lean
   (b.val = 0 → coprime.gcd_u64_loop.body a b = ok (done a)) ∧
   (b.val ≠ 0 → ∃ r : Std.U64, r.val = a.val % b.val ∧ r.val < b.val ∧
     coprime.gcd_u64_loop.body a b = ok (cont (b, r)))
   ```
2. **`gcd_u64_loop_spec`: the loop terminates on every u64 pair with the gcd.** For all `a b`, the extracted loop
   returns `ok g` with `g = gcd(a, b)`.
   `coprime.gcd_u64_loop a b ⦃ g => g.val = Nat.gcd a.val b.val ⦄`
3. **`gcd_u64_spec`: main contract.** For EVERY pair of u64 inputs, `gcd_u64 a b` succeeds and returns `gcd(a, b)`.
   `coprime.gcd_u64 a b ⦃ g => g.val = Nat.gcd a.val b.val ⦄`
4. **`gcd_u64_ok`: the plain-equation form of the contract (statement 3 without the `⦃ ⦄` notation).**
   `∃ g : Std.U64, coprime.gcd_u64 a b = ok g ∧ g.val = Nat.gcd a.val b.val`
5. **`gcd_u64_never_fails`: no panic and no divergence on any u64 input.** No division by zero, no other failure and
   no infinite loop. This is implied by (4). Conversely, since a `Result` is `ok`, `fail` or `div`, (5) alone already
   forces an `ok` result; (4) adds its value.
   `(∀ e, coprime.gcd_u64 a b ≠ fail e) ∧ coprime.gcd_u64 a b ≠ div`
6. **`gcd_u64_zero_zero`: edge case 0/0 returns 0.** The loop exits before any division.
   `coprime.gcd_u64 0#u64 0#u64 = ok 0#u64`
7. **`gcd_u64_zero_left`: edge case 0/n returns n for every u64 n.** There is one iteration `(0, n) → (n, 0)` when
   n ≠ 0 and none when n = 0.
   `coprime.gcd_u64 0#u64 n = ok n`
8. **`gcd_u64_zero_right`: edge case n/0 returns n unchanged for every u64 n.** This includes `u64::MAX`.
   `coprime.gcd_u64 n 0#u64 = ok n`
9. **`gcd_u64_greatest`: divisor characterization, independent of how `Nat.gcd` is defined.** The result divides
   both inputs, and every common divisor divides it.
   `coprime.gcd_u64 a b ⦃ g => g.val ∣ a.val ∧ g.val ∣ b.val ∧ ∀ d : Nat, d ∣ a.val → d ∣ b.val → d ∣ g.val ⦄`
10. **`gcd_u64_eq_zero_iff`: zero exactly at 0/0.** The result is 0 iff both inputs are 0, so it is positive whenever
    either input is nonzero.
    `coprime.gcd_u64 a b ⦃ g => (g.val = 0 ↔ a.val = 0 ∧ b.val = 0) ⦄`
11. **`gcd_u64_comm`: symmetry of the actual function.** The extracted results are equal, including the edge cases
    and the different iteration counts.
    `coprime.gcd_u64 a b = coprime.gcd_u64 b a`

**Checked/debug versus release.** The only operations are `b != 0`, the tuple move and `a % b`. A u64 remainder has no
overflow case, and its only panic is a zero divisor, which panics in BOTH profiles and is unreachable by statement 1.
The theorems therefore describe the shipped debug and release behavior alike, with no wrap or overflow caveat. The
two profiles' generated Lean is byte-identical.

## Audited caller relationship, separate from the proofs

At the source pin the only caller of this function is `coprime::gcd_in_place` (line 757). In the `nb == 1` branch it
calls `gcd_u64(d, rem_limb(a, na, d))` with `d = b[0]`, then stores the result as the single limb of the gcd. The
statements above cover every u64 argument pair, including `d = 0` and a zero remainder. Whether `b[0] ≠ 0` there
(normalized lengths) and the correctness of `rem_limb`, the Lehmer steps and the multi-limb gcd are NOT claimed. They
remain obligations of a future `gcd_in_place` packet.

Other functions named `gcd_u64` are separate code and are NOT covered: `coprime/old.rs` (test-only,
`#[cfg(test)] mod old`), `classgroup/src/nf/cost.rs:152`, `hmf/src/field.rs:404` and the recursive nested
`sym/src/solve.rs:1669`.
No claim is made about performance, iteration counts, binary-gcd variants or the multi-limb algorithm.

## Gate notes

The proof uses `loop.spec_decr_nat` with measure `b.val`. It establishes the gcd invariant from the initial state
and preserves it across the remainder step. It assumes neither the loop result nor the invariant as a theorem premise.
An independent rebuild audited all 17 theorem dependencies: only subsets of `propext`, `Classical.choice` and
`Quot.sound`, with no proof holes or additional axioms. Both dev and release LLBC and generated Lean reproduced byte
for byte using independently source-built Charon and Aeneas. Build with `lake build`; inspect the inventory with
`lake env lean Proofs/Axioms.lean`. Translation tools, backend models and the Lean kernel remain trusted.
