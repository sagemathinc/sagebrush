import Aeneas
import Engine.Funs
import Release.Funs
open Aeneas Aeneas.Std Result
namespace L125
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

theorem tryMk_fail (n : Nat) (h : Usize.max < n) :
    UScalar.tryMk .Usize n = fail .integerOverflow := by
  have hn : ¬ n < 2^System.Platform.numBits := by rw [usize_max_bits] at h; omega
  simp [UScalar.tryMk, UScalar.tryMkOpt, UScalar.check_bounds, hn, Result.ofOption]

theorem mul_fail (x y : Std.Usize) (h : Usize.max < x.val * y.val) : x * y = fail .integerOverflow := by
  change UScalar.tryMk .Usize (x.val * y.val) = fail .integerOverflow
  exact tryMk_fail _ h

theorem mul_ok (x y : Std.Usize) (h : x.val * y.val ≤ Usize.max) :
    ∃ z : Std.Usize, x * y = ok z ∧ z.val = x.val * y.val :=
  spec_eq_ok (UScalar.mul_spec (by rw [UScalar.max_USize_eq]; exact h))

theorem wrapping_mul_val (x y : Std.Usize) :
    (Usize.wrapping_mul x y).val = (x.val * y.val) % (Usize.max + 1) := by
  rw [Usize.wrapping_mul_val_eq, usize_size_eq]

theorem cutoff_val : L125.nmod_poly.GCD_CUTOFF.val = 1000 := by
  unfold L125.nmod_poly.GCD_CUTOFF; simp

theorem cutoff_val_r : L125Release.nmod_poly.GCD_CUTOFF.val = 1000 := by
  unfold L125Release.nmod_poly.GCD_CUTOFF; simp

/-- The checked (dev) function: the cutoff test, then the checked doubling. -/
theorem dev_eq (la lb : Std.Usize) :
    L125.nmod_poly.gcd_table_len la lb =
      if min la.val lb.val ≤ 1000 then ok 0#usize
      else 2#usize * core.cmp.impls.OrdUsize.max la lb := by
  unfold L125.nmod_poly.gcd_table_len
  simp only [lift, bind_ok]
  by_cases h : min la.val lb.val ≤ 1000
  · simp [h, cutoff_val]
  · simp [h, cutoff_val]

/-- The wrapping (release) function. -/
theorem rel_eq (la lb : Std.Usize) :
    L125Release.nmod_poly.gcd_table_len la lb =
      if min la.val lb.val ≤ 1000 then ok 0#usize
      else ok (Usize.wrapping_mul 2#usize (core.cmp.impls.OrdUsize.max la lb)) := by
  unfold L125Release.nmod_poly.gcd_table_len
  simp only [lift, bind_ok]
  by_cases h : min la.val lb.val ≤ 1000
  · simp [h, cutoff_val_r]
  · simp [h, cutoff_val_r]

theorem two_val : (2#usize).val = 2 := by simp

theorem max_val (la lb : Std.Usize) : (core.cmp.impls.OrdUsize.max la lb).val = max la.val lb.val := by
  simp

/-- Release value in the large branch. -/
theorem rel_large_val (la lb : Std.Usize) (h : ¬ min la.val lb.val ≤ 1000) :
    ∃ n : Std.Usize, L125Release.nmod_poly.gcd_table_len la lb = ok n ∧
      n.val = (2 * max la.val lb.val) % (Usize.max + 1) := by
  rw [rel_eq, if_neg h]
  exact ⟨_, rfl, by rw [wrapping_mul_val, two_val, max_val]⟩

/-! The 18 approved statements. -/

theorem gcd_table_len_small (la lb : Std.Usize) (h : min la.val lb.val ≤ 1000) :
    L125.nmod_poly.gcd_table_len la lb = ok 0#usize := by
  rw [dev_eq, if_pos h]

theorem gcd_table_len_large (la lb : Std.Usize) (h : 1000 < min la.val lb.val)
    (hfit : 2 * max la.val lb.val ≤ Usize.max) :
    L125.nmod_poly.gcd_table_len la lb ⦃ n => n.val = 2 * max la.val lb.val ⦄ := by
  rw [dev_eq, if_neg (by omega)]
  obtain ⟨z, hz, hv⟩ := mul_ok 2#usize (core.cmp.impls.OrdUsize.max la lb)
    (by rw [two_val, max_val]; exact hfit)
  rw [hz, WP.spec_ok, hv, two_val, max_val]

theorem gcd_table_len_overflow (la lb : Std.Usize) (h : 1000 < min la.val lb.val)
    (hov : Usize.max < 2 * max la.val lb.val) :
    L125.nmod_poly.gcd_table_len la lb = fail .integerOverflow := by
  rw [dev_eq, if_neg (by omega)]
  exact mul_fail _ _ (by rw [two_val, max_val]; exact hov)

theorem gcd_table_len_ok_iff (la lb : Std.Usize) :
    (∃ n, L125.nmod_poly.gcd_table_len la lb = ok n) ↔
      (min la.val lb.val ≤ 1000 ∨ 2 * max la.val lb.val ≤ Usize.max) := by
  constructor
  · rintro ⟨n, hn⟩
    by_contra hc
    rw [not_or, not_le, not_le] at hc
    rw [gcd_table_len_overflow la lb hc.1 hc.2] at hn
    exact ok_ne_fail n _ hn.symm
  · rintro (h | h)
    · exact ⟨_, gcd_table_len_small la lb h⟩
    · by_cases hs : min la.val lb.val ≤ 1000
      · exact ⟨_, gcd_table_len_small la lb hs⟩
      · obtain ⟨n, hn, -⟩ := spec_eq_ok (gcd_table_len_large la lb (by omega) h)
        exact ⟨n, hn⟩

theorem gcd_table_len_release_small (la lb : Std.Usize) (h : min la.val lb.val ≤ 1000) :
    L125Release.nmod_poly.gcd_table_len la lb = ok 0#usize := by
  rw [rel_eq, if_pos h]

theorem gcd_table_len_release_large (la lb : Std.Usize) (h : 1000 < min la.val lb.val) :
    L125Release.nmod_poly.gcd_table_len la lb ⦃ n => n.val = (2 * max la.val lb.val) % (Usize.max + 1) ⦄ := by
  obtain ⟨n, hn, hv⟩ := rel_large_val la lb (by omega)
  rw [hn, WP.spec_ok]
  exact hv

theorem gcd_table_len_release_ok (la lb : Std.Usize) :
    ∃ n, L125Release.nmod_poly.gcd_table_len la lb = ok n := by
  by_cases h : min la.val lb.val ≤ 1000
  · exact ⟨_, gcd_table_len_release_small la lb h⟩
  · obtain ⟨n, hn, -⟩ := rel_large_val la lb h
    exact ⟨n, hn⟩

theorem gcd_table_len_profiles_agree (la lb : Std.Usize)
    (h : min la.val lb.val ≤ 1000 ∨ 2 * max la.val lb.val ≤ Usize.max) :
    L125Release.nmod_poly.gcd_table_len la lb = L125.nmod_poly.gcd_table_len la lb := by
  by_cases hs : min la.val lb.val ≤ 1000
  · rw [gcd_table_len_release_small la lb hs, gcd_table_len_small la lb hs]
  · have hfit : 2 * max la.val lb.val ≤ Usize.max := by omega
    obtain ⟨n, hn, hv⟩ := rel_large_val la lb hs
    obtain ⟨m, hm, hmv⟩ := spec_eq_ok (gcd_table_len_large la lb (by omega) hfit)
    rw [hn, hm]
    congr 1
    rw [UScalar.eq_equiv, hv, hmv, Nat.mod_eq_of_lt (by omega)]

theorem gcd_table_len_comm (la lb : Std.Usize) :
    L125.nmod_poly.gcd_table_len la lb = L125.nmod_poly.gcd_table_len lb la ∧
    L125Release.nmod_poly.gcd_table_len la lb = L125Release.nmod_poly.gcd_table_len lb la := by
  have hm : core.cmp.impls.OrdUsize.max la lb = core.cmp.impls.OrdUsize.max lb la := by
    rw [UScalar.eq_equiv, max_val, max_val, Nat.max_comm]
  constructor
  · rw [dev_eq, dev_eq, Nat.min_comm, hm]
  · rw [rel_eq, rel_eq, Nat.min_comm, hm]

theorem gcd_table_len_u64_slices (la lb : Std.Usize)
    (ha : 8 * la.val ≤ Usize.max / 2) (hb : 8 * lb.val ≤ Usize.max / 2) :
    L125Release.nmod_poly.gcd_table_len la lb = L125.nmod_poly.gcd_table_len la lb ∧
    L125.nmod_poly.gcd_table_len la lb ⦃ n =>
      n.val = if min la.val lb.val ≤ 1000 then 0 else 2 * max la.val lb.val ⦄ := by
  have hfit : 2 * max la.val lb.val ≤ Usize.max := by omega
  refine ⟨gcd_table_len_profiles_agree la lb (Or.inr hfit), ?_⟩
  by_cases hs : min la.val lb.val ≤ 1000
  · rw [gcd_table_len_small la lb hs, WP.spec_ok, if_pos hs]; rfl
  · apply WP.spec_mono (gcd_table_len_large la lb (by omega) hfit)
    intro n hn
    rw [if_neg hs]; exact hn

/-- Literal arithmetic below every width. -/
theorem usize_max_ge : 2^32 - 1 ≤ Usize.max := by
  rcases usize_max_cases with h | h <;> rw [h] <;> norm_num

theorem gcd_table_len_crate_tests :
    L125.nmod_poly.gcd_table_len 16384#usize 1000#usize = ok 0#usize ∧
    L125.nmod_poly.gcd_table_len 1001#usize 16384#usize = ok 32768#usize := by
  have hW := usize_max_ge
  constructor
  · apply gcd_table_len_small; simp
  · obtain ⟨n, hn, hv⟩ := spec_eq_ok (gcd_table_len_large 1001#usize 16384#usize (by simp) (by simp; omega))
    rw [hn]; congr 1; rw [UScalar.eq_equiv, hv]; simp

theorem gcd_table_len_cutoff :
    L125.nmod_poly.gcd_table_len 1000#usize 5000#usize = ok 0#usize ∧
    L125.nmod_poly.gcd_table_len 1001#usize 1001#usize = ok 2002#usize := by
  have hW := usize_max_ge
  constructor
  · apply gcd_table_len_small; simp
  · obtain ⟨n, hn, hv⟩ := spec_eq_ok (gcd_table_len_large 1001#usize 1001#usize (by simp) (by simp; omega))
    rw [hn]; congr 1; rw [UScalar.eq_equiv, hv]; simp

/-- Width-specific facts. -/
theorem usize_max_of (k : Nat) (h : System.Platform.numBits = k) : Usize.max = 2^k - 1 := by
  rw [usize_max_bits, h]

theorem gcd_table_len_last_fit_64 (h : System.Platform.numBits = 64) :
    (∃ x : Std.Usize, x.val = 2^63 - 1) ∧
    ∀ la lb : Std.Usize, la.val = 2^63 - 1 → lb.val = 2^63 - 1 →
      L125.nmod_poly.gcd_table_len la lb ⦃ n => n.val = 2^64 - 2 ⦄ ∧
      L125Release.nmod_poly.gcd_table_len la lb ⦃ n => n.val = 2^64 - 2 ⦄ := by
  have hW := usize_max_of 64 h
  refine ⟨usize_exists _ (by rw [hW]; norm_num), ?_⟩
  intro la lb ha hb
  have hfit : 2 * max la.val lb.val ≤ Usize.max := by rw [ha, hb, hW]; norm_num
  have hs : 1000 < min la.val lb.val := by rw [ha, hb]; norm_num
  have hd := gcd_table_len_large la lb hs hfit
  have hval : 2 * max la.val lb.val = 2^64 - 2 := by rw [ha, hb]; norm_num
  constructor
  · apply WP.spec_mono hd; intro n hn; rw [hn, hval]
  · rw [gcd_table_len_profiles_agree la lb (Or.inr hfit)]
    apply WP.spec_mono hd; intro n hn; rw [hn, hval]

theorem gcd_table_len_first_overflow_64 (h : System.Platform.numBits = 64) :
    (∃ x : Std.Usize, x.val = 2^63) ∧
    ∀ la lb : Std.Usize, la.val = 2^63 → lb.val = 2^63 →
      L125.nmod_poly.gcd_table_len la lb = fail .integerOverflow ∧
      L125Release.nmod_poly.gcd_table_len la lb = ok 0#usize := by
  have hW := usize_max_of 64 h
  refine ⟨usize_exists _ (by rw [hW]; norm_num), ?_⟩
  intro la lb ha hb
  have hs : 1000 < min la.val lb.val := by rw [ha, hb]; norm_num
  constructor
  · exact gcd_table_len_overflow la lb hs (by rw [ha, hb, hW]; norm_num)
  · obtain ⟨n, hn, hv⟩ := rel_large_val la lb (by omega)
    rw [hn]; congr 1; rw [UScalar.eq_equiv, hv, ha, hb, hW]; norm_num

theorem gcd_table_len_last_fit_32 (h : System.Platform.numBits = 32) :
    (∃ x : Std.Usize, x.val = 2^31 - 1) ∧
    ∀ la lb : Std.Usize, la.val = 2^31 - 1 → lb.val = 2^31 - 1 →
      L125.nmod_poly.gcd_table_len la lb ⦃ n => n.val = 2^32 - 2 ⦄ ∧
      L125Release.nmod_poly.gcd_table_len la lb ⦃ n => n.val = 2^32 - 2 ⦄ := by
  have hW := usize_max_of 32 h
  refine ⟨usize_exists _ (by rw [hW]; norm_num), ?_⟩
  intro la lb ha hb
  have hfit : 2 * max la.val lb.val ≤ Usize.max := by rw [ha, hb, hW]; norm_num
  have hs : 1000 < min la.val lb.val := by rw [ha, hb]; norm_num
  have hd := gcd_table_len_large la lb hs hfit
  have hval : 2 * max la.val lb.val = 2^32 - 2 := by rw [ha, hb]; norm_num
  constructor
  · apply WP.spec_mono hd; intro n hn; rw [hn, hval]
  · rw [gcd_table_len_profiles_agree la lb (Or.inr hfit)]
    apply WP.spec_mono hd; intro n hn; rw [hn, hval]

theorem gcd_table_len_first_overflow_32 (h : System.Platform.numBits = 32) :
    (∃ x : Std.Usize, x.val = 2^31) ∧
    ∀ la lb : Std.Usize, la.val = 2^31 → lb.val = 2^31 →
      L125.nmod_poly.gcd_table_len la lb = fail .integerOverflow ∧
      L125Release.nmod_poly.gcd_table_len la lb = ok 0#usize := by
  have hW := usize_max_of 32 h
  refine ⟨usize_exists _ (by rw [hW]; norm_num), ?_⟩
  intro la lb ha hb
  have hs : 1000 < min la.val lb.val := by rw [ha, hb]; norm_num
  constructor
  · exact gcd_table_len_overflow la lb hs (by rw [ha, hb, hW]; norm_num)
  · obtain ⟨n, hn, hv⟩ := rel_large_val la lb (by omega)
    rw [hn]; congr 1; rw [UScalar.eq_equiv, hv, ha, hb, hW]; norm_num

theorem gcd_table_len_max_overflow :
    (∃ t : Std.Usize, t.val = Usize.max) ∧
    ∀ t : Std.Usize, t.val = Usize.max →
      L125.nmod_poly.gcd_table_len 1001#usize t = fail .integerOverflow ∧
      L125Release.nmod_poly.gcd_table_len 1001#usize t ⦃ n => n.val = Usize.max - 1 ⦄ := by
  have hW := usize_max_ge
  refine ⟨usize_exists _ le_rfl, ?_⟩
  intro t ht
  have h1 : (1001#usize).val = 1001 := by simp
  have hs : 1000 < min (1001#usize).val t.val := by rw [h1, ht]; omega
  have hmax : max (1001#usize).val t.val = Usize.max := by rw [h1, ht]; omega
  constructor
  · exact gcd_table_len_overflow _ _ hs (by rw [hmax]; omega)
  · apply WP.spec_mono (gcd_table_len_release_large _ _ hs)
    intro n hn
    rw [hn, hmax]
    have e : 2 * Usize.max = (Usize.max - 1) + 1 * (Usize.max + 1) := by omega
    rw [e, Nat.add_mul_mod_self_right, Nat.mod_eq_of_lt (by omega)]

theorem gcd_table_len_max_at_cutoff :
    (∃ t : Std.Usize, t.val = Usize.max) ∧
    ∀ t : Std.Usize, t.val = Usize.max →
      L125.nmod_poly.gcd_table_len 1000#usize t = ok 0#usize ∧
      L125Release.nmod_poly.gcd_table_len 1000#usize t = ok 0#usize := by
  have hW := usize_max_ge
  refine ⟨usize_exists _ le_rfl, ?_⟩
  intro t ht
  have hs : min (1000#usize).val t.val ≤ 1000 := by simp
  exact ⟨gcd_table_len_small _ _ hs, gcd_table_len_release_small _ _ hs⟩

end L125
