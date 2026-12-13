import Proofs.Reduction
open Aeneas Aeneas.Std Result
namespace L15

/-- Composition of the two actual extracted roots, not a replacement reducer. -/
def construct_and_reduce (p : U32) (x : U64) : Result U64 := do
  let red ← Engine.spelim.Red.new p
  Engine.spelim.Red.rem red x

@[step] theorem composition_exact (p : U32) (x : U64) (hp : 2≤p.val) :
  construct_and_reduce p x ⦃ y => y.val=x.val%p.val ∧ y.val<p.val ⦄ := by
  unfold construct_and_reduce
  step*

theorem constructor_one :
  Engine.spelim.Red.new (1#u32) ⦃ red => red.p.val=1 ∧ red.r.val=0 ⦄ := by
  apply WP.spec_mono (constructor_wrapped (1#u32) (by scalar_tac))
  intro red h
  simpa [B] using h

theorem composition_zero (p : U32) (hp : 2≤p.val) :
  construct_and_reduce p (0#u64) ⦃ y => y.val=0 ⦄ := by
  apply WP.spec_mono (composition_exact p (0#u64) hp)
  intro y h
  simpa using h.1

theorem composition_below (p : U32) (x : U64) (hp : 2≤p.val) (hx : x.val<p.val) :
  construct_and_reduce p x ⦃ y => y=x ⦄ := by
  apply WP.spec_mono (composition_exact p x hp)
  intro y h
  apply UScalar.val_eq_imp
  simpa [Nat.mod_eq_of_lt hx] using h.1

theorem composition_at_modulus (p : U32) (x : U64) (hp : 2≤p.val) (hx : x.val=p.val) :
  construct_and_reduce p x ⦃ y => y.val=0 ⦄ := by
  apply WP.spec_mono (composition_exact p x hp)
  intro y h
  simpa [hx] using h.1

theorem word_product_fit (x r : Nat) (hx : x<B) (hr : r<B) :
  x*r<B*B ∧ x*r/B<B := by
  have hB : 0<B := by norm_num[B]
  have hm : x*r<B*B := by nlinarith
  exact ⟨hm,(Nat.div_lt_iff_lt_mul hB).2 hm⟩

theorem subtraction_safety (p x r : Nat) (hp : 0<p) (hx : x<B) (hr : r=B/p) :
  let q := x*r/B
  q*p≤x ∧ q*p<B ∧ x-q*p<B ∧
  (p≤x-q*p → p≤x-q*p ∧ x-q*p-p<B) := by
  have h := reciprocal_bounds p x r hp hx hr
  dsimp only
  omega

end L15
