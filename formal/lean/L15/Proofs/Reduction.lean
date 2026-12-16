import Proofs.Correction
open Aeneas Aeneas.Std Result
namespace L15
set_option maxHeartbeats 400000
@[step] theorem reduction_exact (red : Engine.spelim.Red) (x : U64)
    (hp : 2≤red.p.val) (hr : red.r.val=B/red.p.val) :
    red.rem x ⦃ y => y.val=x.val%red.p.val ∧ y.val<red.p.val ⦄ := by
  have hx : x.val < B := x.bv.isLt
  have hbounds := reciprocal_bounds red.p.val x.val red.r.val (by omega) hx hr
  unfold Engine.spelim.Red.rem
  step*
  have hi : i.val=x.val := by simpa only [i_post,U64.cast_U128_val_eq]
  have hi1 : i1.val=red.r.val := by simpa only [i1_post,U64.cast_U128_val_eq]
  have hprod : i2.val=x.val*red.r.val := by simpa only [hi,hi1] using i2_post
  have hq : q.val=x.val*red.r.val/B := by
    rw [q_post]
    simp only [UScalar.cast_val_eq,UScalarTy.numBits,i3_post,Nat.shiftRight_eq_div_pow,hprod,B]
    apply Nat.mod_eq_of_lt
    apply (Nat.div_lt_iff_lt_mul (by positivity : 0<2^64)).2
    have hh : i2.val<2^128 := i2.bv.isLt
    rw [hprod] at hh
    norm_num at hh ⊢
    exact hh
  have ht : t.val=x.val-(x.val*red.r.val/B)*red.p.val := by simpa only [i4_post,hq] using t_post
  have hsmall : t.val<2*red.p.val := by simpa [ht] using hbounds.2
  have hc := corrected_mod red.p.val x.val (x.val*red.r.val/B) (by omega) hbounds.1 hbounds.2
  apply WP.spec_mono (correction_exact t red.p hsmall)
  intro y hy
  have hm : (if red.p.val≤t.val then t.val-red.p.val else t.val)=x.val%red.p.val := by
    simpa only [ht] using hc.1
  exact ⟨hy.1.trans hm,hy.2⟩
end L15
