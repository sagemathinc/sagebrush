import Proofs.Scratch
open Aeneas Aeneas.Std Result
namespace L13
set_option maxHeartbeats 3000000

@[step] theorem getrf_exact (m n : Usize) :
    LuSolve.lu.getrf_work_len m n ⦃ o =>
      optionVal o = represent (min m.val n.val*n.val+S) ⦄ := by
  unfold LuSolve.lu.getrf_work_len
  step*
  cases o with
  | none =>
    simp_all [optionVal,represent,W]
    omega
  | some z =>
    simp_all only [lusolve_branch_some,bind_ok]
    step*
    have hh := checked_add_value z i1
    simp_all [optionVal,represent,W]


@[step] theorem getrs_exact (n r : Usize) :
    LuSolve.lu.getrs_work_len n r ⦃ o =>
      optionVal o = represent (n.val*r.val+S) ⦄ := by
  unfold LuSolve.lu.getrs_work_len
  step*
  cases o with
  | none =>
    simp_all [optionVal,represent,W]
    omega
  | some z =>
    simp_all only [lusolve_branch_some,bind_ok]
    step*
    have hh := checked_add_value z i
    simp_all [optionVal,represent,W]


end L13
