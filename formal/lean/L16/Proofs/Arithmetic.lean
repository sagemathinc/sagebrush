import Proofs.Kernel
open Aeneas Aeneas.Std Result
namespace L16

theorem corr_mod (p y : Nat) (hp : 0< p) (hy : y<2*p) :
    corr p y=y%p ∧ corr p y< p := by
  unfold corr
  by_cases h : p≤ y
  · simp only [ite_eq_left h]
    have ht : y-p< p := by omega
    constructor
    · rw [Nat.mod_eq_sub_mod h,Nat.mod_eq_of_lt ht]
    · exact ht
  · have ht : y< p := by omega
    simp [h,Nat.mod_eq_of_lt ht,ht]

theorem modular_bounds (p c a b : Nat) (hp : 0< p) (hpmax : p<2^31)
    (hc : c≤ p) (ha : a< p*p) (hb : b< p) :
    a+c*b<2*(p*p) ∧ a+c*b<2^63 ∧ a+c*b≤ U64.max := by
  have hcb : c*b< p*p := calc
    c*b ≤ p*b := Nat.mul_le_mul_right b hc
    _ < p*p := Nat.mul_lt_mul_of_pos_left hb hp
  have hpp : p*p<2^62 := by nlinarith
  have hy : a+c*b<2*(p*p) := by omega
  have hy63 : a+c*b<2^63 := by omega
  exact ⟨hy,hy63,by scalar_tac⟩

theorem corr_zero (y : Nat) : corr 0 y=y := by simp [corr]
theorem corr_small (p y : Nat) (h : y< p) : corr p y=y := by simp [corr,show ¬p≤ y by omega]
end L16
