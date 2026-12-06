import Proofs.Options
open Aeneas Aeneas.Std Result
namespace L12
set_option maxHeartbeats 3000000

@[step] theorem span_exact (r c d : Usize) :
    Span.gemm.span r c d ⦃ o => optionVal o = spanValue r.val c.val d.val ⦄ := by
  unfold Span.gemm.span
  step*
  all_goals simp_all [spanValue, optionVal, represent]
  cases o with
  | none =>
    simp_all [W]
    omega
  | some z =>
    simp_all only [span_branch_some,bind_ok]
    simp only [show ¬ d.val < r.val by omega, ite_false]
    step*
    have hh := checked_add_value z r
    simp_all [optionVal,represent,W]


end L12
