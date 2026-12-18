import Aeneas
import Engine.Funs
import Release.Funs
open Aeneas Aeneas.Std Result
namespace L169
set_option maxHeartbeats 2000000

/-! Support facts (proved from the pinned backend's definitions; no new trust). -/

theorem spec_eq_ok {α : Type} {m : Result α} {p : α → Prop} (h : WP.spec m p) :
    ∃ v, m = ok v ∧ p v := by
  cases m with
  | ret r => exact ⟨r, rfl, (WP.spec_ok r).1 h⟩
  | vis i k => exact ((WP.spec_vis i k).1 h).elim
  | div => exact (WP.spec_div.1 h).elim

theorem ok_ne_fail {α : Type} (v : α) (e : Error) : (ok v : Result α) ≠ fail e := by
  intro h
  have := congrArg Result.match h
  simp at this

theorem usize_max_cases : Usize.max = 2^32 - 1 ∨ Usize.max = 2^64 - 1 := by
  rcases Usize.bounds_eq with h | h <;> rw [h]
  · left; simp [U32.max, U32.numBits]
  · right; simp [U64.max, U64.numBits]

theorem usize_max_bits : Usize.max = 2^System.Platform.numBits - 1 := by
  simp [Usize.max, Usize.numBits]

theorem usize_size_eq : UScalar.size .Usize = Usize.max + 1 := by
  rw [UScalar.size_UScalarTyUsize]
  simp only [Usize.size, Usize.max, Usize.numBits]
  have : 0 < 2^UScalarTy.Usize.numBits := by simp
  omega

theorem usize_exists (n : Nat) (h : n ≤ Usize.max) : ∃ x : Std.Usize, x.val = n := by
  refine ⟨Usize.ofNatCore n ?_, Usize.ofNatCore_val_eq _⟩
  have := usize_size_eq
  rw [UScalar.size_UScalarTyUsize] at this
  simp only [Usize.size, Usize.numBits] at this
  omega

theorem usize_max_ge : 2^32 - 1 ≤ Usize.max := by
  rcases usize_max_cases with h | h <;> rw [h] <;> norm_num

theorem tryMk_fail (n : Nat) (h : Usize.max < n) :
    UScalar.tryMk .Usize n = fail .integerOverflow := by
  have hn : ¬ n < 2^System.Platform.numBits := by rw [usize_max_bits] at h; omega
  simp [UScalar.tryMk, UScalar.tryMkOpt, UScalar.check_bounds, hn, Result.ofOption]

theorem mul_fail (x y : Std.Usize) (h : Usize.max < x.val * y.val) : x * y = fail .integerOverflow := by
  change UScalar.tryMk .Usize (x.val * y.val) = fail .integerOverflow
  exact tryMk_fail _ h

theorem add_fail (x y : Std.Usize) (h : Usize.max < x.val + y.val) : x + y = fail .integerOverflow := by
  change UScalar.tryMk .Usize (x.val + y.val) = fail .integerOverflow
  exact tryMk_fail _ h

theorem mul_ok (x y : Std.Usize) (h : x.val * y.val ≤ Usize.max) :
    ∃ z : Std.Usize, x * y = ok z ∧ z.val = x.val * y.val :=
  spec_eq_ok (UScalar.mul_spec (by rw [UScalar.max_USize_eq]; exact h))

theorem add_ok (x y : Std.Usize) (h : x.val + y.val ≤ Usize.max) :
    ∃ z : Std.Usize, x + y = ok z ∧ z.val = x.val + y.val :=
  spec_eq_ok (UScalar.add_spec (by rw [UScalar.max_USize_eq]; exact h))

theorem div_zero (x : Std.Usize) : x / 0#usize = fail .divisionByZero := by
  change UScalar.div x 0#usize = fail .divisionByZero
  simp [UScalar.div]

theorem one_val : (1#usize).val = 1 := by simp

theorem wrapping_mul_val (x y : Std.Usize) :
    (Usize.wrapping_mul x y).val = (x.val * y.val) % (Usize.max + 1) := by
  rw [Usize.wrapping_mul_val_eq, usize_size_eq]

theorem wrapping_add_val (x y : Std.Usize) :
    (Usize.wrapping_add x y).val = (x.val + y.val) % (Usize.max + 1) := by
  rw [Usize.wrapping_add_val_eq, usize_size_eq]

/-- The checked (dev) function with a successful division. -/
theorem dev_after_div (rows terms batch : Std.Usize) (hb : 0 < batch.val) :
    ∃ q : Std.Usize, q.val = terms.val / batch.val ∧
      L169.nmod_mat.reductions rows terms batch = (do let i1 ← q + 1#usize; rows * i1) := by
  obtain ⟨q, hq, hv⟩ := UScalar.div_spec terms (show batch.val ≠ 0 by omega)
  refine ⟨q, hv, ?_⟩
  unfold L169.nmod_mat.reductions
  rw [hq, bind_ok]

/-- Exact description of the checked function for batch > 0, in source order. -/
theorem dev_desc (rows terms batch : Std.Usize) (hb : 0 < batch.val) :
    (Usize.max < terms.val / batch.val + 1 →
      L169.nmod_mat.reductions rows terms batch = fail .integerOverflow) ∧
    (terms.val / batch.val + 1 ≤ Usize.max →
      Usize.max < rows.val * (terms.val / batch.val + 1) →
      L169.nmod_mat.reductions rows terms batch = fail .integerOverflow) ∧
    (terms.val / batch.val + 1 ≤ Usize.max →
      rows.val * (terms.val / batch.val + 1) ≤ Usize.max →
      ∃ n : Std.Usize, L169.nmod_mat.reductions rows terms batch = ok n ∧
        n.val = rows.val * (terms.val / batch.val + 1)) := by
  obtain ⟨q, hqv, he⟩ := dev_after_div rows terms batch hb
  refine ⟨?_, ?_, ?_⟩
  · intro h
    rw [he, add_fail q 1#usize (by rw [hqv, one_val]; exact h), bind_fail]
  · intro h hm
    obtain ⟨i1, hi1, hiv⟩ := add_ok q 1#usize (by rw [hqv, one_val]; exact h)
    rw [he, hi1, bind_ok]
    exact mul_fail _ _ (by rw [hiv, hqv, one_val]; exact hm)
  · intro h hm
    obtain ⟨i1, hi1, hiv⟩ := add_ok q 1#usize (by rw [hqv, one_val]; exact h)
    obtain ⟨n, hn, hnv⟩ := mul_ok rows i1 (by rw [hiv, hqv, one_val]; exact hm)
    refine ⟨n, ?_, by rw [hnv, hiv, hqv, one_val]⟩
    rw [he, hi1, bind_ok, hn]

/-- Exact description of the release function for batch > 0. -/
theorem rel_desc (rows terms batch : Std.Usize) (hb : 0 < batch.val) :
    ∃ n : Std.Usize, L169Release.nmod_mat.reductions rows terms batch = ok n ∧
      n.val = (rows.val * ((terms.val / batch.val + 1) % (Usize.max + 1))) % (Usize.max + 1) := by
  obtain ⟨q, hq, hv⟩ := UScalar.div_spec terms (show batch.val ≠ 0 by omega)
  refine ⟨Usize.wrapping_mul rows (Usize.wrapping_add q 1#usize), ?_, ?_⟩
  · unfold L169Release.nmod_mat.reductions
    rw [hq, bind_ok]
    simp only [lift, bind_ok]
  · rw [wrapping_mul_val, wrapping_add_val, hv, one_val]

theorem ceil_le (t b : Nat) (hb : 0 < b) : (t + b - 1) / b ≤ t / b + 1 := by
  have h1 := Nat.div_add_mod t b
  have h2 := Nat.mod_lt t hb
  have h3 : (t + b - 1) / b < t / b + 2 := by
    rw [Nat.div_lt_iff_lt_mul hb]
    have : (t / b + 2) * b = b * (t / b) + 2 * b := by ring
    omega
  omega

theorem ceil_eq_of_mod (t b : Nat) (hb : 0 < b) (hr : t % b ≠ 0) : (t + b - 1) / b = t / b + 1 := by
  have h1 := Nat.div_add_mod t b
  have h2 : t / b + 1 ≤ (t + b - 1) / b := by
    rw [Nat.le_div_iff_mul_le hb]
    have : (t / b + 1) * b = b * (t / b) + b := by ring
    omega
  have := ceil_le t b hb
  omega

/-! The 15 approved statements. -/

theorem reductions_exact (rows terms batch : Std.Usize) (hb : 0 < batch.val)
    (hq : terms.val / batch.val + 1 ≤ Usize.max)
    (hm : rows.val * (terms.val / batch.val + 1) ≤ Usize.max) :
    L169.nmod_mat.reductions rows terms batch ⦃ n => n.val = rows.val * (terms.val / batch.val + 1) ⦄ := by
  obtain ⟨n, hn, hv⟩ := (dev_desc rows terms batch hb).2.2 hq hm
  rw [hn, WP.spec_ok]
  exact hv

theorem reductions_ok_iff (rows terms batch : Std.Usize) :
    (∃ n, L169.nmod_mat.reductions rows terms batch = ok n) ↔
      (0 < batch.val ∧ terms.val / batch.val + 1 ≤ Usize.max ∧
        rows.val * (terms.val / batch.val + 1) ≤ Usize.max) := by
  constructor
  · rintro ⟨n, hn⟩
    by_cases hb : 0 < batch.val
    · refine ⟨hb, ?_⟩
      by_cases hq : terms.val / batch.val + 1 ≤ Usize.max
      · refine ⟨hq, ?_⟩
        by_contra hm
        rw [(dev_desc rows terms batch hb).2.1 hq (by omega)] at hn
        exact ok_ne_fail n _ hn.symm
      · rw [(dev_desc rows terms batch hb).1 (by omega)] at hn
        exact absurd hn.symm (ok_ne_fail n _)
    · have h0 : batch = 0#usize := by rw [UScalar.eq_equiv]; simp; omega
      subst h0
      unfold L169.nmod_mat.reductions at hn
      rw [div_zero, bind_fail] at hn
      exact absurd hn.symm (ok_ne_fail n _)
  · rintro ⟨hb, hq, hm⟩
    obtain ⟨n, hn, -⟩ := (dev_desc rows terms batch hb).2.2 hq hm
    exact ⟨n, hn⟩

theorem reductions_add_overflow (rows terms batch : Std.Usize) (hb : 0 < batch.val)
    (hq : Usize.max < terms.val / batch.val + 1) :
    L169.nmod_mat.reductions rows terms batch = fail .integerOverflow :=
  (dev_desc rows terms batch hb).1 hq

theorem reductions_mul_overflow (rows terms batch : Std.Usize) (hb : 0 < batch.val)
    (hq : terms.val / batch.val + 1 ≤ Usize.max)
    (hm : Usize.max < rows.val * (terms.val / batch.val + 1)) :
    L169.nmod_mat.reductions rows terms batch = fail .integerOverflow :=
  (dev_desc rows terms batch hb).2.1 hq hm

theorem reductions_div_zero (rows terms : Std.Usize) :
    L169.nmod_mat.reductions rows terms 0#usize = fail .divisionByZero ∧
    L169Release.nmod_mat.reductions rows terms 0#usize = fail .divisionByZero := by
  constructor
  · unfold L169.nmod_mat.reductions
    rw [div_zero, bind_fail]
  · unfold L169Release.nmod_mat.reductions
    rw [div_zero, bind_fail]

theorem reductions_release (rows terms batch : Std.Usize) (hb : 0 < batch.val) :
    L169Release.nmod_mat.reductions rows terms batch ⦃ n =>
      n.val = (rows.val * ((terms.val / batch.val + 1) % (Usize.max + 1))) % (Usize.max + 1) ⦄ := by
  obtain ⟨n, hn, hv⟩ := rel_desc rows terms batch hb
  rw [hn, WP.spec_ok]
  exact hv

theorem reductions_profiles_agree (rows terms batch : Std.Usize) (hb : 0 < batch.val)
    (hq : terms.val / batch.val + 1 ≤ Usize.max)
    (hm : rows.val * (terms.val / batch.val + 1) ≤ Usize.max) :
    L169Release.nmod_mat.reductions rows terms batch = L169.nmod_mat.reductions rows terms batch := by
  obtain ⟨n, hn, hv⟩ := rel_desc rows terms batch hb
  obtain ⟨m, hm', hmv⟩ := (dev_desc rows terms batch hb).2.2 hq hm
  rw [hn, hm']
  congr 1
  rw [UScalar.eq_equiv, hv, hmv, Nat.mod_eq_of_lt (show terms.val / batch.val + 1 < Usize.max + 1 by omega),
    Nat.mod_eq_of_lt (by omega)]

theorem reductions_exact_multiple (rows terms batch : Std.Usize) (k : Nat) (hb : 0 < batch.val)
    (hk : terms.val = k * batch.val) (hq : k + 1 ≤ Usize.max) (hm : rows.val * (k + 1) ≤ Usize.max) :
    L169.nmod_mat.reductions rows terms batch ⦃ n => n.val = rows.val * (k + 1) ⦄ := by
  have hd : terms.val / batch.val = k := by rw [hk, Nat.mul_div_cancel _ hb]
  have := reductions_exact rows terms batch hb (by rw [hd]; exact hq) (by rw [hd]; exact hm)
  rw [hd] at this
  exact this

theorem reductions_lower_bounds (rows terms batch : Std.Usize) (hb : 0 < batch.val)
    (hq : terms.val / batch.val + 1 ≤ Usize.max)
    (hm : rows.val * (terms.val / batch.val + 1) ≤ Usize.max) :
    L169.nmod_mat.reductions rows terms batch ⦃ n =>
      rows.val * ((terms.val + batch.val - 1) / batch.val) ≤ n.val ∧ rows.val ≤ n.val ⦄ := by
  apply WP.spec_mono (reductions_exact rows terms batch hb hq hm)
  intro n hn
  rw [hn]
  exact ⟨Nat.mul_le_mul_left _ (ceil_le _ _ hb), Nat.le_mul_of_pos_right _ (Nat.succ_pos _)⟩

theorem witness_of (rows terms batch : Std.Usize) (r : Std.Usize) (hb : 0 < batch.val)
    (hq : terms.val / batch.val + 1 ≤ Usize.max)
    (hm : rows.val * (terms.val / batch.val + 1) ≤ Usize.max)
    (hr : r.val = rows.val * (terms.val / batch.val + 1)) :
    L169.nmod_mat.reductions rows terms batch = ok r := by
  obtain ⟨n, hn, hv⟩ := (dev_desc rows terms batch hb).2.2 hq hm
  rw [hn]; congr 1; rw [UScalar.eq_equiv, hv, hr]

theorem reductions_witnesses :
    L169.nmod_mat.reductions 3#usize 64#usize 32#usize = ok 9#usize ∧
    L169.nmod_mat.reductions 3#usize 65#usize 32#usize = ok 9#usize ∧
    L169.nmod_mat.reductions 5#usize 0#usize 7#usize = ok 5#usize ∧
    L169.nmod_mat.reductions 0#usize 100#usize 1#usize = ok 0#usize := by
  have hW := usize_max_ge
  refine ⟨?_, ?_, ?_, ?_⟩
  · exact witness_of 3#usize 64#usize 32#usize 9#usize (by simp) (by simp; omega) (by simp; omega) (by simp)
  · exact witness_of 3#usize 65#usize 32#usize 9#usize (by simp) (by simp; omega) (by simp; omega) (by simp)
  · exact witness_of 5#usize 0#usize 7#usize 5#usize (by simp) (by simp; omega) (by simp; omega) (by simp)
  · exact witness_of 0#usize 100#usize 1#usize 0#usize (by simp) (by simp; omega) (by simp) (by simp)

theorem reductions_rows_zero_add_overflow :
    (∃ t : Std.Usize, t.val = Usize.max) ∧
    ∀ t : Std.Usize, t.val = Usize.max →
      L169.nmod_mat.reductions 0#usize t 1#usize = fail .integerOverflow ∧
      L169Release.nmod_mat.reductions 0#usize t 1#usize = ok 0#usize := by
  refine ⟨usize_exists _ le_rfl, ?_⟩
  intro t ht
  constructor
  · exact reductions_add_overflow _ _ _ (by simp) (by rw [ht, one_val]; omega)
  · obtain ⟨n, hn, hv⟩ := rel_desc 0#usize t 1#usize (by simp)
    rw [hn]; congr 1; rw [UScalar.eq_equiv, hv]; simp

theorem reductions_non_multiple (rows terms batch : Std.Usize) (hb : 0 < batch.val)
    (hr : terms.val % batch.val ≠ 0) (hq : terms.val / batch.val + 1 ≤ Usize.max)
    (hm : rows.val * (terms.val / batch.val + 1) ≤ Usize.max) :
    L169.nmod_mat.reductions rows terms batch ⦃ n =>
      n.val = rows.val * ((terms.val + batch.val - 1) / batch.val) ⦄ := by
  apply WP.spec_mono (reductions_exact rows terms batch hb hq hm)
  intro n hn
  rw [hn, ceil_eq_of_mod _ _ hb hr]

theorem reductions_caller_domain (rows terms batch : Std.Usize) (hb : 0 < batch.val)
    (ht : terms.val + 1 ≤ Usize.max) (hm : rows.val * (terms.val + 1) ≤ Usize.max) :
    (∃ n, L169.nmod_mat.reductions rows terms batch = ok n) ∧
    L169Release.nmod_mat.reductions rows terms batch = L169.nmod_mat.reductions rows terms batch := by
  have hd : terms.val / batch.val ≤ terms.val := Nat.div_le_self _ _
  have hq : terms.val / batch.val + 1 ≤ Usize.max := by omega
  have hm' : rows.val * (terms.val / batch.val + 1) ≤ Usize.max :=
    le_trans (Nat.mul_le_mul_left _ (by omega)) hm
  exact ⟨(reductions_ok_iff rows terms batch).2 ⟨hb, hq, hm'⟩,
    reductions_profiles_agree rows terms batch hb hq hm'⟩

theorem reductions_mul_overflow_witness :
    (∃ t : Std.Usize, t.val = Usize.max) ∧
    ∀ t : Std.Usize, t.val = Usize.max →
      L169.nmod_mat.reductions 2#usize t 2#usize = fail .integerOverflow ∧
      L169Release.nmod_mat.reductions 2#usize t 2#usize = ok 0#usize := by
  refine ⟨usize_exists _ le_rfl, ?_⟩
  intro t ht
  have h2 : (2#usize).val = 2 := by simp
  constructor
  · apply reductions_mul_overflow _ _ _ (by rw [h2]; omega)
    · rw [ht, h2]; rcases usize_max_cases with h | h <;> rw [h] <;> norm_num
    · rw [ht, h2]; rcases usize_max_cases with h | h <;> rw [h] <;> norm_num
  · obtain ⟨n, hn, hv⟩ := rel_desc 2#usize t 2#usize (by rw [h2]; omega)
    rw [hn]; congr 1; rw [UScalar.eq_equiv, hv, ht, h2]
    rcases usize_max_cases with h | h <;> rw [h] <;> norm_num

theorem reductions_half_witness :
    (∃ t : Std.Usize, t.val = Usize.max) ∧
    ∀ t : Std.Usize, t.val = Usize.max →
      L169.nmod_mat.reductions 1#usize t 2#usize ⦃ n => n.val = (Usize.max + 1) / 2 ⦄ ∧
      L169Release.nmod_mat.reductions 1#usize t 2#usize ⦃ n => n.val = (Usize.max + 1) / 2 ⦄ := by
  refine ⟨usize_exists _ le_rfl, ?_⟩
  intro t ht
  have h2 : (2#usize).val = 2 := by simp
  have hval : 1 * (Usize.max / 2 + 1) = (Usize.max + 1) / 2 := by
    rcases usize_max_cases with h | h <;> rw [h] <;> norm_num
  have hq : t.val / (2#usize).val + 1 ≤ Usize.max := by
    rw [ht, h2]; rcases usize_max_cases with h | h <;> rw [h] <;> norm_num
  have hm : (1#usize).val * (t.val / (2#usize).val + 1) ≤ Usize.max := by
    rw [ht, h2, one_val]; rcases usize_max_cases with h | h <;> rw [h] <;> norm_num
  have hd := reductions_exact 1#usize t 2#usize (by rw [h2]; omega) hq hm
  have hv : (1#usize).val * (t.val / (2#usize).val + 1) = (Usize.max + 1) / 2 := by
    rw [ht, h2, one_val, hval]
  constructor
  · apply WP.spec_mono hd; intro n hn; rw [hn, hv]
  · rw [reductions_profiles_agree 1#usize t 2#usize (by rw [h2]; omega) hq hm]
    apply WP.spec_mono hd; intro n hn; rw [hn, hv]

end L169
