import Engine.Funs
import Proofs.Arithmetic
open Aeneas Aeneas.Std Result
namespace L15
set_option maxHeartbeats 3000000
@[step] theorem constructor_wrapped (p : U32) (hp : 0<p.val) :
    Engine.spelim.Red.new p ⦃ red => red.p.val=p.val ∧ red.r.val=(B/p.val)%B ⦄ := by
  unfold Engine.spelim.Red.new
  step*

@[step] theorem constructor_exact (p : U32) (hp : 2≤p.val) :
    Engine.spelim.Red.new p ⦃ red => red.p.val=p.val ∧ red.r.val=B/p.val ⦄ := by
  apply WP.spec_mono (constructor_wrapped p (by omega))
  intro red hr
  have hlt : B/p.val<B := Nat.div_lt_self (by norm_num[B]) (by omega)
  simpa [Nat.mod_eq_of_lt hlt] using hr

end L15
