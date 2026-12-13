import Proofs.Kernel
open Aeneas Aeneas.Std Result
namespace L22

theorem success_iff (a b : Usize) :
    (Engine.nmod_poly.mul_table_len a b ⦃ _ => True ⦄) ↔
      ZeroBranch a b ∨ a.val+b.val≤ Usize.max := by
  by_cases hz : ZeroBranch a b
  · simp [zero_exact a b hz,hz]
  · by_cases hf : a.val+b.val≤ Usize.max
    · have hs : Engine.nmod_poly.mul_table_len a b ⦃ _ => True ⦄ := by
        apply WP.spec_mono (positive_exact a b hz hf)
        intro r hr
        exact True.intro
      simp [hz,hf,hs]
    · simp [checked_overflow a b hz (by omega),hz,hf]

theorem allocatable_lengths_fit (a b : Usize)
    (ha : a.val*8≤ Usize.max/2) (hb : b.val*8≤ Usize.max/2) : a.val+b.val≤ Usize.max := by omega

theorem support_index (a b : Usize) (i j : Nat) (hi : i< a.val) (hj : j< b.val) :
    i+j< Length a b := by unfold Length; omega

theorem zero_symmetric (a b : Usize) : ZeroBranch a b ↔ ZeroBranch b a := by
  unfold ZeroBranch
  omega

theorem actual_symmetric (a b : Usize) :
    Engine.nmod_poly.mul_table_len a b=Engine.nmod_poly.mul_table_len b a := by
  rw [full_equation,full_equation]
  simp only [zero_symmetric a b,Nat.add_comm]
end L22
