import Proofs.Common
open Aeneas Aeneas.Std Result
namespace L12

theorem cells_below_span (r c d i j : Nat) (hc : 0 < c)
    (hi : i < r) (hj : j < c) :
    i+j*d < (c-1)*d+r := by
  have h := Nat.mul_le_mul_right d (show j ≤ c-1 by omega)
  omega

theorem last_cell_exact (r c d : Nat) (hr : 0 < r) :
    (r-1)+(c-1)*d+1 = (c-1)*d+r := by omega

theorem span_minimal (r c d L : Nat) (hr : 0 < r) (hc : 0 < c)
    (h : ∀ i j, i < r → j < c → i+j*d < L) :
    (c-1)*d+r ≤ L := by
  have hh := h (r-1) (c-1) (by omega) (by omega)
  omega

theorem columns_disjoint (r d i i' j k : Nat) (hd : r ≤ d)
    (hi : i < r) (hjk : j < k) :
    i+j*d < i'+k*d := by
  have hh := Nat.mul_le_mul_right d (show j+1 ≤ k by omega)
  nlinarith

theorem cell_index_injective (r d i i' j k : Nat) (hd : r ≤ d)
    (hi : i < r) (hi' : i' < r) (he : i+j*d = i'+k*d) :
    i = i' ∧ j = k := by
  have hjk : j = k := by
    by_contra h
    rcases lt_or_gt_of_ne h with h | h
    · have := columns_disjoint r d i i' j k hd hi h; omega
    · have := columns_disjoint r d i' i k j hd hi' h; omega
  subst k
  exact ⟨by omega,rfl⟩

theorem workspace_parts (a b : Nat) (h : a*b+S ≤ W) :
    a*b ≤ W ∧ S ≤ W ∧ (a*b+S)-(a*b) = S ∧
    (∀ i, i < a*b → i < a*b+S) ∧
    (∀ j, j < S → a*b+j < a*b+S) := by
  constructor
  · omega
  constructor
  · omega
  constructor
  · omega
  constructor <;> intro i hi <;> omega

end L12
