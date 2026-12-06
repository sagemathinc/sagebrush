import Proofs.Common
open Aeneas Aeneas.Std Result
namespace L14
set_option maxHeartbeats 3000000
@[step] theorem span_exact (s n c : U64) (f : Facts) :
  Bound.boundary.span s n f c ⦃ o => pairVal o = spanValue s.val n.val f c.val ⦄ := by
  unfold Bound.boundary.span
  step*
  all_goals simp_all [spanValue,good,pairVal,U]
  cases o with
  | none =>
    simp_all [spanValue,good,pairVal,U]
  | some z =>
    simp_all only [branch_some,bind_ok]
    step*
    simp_all [spanValue,good,pairVal,U]
    simp only [show 0 < s.val by omega,true_and]
@[step] theorem region_exact (s n : U64) (f : Facts) :
  Bound.boundary.region s n f ⦃ o => pairVal o = spanValue s.val n.val f f.max_len.val ⦄ := by
  unfold Bound.boundary.region
  step*
end L14
