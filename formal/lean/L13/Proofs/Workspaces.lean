import Proofs.LuDependencies
import Proofs.Arithmetic
open Aeneas Aeneas.Std Result
namespace L13
set_option maxHeartbeats 4000000

@[step] theorem potrf_exact (n : Usize) :
    Potrf.chol.potrf_work_len n ⦃ o => optionVal o = represent (n.val*n.val+S) ⦄ := by
  unfold Potrf.chol.potrf_work_len
  step*
  cases o with
  | none =>
    simp_all [optionVal,represent,W]
    omega
  | some z =>
    simp_all only [potrf_branch_some,bind_ok]
    step*
    have hh := checked_add_value z i
    simp_all [optionVal,represent,W]

@[step] theorem cond_exact (n : Usize) :
    Cond.cond.cond_work_len n ⦃ o => optionVal o = represent (2*n.val) ⦄ := by
  unfold Cond.cond.cond_work_len
  step*
  have hh := checked_mul_value n (2#usize)
  simpa [Nat.mul_comm] using hh

@[step] theorem potrs_exact (n r : Usize) :
    Potrs.chol.potrs_work_len n r ⦃ o =>
      optionVal o = represent (n.val*n.val+(n.val*r.val)*2+S) ⦄ := by
  unfold Potrs.chol.potrs_work_len
  step*
  cases o with
  | none =>
    simp_all [optionVal,represent,W]
    omega
  | some z =>
    simp_all only [potrs_branch_some,bind_ok]
    step*
    cases o1 with
    | none =>
      simp_all [optionVal,represent,W]
      omega
    | some z1 =>
      simp_all only [potrs_branch_some,bind_ok]
      step*
      cases o2 with
      | none =>
        simp_all [optionVal,represent,W]
        omega
      | some z2 =>
        simp_all only [potrs_branch_some,bind_ok]
        step*
        cases o3 with
        | none =>
          simp_all [optionVal,represent,W]
          omega
        | some z3 =>
          simp_all only [potrs_branch_some,bind_ok]
          step*
          have hh := checked_add_value z3 i
          simp_all [optionVal,represent,W]

@[step] theorem lu_solve_exact (n r : Usize) :
    LuSolve.lu.solve_work_len n r ⦃ o =>
      optionVal o = represent (max (n.val*n.val) (n.val*r.val)+S) ⦄ := by
  unfold LuSolve.lu.solve_work_len
  step*
  cases o with
  | none =>
    simp_all [optionVal,represent,W]
    have hm := max_lengths n.val r.val S
    omega
  | some z =>
    simp_all only [lusolve_branch_some,bind_ok]
    step*
    cases o1 with
    | none =>
      simp_all [optionVal,represent,W]
      have hm := max_lengths n.val r.val S
      omega
    | some z1 =>
      simp_all only [lusolve_branch_some,bind_ok]
      step*
      simp_all [optionVal,represent,W]
      have hm := max_lengths n.val r.val S
      omega

end L13
