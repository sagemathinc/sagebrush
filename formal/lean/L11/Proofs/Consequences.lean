import Proofs.Pivots
open Aeneas Aeneas.Std Result
namespace L11
set_option maxHeartbeats 4000000

private theorem head_trans_perm {α : Type} [Inhabited α] (x : α) (v : List α) (j : Nat) (hj : j<v.length) :
    (v[j]! :: v.set j x).Perm (x::v) := by
  have h1 := List.set_perm_cons_eraseIdx hj x
  have h2 : (v[j]! :: v.eraseIdx j).Perm v := by
    simpa only [getElem!_pos v j hj] using List.getElem_cons_eraseIdx_perm hj
  exact (List.Perm.cons _ h1).trans ((List.Perm.swap _ _ _).trans (List.Perm.cons _ h2))

theorem trans_perm {α : Type} [Inhabited α] (v : List α) (i j : Nat)
    (hi : i<v.length) (hj : j<v.length) : (trans v i j).Perm v := by
  induction v generalizing i j with
  | nil => simp at hi
  | cons x v ih =>
    cases i with
    | zero =>
      cases j with
      | zero => simp
      | succ j => simpa [trans] using head_trans_perm x v j (by simpa using hj)
    | succ i =>
      cases j with
      | zero => simpa [trans] using head_trans_perm x v i (by simpa using hi)
      | succ j => simpa [trans] using List.Perm.cons x (ih i j (by simpa using hi) (by simpa using hj))

theorem rowRun_perm {α : Type} [Inhabited α] (ld i p n j : Nat) (v : List α)
    (hs : ∀ q, j ≤ q → q < j+n → i+q*ld<v.length ∧ p+q*ld<v.length) :
    (rowRun ld i p n j v).Perm v := by
  induction n generalizing j v with
  | zero => exact List.Perm.refl _
  | succ n ih =>
    have hb := hs j (by omega) (by omega)
    exact (ih (j+1) (trans v (i+j*ld) (p+j*ld)) (by intro q hq hqn; simpa using hs q (by omega) (by omega))).trans (trans_perm v _ _ hb.1 hb.2)

theorem rowRun_frame {α : Type} [Inhabited α] (ld i p n j z : Nat) (v : List α)
    (hs : ∀ q, j ≤ q → q < j+n → z≠i+q*ld ∧ z≠p+q*ld) :
    (rowRun ld i p n j v)[z]! = v[z]! := by
  induction n generalizing j v with
  | zero => rfl
  | succ n ih =>
    have hb := hs j (by omega) (by omega)
    exact (ih (j+1) _ (by intro q hq hqn; exact hs q (by omega) (by omega))).trans (trans_frame v _ _ _ hb.1 hb.2)

theorem pivotRun_perm {α : Type} [Inhabited α] (piv : List Usize) (n k : Nat) (v : List α)
    (hs : ∀ q, k ≤ q → q < k+n → q<v.length ∧ piv[q]!.val<v.length) :
    (pivotRun piv n k v).Perm v := by
  induction n generalizing k v with
  | zero => exact List.Perm.refl _
  | succ n ih =>
    have hb := hs k (by omega) (by omega)
    exact (ih (k+1) (trans v k piv[k]!.val) (by intro q hq hqn; simpa using hs q (by omega) (by omega))).trans (trans_perm v _ _ hb.1 hb.2)

theorem pivotRun_frame {α : Type} [Inhabited α] (piv : List Usize) (n k z : Nat) (v : List α)
    (hs : ∀ q, k ≤ q → q < k+n → z≠q ∧ z≠piv[q]!.val) :
    (pivotRun piv n k v)[z]! = v[z]! := by
  induction n generalizing k v with
  | zero => rfl
  | succ n ih =>
    have hb := hs k (by omega) (by omega)
    exact (ih (k+1) _ (by intro q hq hqn; exact hs q (by omega) (by omega))).trans (trans_frame v _ _ _ hb.1 hb.2)

@[step] theorem swap_rows_self {α : Type} [Inhabited α] (a : Slice α) (ld cols i : Usize) :
    SwapRows.lu.swap_rows a ld cols i i ⦃ b => b=a ⦄ := by
  simp [SwapRows.lu.swap_rows,WP.spec_ok]

@[step] theorem swap_rows_zero {α : Type} [Inhabited α] (a : Slice α) (ld i p : Usize) :
    SwapRows.lu.swap_rows a ld 0#usize i p ⦃ b => b=a ⦄ := by
  apply WP.spec_mono (swap_rows_exact a ld 0#usize i p (by simp))
  intro b hb
  apply Slice.ext
  simpa [rowRun] using hb

@[step] theorem laswp_zero {α : Type} [Inhabited α] (a : Slice α) (ld : Usize) (piv : Slice Usize) (k0 k1 : Usize) :
    Laswp.lu.laswp a ld 0#usize piv k0 k1 ⦃ b => b=a ⦄ := by
  apply WP.spec_mono (laswp_exact a ld 0#usize piv k0 k1 (by simp) (by simp))
  intro b hb
  apply Slice.ext
  simpa [columnRun] using hb

end L11
