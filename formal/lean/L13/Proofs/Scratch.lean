import Proofs.Options
open Aeneas Aeneas.Std Result
namespace L13

@[step] theorem potrf_scratch : Potrf.gemm.scratch_len ⦃ s => s.val = S ⦄ := by
  unfold Potrf.gemm.scratch_len
  simp only [Potrf.gemm.MC,Potrf.gemm.NC,Potrf.gemm.KC]
  step*

@[step] theorem potrs_scratch : Potrs.gemm.scratch_len ⦃ s => s.val = S ⦄ := by
  unfold Potrs.gemm.scratch_len
  simp only [Potrs.gemm.MC,Potrs.gemm.NC,Potrs.gemm.KC]
  step*

@[step] theorem lusolve_scratch : LuSolve.gemm.scratch_len ⦃ s => s.val = S ⦄ := by
  unfold LuSolve.gemm.scratch_len
  simp only [LuSolve.gemm.MC,LuSolve.gemm.NC,LuSolve.gemm.KC]
  step*

end L13
