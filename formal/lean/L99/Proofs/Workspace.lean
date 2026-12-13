import Aeneas
import Engine.Funs
open Aeneas Aeneas.Std Result
namespace L99
set_option maxHeartbeats 1000000

/-! Support facts (proved from the pinned backend's definitions; no new trust). -/

theorem u64_max_val : U64.max = 2^64 - 1 := by
  simp [U64.max, U64.numBits]

theorem u64_one_val : (1#u64).val = 1 := by simp

theorem u64_two_val : (2#u64).val = 2 := by simp

/-- The extracted function is the source-ordered composition of the two checked operations. -/
theorem workspace_words_eq (l : Std.U64) :
    coprime.workspace_words l =
      ok (match U64.checked_add l 1#u64 with
          | none => none
          | some s => U64.checked_mul s 2#u64) := by
  unfold coprime.workspace_words
  simp only [lift, bind_ok]
  cases U64.checked_add l 1#u64 <;> rfl

/-- Core description: the result is `ok o`; a `some` carries exactly 2(l+1), which fits; `none` means it does not. -/
theorem workspace_words_core (l : Std.U64) :
    ∃ o : Option Std.U64, coprime.workspace_words l = ok o ∧
      (∀ w, o = some w → w.val = 2 * (l.val + 1) ∧ 2 * (l.val + 1) ≤ U64.max) ∧
      (o = none → U64.max < 2 * (l.val + 1)) := by
  rw [workspace_words_eq]
  refine ⟨_, rfl, ?_, ?_⟩
  · intro w hw
    have hadd := U64.checked_add_bv_spec l 1#u64
    cases ha : U64.checked_add l 1#u64 with
    | none => rw [ha] at hw; cases hw
    | some s =>
      rw [ha] at hadd hw
      simp only at hadd hw
      have hmul := U64.checked_mul_bv_spec s 2#u64
      rw [hw] at hmul
      simp only at hmul
      obtain ⟨-, hs, -⟩ := hadd
      obtain ⟨hle, hwv, -⟩ := hmul
      rw [u64_one_val] at hs
      rw [u64_two_val, hs] at hle hwv
      constructor <;> omega
  · intro hn
    have hadd := U64.checked_add_bv_spec l 1#u64
    cases ha : U64.checked_add l 1#u64 with
    | none =>
      rw [ha] at hadd
      simp only at hadd
      rw [u64_one_val] at hadd
      omega
    | some s =>
      rw [ha] at hadd hn
      simp only at hadd hn
      have hmul := U64.checked_mul_bv_spec s 2#u64
      rw [hn] at hmul
      simp only at hmul
      obtain ⟨-, hs, -⟩ := hadd
      rw [u64_one_val] at hs
      rw [u64_two_val, hs] at hmul
      omega

/-! The 9 approved statements. -/

theorem workspace_words_ok (l : Std.U64) :
    ∃ o : Option Std.U64, coprime.workspace_words l = ok o ∧ (o.isSome ↔ 2 * (l.val + 1) ≤ U64.max) := by
  obtain ⟨o, ho, hs, hn⟩ := workspace_words_core l
  refine ⟨o, ho, ?_⟩
  cases o with
  | none => simp only [Option.isSome_none, Bool.false_eq_true, false_iff]; have := hn rfl; omega
  | some w => simp only [Option.isSome_some, true_iff]; exact (hs w rfl).2

theorem workspace_words_fits (l : Std.U64) (h : 2 * (l.val + 1) ≤ U64.max) :
    coprime.workspace_words l ⦃ o => ∃ w : Std.U64, o = some w ∧ w.val = 2 * (l.val + 1) ⦄ := by
  obtain ⟨o, ho, hs, hn⟩ := workspace_words_core l
  rw [ho, WP.spec_ok]
  cases o with
  | none => have := hn rfl; omega
  | some w => exact ⟨w, rfl, (hs w rfl).1⟩

theorem workspace_words_overflow (l : Std.U64) (h : U64.max < 2 * (l.val + 1)) :
    coprime.workspace_words l = ok none := by
  obtain ⟨o, ho, hs, -⟩ := workspace_words_core l
  rw [ho]
  cases o with
  | none => rfl
  | some w => have := (hs w rfl).2; omega

theorem workspace_words_some_iff (l : Std.U64) :
    coprime.workspace_words l ⦃ o => (o.isSome ↔ l.val ≤ 2^63 - 2) ⦄ := by
  obtain ⟨o, ho, h⟩ := workspace_words_ok l
  rw [ho, WP.spec_ok, h, u64_max_val]
  omega

theorem workspace_words_steps (l : Std.U64) :
    (l.val = U64.max → coprime.workspace_words l = ok none) ∧
    (l.val < U64.max → ∃ s : Std.U64, s.val = l.val + 1 ∧
      coprime.workspace_words l = ok (U64.checked_mul s 2#u64)) := by
  constructor
  · intro h
    apply workspace_words_overflow
    omega
  · intro h
    have hadd := U64.checked_add_bv_spec l 1#u64
    cases ha : U64.checked_add l 1#u64 with
    | none =>
      rw [ha] at hadd
      simp only at hadd
      rw [u64_one_val] at hadd
      omega
    | some s =>
      rw [ha] at hadd
      simp only at hadd
      rw [u64_one_val] at hadd
      refine ⟨s, hadd.2.1, ?_⟩
      rw [workspace_words_eq, ha]

theorem workspace_words_zero :
    coprime.workspace_words 0#u64 = ok (some 2#u64) := by
  obtain ⟨o, ho, hs, hn⟩ := workspace_words_core 0#u64
  rw [ho]
  cases o with
  | none => have := hn rfl; rw [u64_max_val] at this; simp at this
  | some w =>
    have := (hs w rfl).1
    congr 2
    rw [UScalar.eq_equiv]
    simpa using this

theorem workspace_words_last_fit :
    coprime.workspace_words 9223372036854775806#u64 = ok (some 18446744073709551614#u64) := by
  obtain ⟨o, ho, hs, hn⟩ := workspace_words_core 9223372036854775806#u64
  rw [ho]
  cases o with
  | none => have := hn rfl; rw [u64_max_val] at this; simp at this
  | some w =>
    have := (hs w rfl).1
    congr 2
    rw [UScalar.eq_equiv]
    simpa using this

theorem workspace_words_first_mul_overflow :
    coprime.workspace_words 9223372036854775807#u64 = ok none := by
  apply workspace_words_overflow
  rw [u64_max_val]
  simp

theorem workspace_words_max :
    coprime.workspace_words 18446744073709551615#u64 = ok none := by
  apply workspace_words_overflow
  rw [u64_max_val]
  simp

end L99
