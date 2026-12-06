import Proofs.Workspaces
open Aeneas Aeneas.Std Result
namespace L13
set_option maxHeartbeats 3000000

theorem optionVal_none_iff (o : Option Usize) : optionVal o = none ↔ o = none := by
  cases o <;> simp [optionVal]

theorem optionVal_some_iff (o : Option Usize) (n : Nat) :
    optionVal o = some n ↔ ∃ z, o = some z ∧ z.val = n := by
  cases o <;> simp [optionVal]

theorem optionVal_injective : Function.Injective optionVal := by
  intro a b h
  cases a with
  | none => cases b <;> simp_all [optionVal]
  | some x =>
    cases b with
    | none => simp_all [optionVal]
    | some y =>
      have hv : x.val = y.val := by simpa [optionVal] using h
      have he := UScalar.val_eq_imp x y hv
      rw [he]

theorem potrf_none_iff (n : Usize) :
    Potrf.chol.potrf_work_len n ⦃ o => o = none ↔ W < n.val*n.val+S ⦄ := by
  apply WP.spec_mono (potrf_exact n)
  intro o ho
  rw [← optionVal_none_iff o,ho]
  simp [represent]

theorem potrs_none_iff (n r : Usize) :
    Potrs.chol.potrs_work_len n r ⦃ o => o = none ↔ W < potrsValue n.val r.val ⦄ := by
  apply WP.spec_mono (potrs_exact n r)
  intro o ho
  rw [← optionVal_none_iff o,ho]
  simp [represent,potrsValue]

theorem cond_none_iff (n : Usize) :
    Cond.cond.cond_work_len n ⦃ o => o = none ↔ W < 2*n.val ⦄ := by
  apply WP.spec_mono (cond_exact n)
  intro o ho
  rw [← optionVal_none_iff o,ho]
  simp [represent]

theorem lu_solve_none_iff (n r : Usize) :
    LuSolve.lu.solve_work_len n r ⦃ o =>
      o = none ↔ W < max (n.val*n.val) (n.val*r.val)+S ⦄ := by
  apply WP.spec_mono (lu_solve_exact n r)
  intro o ho
  rw [← optionVal_none_iff o,ho]
  simp [represent]

theorem potrf_empty (n : Usize) (hn : n.val = 0) :
    Potrf.chol.potrf_work_len n ⦃ o => ∃ z, o = some z ∧ z.val = S ⦄ := by
  apply WP.spec_mono (potrf_exact n)
  intro o ho
  apply (optionVal_some_iff o S).1
  have hw : S ≤ W := by dsimp [S,W]; scalar_tac
  simpa [represent,hn,hw] using ho

theorem potrs_empty_n (n r : Usize) (hn : n.val = 0) :
    Potrs.chol.potrs_work_len n r ⦃ o => ∃ z, o = some z ∧ z.val = S ⦄ := by
  apply WP.spec_mono (potrs_exact n r)
  intro o ho
  apply (optionVal_some_iff o S).1
  have hw : S ≤ W := by dsimp [S,W]; scalar_tac
  simpa [represent,hn,hw] using ho

theorem potrs_empty_r (n r : Usize) (hr : r.val = 0) :
    Potrs.chol.potrs_work_len n r ⦃ o => optionVal o = represent (n.val*n.val+S) ⦄ := by
  apply WP.spec_mono (potrs_exact n r)
  intro o ho
  simpa [hr] using ho

theorem cond_empty (n : Usize) (hn : n.val = 0) :
    Cond.cond.cond_work_len n ⦃ o => ∃ z, o = some z ∧ z.val = 0 ⦄ := by
  apply WP.spec_mono (cond_exact n)
  intro o ho
  apply (optionVal_some_iff o 0).1
  simpa [represent,hn] using ho

theorem lu_solve_empty_n (n r : Usize) (hn : n.val = 0) :
    LuSolve.lu.solve_work_len n r ⦃ o => ∃ z, o = some z ∧ z.val = S ⦄ := by
  apply WP.spec_mono (lu_solve_exact n r)
  intro o ho
  apply (optionVal_some_iff o S).1
  have hw : S ≤ W := by dsimp [S,W]; scalar_tac
  simpa [represent,hn,hw] using ho

theorem lu_solve_empty_r (n r : Usize) (hr : r.val = 0) :
    LuSolve.lu.solve_work_len n r ⦃ o => optionVal o = represent (n.val*n.val+S) ⦄ := by
  apply WP.spec_mono (lu_solve_exact n r)
  intro o ho
  simpa [hr] using ho

theorem potrs_capacity (n r : Usize) :
    Potrs.chol.potrs_work_len n r ⦃ o => ∀ z, o = some z →
      z.val = potrsValue n.val r.val ∧ potrsValue n.val r.val ≤ W ⦄ := by
  apply WP.spec_mono (potrs_exact n r)
  intro o ho z hz
  rw [hz] at ho
  have hh : z.val = potrsValue n.val r.val := by
    simp only [optionVal,Option.map_some] at ho
    unfold represent at ho
    split at ho <;> simp_all [potrsValue]
  have hw : z.val ≤ Usize.max := by scalar_tac
  exact ⟨hh,by simpa [← hh,W] using hw⟩

end L13
