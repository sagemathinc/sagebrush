import Aeneas
import Engine.Funs
open Aeneas Aeneas.Std Result ControlFlow
namespace L86
set_option maxHeartbeats 1000000

/-! Support facts about the pinned backend's `Result` (no new trust: proved from its definitions). -/

/-- A total-correctness triple yields an explicit `ok` equation. -/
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

theorem ok_ne_div {α : Type} (v : α) : (ok v : Result α) ≠ div := by
  intro h
  have := congrArg Result.match h
  simp at this

theorem u64_val_ne_zero {b : Std.U64} (hb : b.val ≠ 0) : b ≠ 0#u64 := by
  intro h
  apply hb
  rw [h]
  rfl

/-- The gcd recursion step used by the loop, on natural numbers. -/
theorem gcd_step (a b : Nat) : Nat.gcd b (a % b) = Nat.gcd a b := by
  rw [Nat.gcd_comm b (a % b), ← Nat.gcd_rec, Nat.gcd_comm]

/-! The 11 approved statements. -/

theorem gcd_u64_loop_body_spec (a b : Std.U64) :
    (b.val = 0 → coprime.gcd_u64_loop.body a b = ok (done a)) ∧
    (b.val ≠ 0 → ∃ r : Std.U64, r.val = a.val % b.val ∧ r.val < b.val ∧
      coprime.gcd_u64_loop.body a b = ok (cont (b, r))) := by
  constructor
  · intro hb
    have h0 : b = 0#u64 := by rw [UScalar.eq_equiv]; simpa using hb
    subst h0
    simp [coprime.gcd_u64_loop.body]
  · intro hb
    obtain ⟨r, hr, hrv⟩ := spec_eq_ok (U64.rem_spec a hb)
    refine ⟨r, hrv, by rw [hrv]; exact Nat.mod_lt _ (Nat.pos_of_ne_zero hb), ?_⟩
    have hne : (b != 0#u64) = true := by simpa using u64_val_ne_zero hb
    simp only [coprime.gcd_u64_loop.body, hne, ite_true, hr, bind_ok]

theorem gcd_u64_loop_spec (a b : Std.U64) :
    coprime.gcd_u64_loop a b ⦃ g => g.val = Nat.gcd a.val b.val ⦄ := by
  unfold coprime.gcd_u64_loop
  apply loop.spec_decr_nat
    (fun s : Std.U64 × Std.U64 => s.2.val)
    (fun s => Nat.gcd s.1.val s.2.val = Nat.gcd a.val b.val)
  · rintro ⟨x, y⟩ hinv
    dsimp only at hinv ⊢
    by_cases hy : y.val = 0
    · rw [(gcd_u64_loop_body_spec x y).1 hy, WP.spec_ok]
      dsimp only
      rw [← hinv, hy, Nat.gcd_zero_right]
    · obtain ⟨r, hrv, hlt, heq⟩ := (gcd_u64_loop_body_spec x y).2 hy
      rw [heq, WP.spec_ok]
      dsimp only
      exact ⟨by rw [hrv, gcd_step, hinv], hlt⟩
  · rfl

theorem gcd_u64_spec (a b : Std.U64) :
    coprime.gcd_u64 a b ⦃ g => g.val = Nat.gcd a.val b.val ⦄ :=
  gcd_u64_loop_spec a b

theorem gcd_u64_ok (a b : Std.U64) :
    ∃ g : Std.U64, coprime.gcd_u64 a b = ok g ∧ g.val = Nat.gcd a.val b.val :=
  spec_eq_ok (gcd_u64_spec a b)

theorem gcd_u64_never_fails (a b : Std.U64) :
    (∀ e, coprime.gcd_u64 a b ≠ fail e) ∧ coprime.gcd_u64 a b ≠ div := by
  obtain ⟨g, hg, -⟩ := gcd_u64_ok a b
  rw [hg]
  exact ⟨fun e => ok_ne_fail g e, ok_ne_div g⟩

theorem gcd_u64_zero_zero :
    coprime.gcd_u64 0#u64 0#u64 = ok 0#u64 := by
  obtain ⟨g, hg, hv⟩ := gcd_u64_ok 0#u64 0#u64
  rw [hg]
  congr 1
  rw [UScalar.eq_equiv]
  simpa using hv

theorem gcd_u64_zero_left (n : Std.U64) :
    coprime.gcd_u64 0#u64 n = ok n := by
  obtain ⟨g, hg, hv⟩ := gcd_u64_ok 0#u64 n
  rw [hg]
  congr 1
  rw [UScalar.eq_equiv]
  simpa using hv

theorem gcd_u64_zero_right (n : Std.U64) :
    coprime.gcd_u64 n 0#u64 = ok n := by
  obtain ⟨g, hg, hv⟩ := gcd_u64_ok n 0#u64
  rw [hg]
  congr 1
  rw [UScalar.eq_equiv]
  simpa using hv

theorem gcd_u64_greatest (a b : Std.U64) :
    coprime.gcd_u64 a b ⦃ g => g.val ∣ a.val ∧ g.val ∣ b.val ∧ ∀ d : Nat, d ∣ a.val → d ∣ b.val → d ∣ g.val ⦄ := by
  apply WP.spec_mono (gcd_u64_spec a b)
  intro g hg
  rw [hg]
  exact ⟨Nat.gcd_dvd_left _ _, Nat.gcd_dvd_right _ _, fun d ha hb => Nat.dvd_gcd ha hb⟩

theorem gcd_u64_eq_zero_iff (a b : Std.U64) :
    coprime.gcd_u64 a b ⦃ g => (g.val = 0 ↔ a.val = 0 ∧ b.val = 0) ⦄ := by
  apply WP.spec_mono (gcd_u64_spec a b)
  intro g hg
  rw [hg]
  exact Nat.gcd_eq_zero_iff

theorem gcd_u64_comm (a b : Std.U64) :
    coprime.gcd_u64 a b = coprime.gcd_u64 b a := by
  obtain ⟨g, hg, hv⟩ := gcd_u64_ok a b
  obtain ⟨g', hg', hv'⟩ := gcd_u64_ok b a
  rw [hg, hg']
  congr 1
  rw [UScalar.eq_equiv, hv, hv', Nat.gcd_comm]

/-! Extra, non-required: a u64::MAX witness. -/

theorem gcd_u64_max_witness :
    coprime.gcd_u64 18446744073709551615#u64 18446744073709551614#u64 = ok 1#u64 := by
  obtain ⟨g, hg, hv⟩ := gcd_u64_ok 18446744073709551615#u64 18446744073709551614#u64
  rw [hg]
  congr 1
  rw [UScalar.eq_equiv]
  simp only [hv]
  norm_num

end L86
