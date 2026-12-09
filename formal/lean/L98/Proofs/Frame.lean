import Aeneas
import Engine.Funs
open Aeneas Aeneas.Std Result
namespace L98
set_option maxHeartbeats 2000000

/-! Support facts (proved from the pinned backend's definitions; no new trust). -/

theorem u64_max_val : U64.max = 2^64 - 1 := by
  simp [U64.max, U64.numBits]

/-- Every usize value is below 2^64 (usize has 32 or 64 bits). -/
theorem usize_lt (x : Std.Usize) : x.val < 2^64 := by
  have h := x.hBounds
  simp only [UScalarTy.Usize_numBits_eq] at h
  cases System.Platform.numBits_eq with
  | inl h32 => rw [h32] at h; omega
  | inr h64 => rw [h64] at h; exact h

/-- The usize-to-u64 cast is lossless. -/
theorem cast_u64_val (x : Std.Usize) : (UScalar.cast .U64 x).val = x.val :=
  UScalar.cast_val_mod_pow_of_inBounds_eq .U64 x (by simpa using usize_lt x)

theorem gcd_cutoff_val : (UScalar.cast .U64 nmod_poly.GCD_CUTOFF).val = 1000 := by
  rw [cast_u64_val]
  unfold nmod_poly.GCD_CUTOFF
  simp

/-- What a checked u64 multiplication returns, in natural numbers. -/
theorem checked_mul_desc (x y : Std.U64) :
    (∀ w, U64.checked_mul x y = some w → w.val = x.val * y.val ∧ x.val * y.val ≤ U64.max) ∧
    (U64.checked_mul x y = none → U64.max < x.val * y.val) := by
  have h := U64.checked_mul_bv_spec x y
  constructor
  · intro w hw
    rw [hw] at h
    exact ⟨h.2.1, h.1⟩
  · intro hn
    rw [hn] at h
    exact h

/-- The returned byte count, as a function of the two lengths. -/
def frameBytes (a b : Nat) : Nat :=
  if min a b = 0 then 8 * max a b else if min a b ≤ 1000 then 8 * min a b else 320 * max a b

theorem frameBytes_comm (a b : Nat) : frameBytes a b = frameBytes b a := by
  unfold frameBytes
  rw [Nat.min_comm, Nat.max_comm]

/-- The extracted function after the casts and the cutoff comparison. -/
theorem gcd_frame_bytes_core (la lb : Std.Usize) :
    ∃ big small : Std.U64, big.val = max la.val lb.val ∧ small.val = min la.val lb.val ∧
      nmod_poly.gcd_frame_bytes la lb =
        ok (if small.val ≤ 1000 then U64.checked_mul (if small.val = 0 then big else small) 8#u64
            else U64.checked_mul big 320#u64) := by
  unfold nmod_poly.gcd_frame_bytes
  by_cases hge : la ≥ lb
  · refine ⟨UScalar.cast .U64 la, UScalar.cast .U64 lb, ?_, ?_, ?_⟩
    · rw [cast_u64_val]; have : lb.val ≤ la.val := hge; omega
    · rw [cast_u64_val]; have : lb.val ≤ la.val := hge; omega
    · simp only [hge, ite_true, lift, bind_ok]
      have hcut : nmod_poly.GCD_CUTOFF.val = 1000 := by unfold nmod_poly.GCD_CUTOFF; simp
      by_cases h1 : lb.val ≤ 1000
      · by_cases h2 : lb.val = 0
        · simp [cast_u64_val, hcut, h1, h2, UScalar.eq_equiv]
        · simp [cast_u64_val, hcut, h1, h2, UScalar.eq_equiv]
      · simp [cast_u64_val, hcut, h1]
  · refine ⟨UScalar.cast .U64 lb, UScalar.cast .U64 la, ?_, ?_, ?_⟩
    · rw [cast_u64_val]; have : ¬ lb.val ≤ la.val := hge; omega
    · rw [cast_u64_val]; have : ¬ lb.val ≤ la.val := hge; omega
    · simp only [hge, ite_false, lift, bind_ok]
      have hcut : nmod_poly.GCD_CUTOFF.val = 1000 := by unfold nmod_poly.GCD_CUTOFF; simp
      by_cases h1 : la.val ≤ 1000
      · by_cases h2 : la.val = 0
        · simp [cast_u64_val, hcut, h1, h2, UScalar.eq_equiv]
        · simp [cast_u64_val, hcut, h1, h2, UScalar.eq_equiv]
      · simp [cast_u64_val, hcut, h1]

/-- Exact description: `ok o`; `some w` carries exactly `frameBytes`, which fits; `none` means it does not. -/
theorem gcd_frame_bytes_desc (la lb : Std.Usize) :
    ∃ o : Option Std.U64, nmod_poly.gcd_frame_bytes la lb = ok o ∧
      (∀ w, o = some w → w.val = frameBytes la.val lb.val ∧ frameBytes la.val lb.val ≤ U64.max) ∧
      (o = none → U64.max < frameBytes la.val lb.val) := by
  obtain ⟨big, small, hb, hs, he⟩ := gcd_frame_bytes_core la lb
  have h8 : (8#u64).val = 8 := by simp
  have h320 : (320#u64).val = 320 := by simp
  have hm8b := checked_mul_desc big 8#u64
  have hm8s := checked_mul_desc small 8#u64
  have hm320 := checked_mul_desc big 320#u64
  rw [h8] at hm8b hm8s
  rw [h320] at hm320
  refine ⟨_, he, ?_, ?_⟩
  · intro w hw
    unfold frameBytes
    rw [← hb, ← hs]
    split_ifs at hw ⊢ <;>
      first
      | (have := hm8b.1 w hw; omega)
      | (have := hm8s.1 w hw; omega)
      | (have := hm320.1 w hw; omega)
      | omega
  · intro hn
    unfold frameBytes
    rw [← hb, ← hs]
    split_ifs at hn ⊢ <;>
      first
      | (have := hm8b.2 hn; omega)
      | (have := hm8s.2 hn; omega)
      | (have := hm320.2 hn; omega)
      | omega

/-- `some`/`none` decided by the fit of `frameBytes`, with the exact value. -/
theorem gcd_frame_bytes_cases (la lb : Std.Usize) :
    (frameBytes la.val lb.val ≤ U64.max →
      ∃ w : Std.U64, nmod_poly.gcd_frame_bytes la lb = ok (some w) ∧ w.val = frameBytes la.val lb.val) ∧
    (U64.max < frameBytes la.val lb.val → nmod_poly.gcd_frame_bytes la lb = ok none) := by
  obtain ⟨o, ho, hs, hn⟩ := gcd_frame_bytes_desc la lb
  constructor
  · intro h
    cases o with
    | none => have := hn rfl; omega
    | some w => exact ⟨w, ho, (hs w rfl).1⟩
  · intro h
    cases o with
    | none => exact ho
    | some w => have := (hs w rfl).2; omega

/-- A concrete result from the value of `frameBytes`. -/
theorem gcd_frame_bytes_eq_some (la lb : Std.Usize) (w : Std.U64) (hw : w.val = frameBytes la.val lb.val) :
    nmod_poly.gcd_frame_bytes la lb = ok (some w) := by
  have hb : w.val < 2^64 := by have := w.hBounds; simpa using this
  obtain ⟨w', h', hv⟩ := (gcd_frame_bytes_cases la lb).1 (by rw [u64_max_val]; omega)
  rw [h']
  congr 2
  rw [UScalar.eq_equiv, hv, hw]

/-! The 16 approved statements. -/

theorem gcd_frame_bytes_ok (la lb : Std.Usize) :
    ∃ o : Option Std.U64, nmod_poly.gcd_frame_bytes la lb = ok o := by
  obtain ⟨o, ho, -⟩ := gcd_frame_bytes_desc la lb
  exact ⟨o, ho⟩

theorem gcd_frame_bytes_zero (la lb : Std.Usize) (hz : min la.val lb.val = 0) :
    nmod_poly.gcd_frame_bytes la lb ⦃ o =>
      (8 * max la.val lb.val ≤ U64.max → ∃ w : Std.U64, o = some w ∧ w.val = 8 * max la.val lb.val) ∧
      (U64.max < 8 * max la.val lb.val → o = none) ⦄ := by
  have hF : frameBytes la.val lb.val = 8 * max la.val lb.val := by unfold frameBytes; rw [if_pos hz]
  obtain ⟨o, ho, hs, hn⟩ := gcd_frame_bytes_desc la lb
  rw [ho, WP.spec_ok]
  rw [hF] at hs hn
  constructor
  · intro h
    cases o with
    | none => have := hn rfl; omega
    | some w => exact ⟨w, rfl, (hs w rfl).1⟩
  · intro h
    cases o with
    | none => rfl
    | some w => have := (hs w rfl).2; omega

theorem gcd_frame_bytes_small (la lb : Std.Usize) (hpos : 0 < min la.val lb.val)
    (hle : min la.val lb.val ≤ 1000) :
    ∃ w : Std.U64, nmod_poly.gcd_frame_bytes la lb = ok (some w) ∧ w.val = 8 * min la.val lb.val := by
  have hF : frameBytes la.val lb.val = 8 * min la.val lb.val := by
    unfold frameBytes; rw [if_neg (by omega), if_pos hle]
  rw [← hF]
  apply (gcd_frame_bytes_cases la lb).1
  rw [hF, u64_max_val]
  omega

theorem gcd_frame_bytes_large (la lb : Std.Usize) (hgt : 1000 < min la.val lb.val) :
    nmod_poly.gcd_frame_bytes la lb ⦃ o =>
      (320 * max la.val lb.val ≤ U64.max → ∃ w : Std.U64, o = some w ∧ w.val = 320 * max la.val lb.val) ∧
      (U64.max < 320 * max la.val lb.val → o = none) ⦄ := by
  have hF : frameBytes la.val lb.val = 320 * max la.val lb.val := by
    unfold frameBytes; rw [if_neg (by omega), if_neg (by omega)]
  obtain ⟨o, ho, hs, hn⟩ := gcd_frame_bytes_desc la lb
  rw [ho, WP.spec_ok]
  rw [hF] at hs hn
  constructor
  · intro h
    cases o with
    | none => have := hn rfl; omega
    | some w => exact ⟨w, rfl, (hs w rfl).1⟩
  · intro h
    cases o with
    | none => rfl
    | some w => have := (hs w rfl).2; omega

theorem gcd_frame_bytes_none_iff (la lb : Std.Usize) :
    nmod_poly.gcd_frame_bytes la lb ⦃ o =>
      (o = none ↔ (min la.val lb.val = 0 ∧ U64.max < 8 * max la.val lb.val) ∨
                  (1000 < min la.val lb.val ∧ U64.max < 320 * max la.val lb.val)) ⦄ := by
  obtain ⟨o, ho, hs, hn⟩ := gcd_frame_bytes_desc la lb
  rw [ho, WP.spec_ok]
  have key : (U64.max < frameBytes la.val lb.val) ↔
      ((min la.val lb.val = 0 ∧ U64.max < 8 * max la.val lb.val) ∨
       (1000 < min la.val lb.val ∧ U64.max < 320 * max la.val lb.val)) := by
    unfold frameBytes
    rw [u64_max_val]
    split_ifs <;> omega
  rw [← key]
  cases o with
  | none => simp only [true_iff]; exact hn rfl
  | some w => simp only [reduceCtorEq, false_iff, not_lt]; exact (hs w rfl).2

theorem gcd_frame_bytes_comm (la lb : Std.Usize) :
    nmod_poly.gcd_frame_bytes la lb = nmod_poly.gcd_frame_bytes lb la := by
  obtain ⟨o, ho, hs, hn⟩ := gcd_frame_bytes_desc la lb
  obtain ⟨o', ho', hs', hn'⟩ := gcd_frame_bytes_desc lb la
  rw [ho, ho']
  rw [frameBytes_comm] at hs hn
  cases o with
  | none =>
    cases o' with
    | none => rfl
    | some w' => have := hn rfl; have := (hs' w' rfl).2; omega
  | some w =>
    cases o' with
    | none => have := (hs w rfl).2; have := hn' rfl; omega
    | some w' =>
      congr 2
      rw [UScalar.eq_equiv, (hs w rfl).1, (hs' w' rfl).1]

theorem gcd_frame_bytes_some_of_lt (la lb : Std.Usize) (ha : la.val < 2^32) (hb : lb.val < 2^32) :
    nmod_poly.gcd_frame_bytes la lb ⦃ o => o.isSome ⦄ := by
  obtain ⟨o, ho, hs, hn⟩ := gcd_frame_bytes_desc la lb
  rw [ho, WP.spec_ok]
  cases o with
  | none =>
    have h := hn rfl
    unfold frameBytes at h
    rw [u64_max_val] at h
    split_ifs at h <;> omega
  | some w => rfl

theorem gcd_frame_bytes_zero_zero :
    nmod_poly.gcd_frame_bytes 0#usize 0#usize = ok (some 0#u64) := by
  apply gcd_frame_bytes_eq_some
  simp [frameBytes]

theorem gcd_frame_bytes_at_cutoff :
    nmod_poly.gcd_frame_bytes 2000#usize 1000#usize = ok (some 8000#u64) := by
  apply gcd_frame_bytes_eq_some
  simp [frameBytes]

theorem gcd_frame_bytes_past_cutoff :
    nmod_poly.gcd_frame_bytes 1001#usize 2000#usize = ok (some 640000#u64) := by
  apply gcd_frame_bytes_eq_some
  simp [frameBytes]

theorem gcd_frame_bytes_zero_witness :
    nmod_poly.gcd_frame_bytes 0#usize 2000#usize = ok (some 16000#u64) := by
  apply gcd_frame_bytes_eq_some
  simp [frameBytes]

theorem gcd_frame_bytes_some_of_32 (h : System.Platform.numBits = 32) (la lb : Std.Usize) :
    nmod_poly.gcd_frame_bytes la lb ⦃ o => o.isSome ⦄ := by
  have ha := la.hBounds
  have hb := lb.hBounds
  simp only [UScalarTy.Usize_numBits_eq, h] at ha hb
  exact gcd_frame_bytes_some_of_lt la lb ha hb

/-- A usize with a given value, on 64-bit usize. -/
theorem usize_exists_64 (h : System.Platform.numBits = 64) (n : Nat) (hn : n < 2^64) :
    ∃ x : Std.Usize, x.val = n :=
  ⟨Usize.ofNatCore n (by simpa [UScalarTy.Usize_numBits_eq, h] using hn), Usize.ofNatCore_val_eq _⟩

theorem gcd_frame_bytes_zero_last_fit (h : System.Platform.numBits = 64) :
    (∃ la : Std.Usize, la.val = 2^61 - 1) ∧
    ∀ la lb : Std.Usize, la.val = 2^61 - 1 → lb.val = 0 →
      nmod_poly.gcd_frame_bytes la lb = ok (some 18446744073709551608#u64) := by
  refine ⟨usize_exists_64 h _ (by norm_num), ?_⟩
  intro la lb ha hb
  apply gcd_frame_bytes_eq_some
  rw [ha, hb]
  simp [frameBytes]

theorem gcd_frame_bytes_zero_first_overflow (h : System.Platform.numBits = 64) :
    (∃ la : Std.Usize, la.val = 2^61) ∧
    ∀ la lb : Std.Usize, la.val = 2^61 → lb.val = 0 →
      nmod_poly.gcd_frame_bytes la lb = ok none := by
  refine ⟨usize_exists_64 h _ (by norm_num), ?_⟩
  intro la lb ha hb
  apply (gcd_frame_bytes_cases la lb).2
  rw [ha, hb, u64_max_val]
  simp [frameBytes]

theorem gcd_frame_bytes_large_last_fit (h : System.Platform.numBits = 64) :
    (∃ la : Std.Usize, la.val = 57646075230342348) ∧
    ∀ la lb : Std.Usize, la.val = 57646075230342348 → lb.val = 57646075230342348 →
      nmod_poly.gcd_frame_bytes la lb = ok (some 18446744073709551360#u64) := by
  refine ⟨usize_exists_64 h _ (by norm_num), ?_⟩
  intro la lb ha hb
  apply gcd_frame_bytes_eq_some
  rw [ha, hb]
  simp [frameBytes]

theorem gcd_frame_bytes_large_first_overflow (h : System.Platform.numBits = 64) :
    (∃ la : Std.Usize, la.val = 57646075230342349) ∧
    ∀ la lb : Std.Usize, la.val = 57646075230342349 → lb.val = 57646075230342349 →
      nmod_poly.gcd_frame_bytes la lb = ok none := by
  refine ⟨usize_exists_64 h _ (by norm_num), ?_⟩
  intro la lb ha hb
  apply (gcd_frame_bytes_cases la lb).2
  rw [ha, hb, u64_max_val]
  simp [frameBytes]

end L98
