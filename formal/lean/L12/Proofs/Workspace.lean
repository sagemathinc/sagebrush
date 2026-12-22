import Proofs.Options
open Aeneas Aeneas.Std Result
namespace L12
set_option maxHeartbeats 3000000

@[step] theorem rf_scratch : GetrfWork.gemm.scratch_len ⦃ s => s.val = S ⦄ := by
  unfold GetrfWork.gemm.scratch_len
  simp only [GetrfWork.gemm.MC,GetrfWork.gemm.NC,GetrfWork.gemm.KC]
  step*

@[step] theorem rs_scratch : GetrsWork.gemm.scratch_len ⦃ s => s.val = S ⦄ := by
  unfold GetrsWork.gemm.scratch_len
  simp only [GetrsWork.gemm.MC,GetrsWork.gemm.NC,GetrsWork.gemm.KC]
  step*

@[step] theorem getrf_exact (m n : Usize) :
    GetrfWork.lu.getrf_work_len m n ⦃ o =>
      optionVal o = represent (min m.val n.val*n.val+S) ⦄ := by
  unfold GetrfWork.lu.getrf_work_len
  step*
  cases o with
  | none =>
    simp_all [optionVal,represent,W]
    omega
  | some z =>
    simp_all only [getrfwork_branch_some,bind_ok]
    step*
    have hh := checked_add_value z i1
    simp_all [optionVal,represent,W]


@[step] theorem getrs_exact (n r : Usize) :
    GetrsWork.lu.getrs_work_len n r ⦃ o =>
      optionVal o = represent (n.val*r.val+S) ⦄ := by
  unfold GetrsWork.lu.getrs_work_len
  step*
  cases o with
  | none =>
    simp_all [optionVal,represent,W]
    omega
  | some z =>
    simp_all only [getrswork_branch_some,bind_ok]
    step*
    have hh := checked_add_value z i
    simp_all [optionVal,represent,W]


end L12
