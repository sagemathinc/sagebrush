import Proofs.Common
open Aeneas Aeneas.Std Result
namespace L13

def potrsValue (n r : Nat) : Nat := n*n+(n*r)*2+S
def fiveMax (n r : Nat) : Nat :=
  max (max (max (max (n*n+S) (n*r+S)) (n*n+S)) (potrsValue n r)) (2*n)

theorem potrs_formula (n r : Nat) : potrsValue n r = n*n+2*n*r+S := by
  unfold potrsValue
  ring

theorem square_scratch_ge_twice (n : Nat) : 2*n ≤ n*n+S := by
  by_cases hn : n ≤ 1
  · rcases (show n = 0 ∨ n = 1 by omega) with rfl | rfl <;> norm_num [S]
  · have hh := Nat.mul_le_mul_right n (show 2 ≤ n by omega)
    omega

theorem potrs_dominates (n r : Nat) :
    n*n+S ≤ potrsValue n r ∧ n*r+S ≤ potrsValue n r ∧ 2*n ≤ potrsValue n r := by
  have h := square_scratch_ge_twice n
  dsimp [potrsValue]
  omega

theorem five_max_exact (n r : Nat) : fiveMax n r = potrsValue n r := by
  have h := potrs_dominates n r
  dsimp [fiveMax]
  omega

theorem factor_copy_formula (n r : Nat) :
    n*n+fiveMax n r = 2*n*n+2*n*r+S := by
  rw [five_max_exact,potrs_formula]
  ring

theorem all_helpers_fit_iff (n r : Nat) :
    (n*n+S ≤ W ∧ n*r+S ≤ W ∧ n*n+S ≤ W ∧ potrsValue n r ≤ W ∧ 2*n ≤ W) ↔
    potrsValue n r ≤ W := by
  have h := potrs_dominates n r
  omega

theorem copied_workspace_fit (n r : Nat) (h : n*n+fiveMax n r ≤ W) :
    n*n ≤ W ∧ potrsValue n r ≤ W ∧
    n*n+2*n*r+S ≤ W ∧ 2*n*n+2*n*r+S ≤ W := by
  rw [factor_copy_formula] at h
  rw [potrs_formula]
  constructor
  · nlinarith
  constructor
  · nlinarith
  constructor <;> nlinarith

theorem potrs_blocks (n r : Nat) (h : potrsValue n r ≤ W) :
    potrsValue n r = n*n+n*r+n*r+S ∧
    (∀ i, i < n*n → i < potrsValue n r ∧ i ≤ W) ∧
    (∀ i, i < n*r → n*n+i < potrsValue n r ∧ n*n+i ≤ W) ∧
    (∀ i, i < n*r → n*n+n*r+i < potrsValue n r ∧ n*n+n*r+i ≤ W) ∧
    (∀ i, i < S → n*n+n*r+n*r+i < potrsValue n r ∧ n*n+n*r+n*r+i ≤ W) := by
  dsimp [potrsValue] at *
  constructor
  · omega
  constructor
  · intro i hi; omega
  constructor
  · intro i hi; omega
  constructor
  · intro i hi; omega
  · intro i hi; omega

theorem max_lengths (a b s : Nat) :
    a*max a b+s = max (a*a+s) (a*b+s) := by
  rcases le_total a b with h | h
  · have hh := Nat.mul_le_mul_left a h
    rw [max_eq_right h,max_eq_right (show a*a+s ≤ a*b+s by omega)]
  · have hh := Nat.mul_le_mul_left a h
    rw [max_eq_left h,max_eq_left (show a*b+s ≤ a*a+s by omega)]

end L13

namespace L13

theorem dense_cell_below (rows cols i j : Nat) (hi : i < rows) (hj : j < cols) :
    i+j*rows < rows*cols := by
  have hh := Nat.mul_le_mul_left rows (show j+1 ≤ cols by omega)
  nlinarith

theorem potrs_matrix_offsets (n r i j : Nat) (hi : i < n) (hj : j < r)
    (h : potrsValue n r ≤ W) :
    n*n+(i+j*n) < potrsValue n r ∧ n*n+(i+j*n) ≤ W ∧
    n*n+n*r+(i+j*n) < potrsValue n r ∧ n*n+n*r+(i+j*n) ≤ W := by
  have hc := dense_cell_below n r i j hi hj
  have hb := potrs_blocks n r h
  exact ⟨(hb.2.2.1 _ hc).1,(hb.2.2.1 _ hc).2,
    (hb.2.2.2.1 _ hc).1,(hb.2.2.2.1 _ hc).2⟩

end L13
