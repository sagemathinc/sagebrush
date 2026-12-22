import Proofs.Constructor
open Aeneas Aeneas.Std Result
namespace L15
@[step] theorem correction_exact (t p : U64) (h : t.val<2*p.val) :
    (do
      let y ← if t≥p then t-p else ok t
      massert (y<p)
      ok y) ⦃ y =>
        y.val=(if p.val≤t.val then t.val-p.val else t.val) ∧ y.val<p.val ⦄ := by
  by_cases hc : p.val≤t.val
  · have hw : p≤t := by scalar_tac
    simp only [if_pos hw,if_pos hc]
    step*
    all_goals omega
  · have hw : ¬p≤t := by scalar_tac
    simp only [if_neg hw,if_neg hc,bind_ok]
    step*

end L15
