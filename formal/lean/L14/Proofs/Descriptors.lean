import Proofs.Regions
open Aeneas Aeneas.Std Result
namespace L14
set_option maxHeartbeats 3000000

def descriptorValue (d w : Nat) (f : Facts) : Option (Nat × Nat) :=
  if d % 4 = 0 then spanValue d (w*4) f f.max_len.val else none

@[step] theorem desc_region_of_exact (d : U64) (w : Usize) (f : Facts)
    (hw : w.val*4 ≤ W) :
    Bound.boundary.desc_region_of d w f ⦃ o => pairVal o = descriptorValue d.val w.val f ⦄ := by
  unfold Bound.boundary.desc_region_of
  step*
  all_goals simp_all [descriptorValue,pairVal]

@[step] theorem desc_region_exact (d : U64) (f : Facts) :
    Bound.boundary.desc_region d f ⦃ o => pairVal o = descriptorValue d.val 11 f ⦄ := by
  unfold Bound.boundary.desc_region
  simp only [Bound.boundary.DESC_WORDS]
  step*

end L14

namespace L14
open Aeneas Aeneas.Std Result

theorem rem_four_zero (d : U64) (hd : d.val % 4 = 0) :
  (d % (4#u64) : Result U64) = Result.ok (0#u64) := by
  apply spec_to_eq
  apply WP.spec_mono (U64.rem_spec d (y := (4#u64)) (by scalar_tac))
  intro z hz
  apply UScalar.val_eq_imp
  simpa [hd] using hz

theorem desc_misaligned (d : U64) (w : Usize) (f : Facts) (hd : d.val % 4 ≠ 0) :
  Bound.boundary.desc_region_of d w f ⦃ o => o = none ⦄ := by
  unfold Bound.boundary.desc_region_of
  step*
  all_goals simp_all

theorem desc_checked_overflow (d : U64) (w : Usize) (f : Facts)
    (hd : d.val % 4 = 0) (hw : W < w.val*4) :
  Bound.boundary.desc_region_of d w f = .fail .integerOverflow := by
  have hb : ¬ w.val*4 < 2^UScalarTy.Usize.numBits := by
    dsimp [W] at hw
    scalar_tac
  unfold Bound.boundary.desc_region_of
  rw [rem_four_zero d hd]
  simp only [bind_ok,show (0#u64 != 0#u64) = false by decide,Bool.false_eq_true,ite_false]
  have hm : (w * (4#usize) : Result Usize) = Result.fail .integerOverflow := by
    change UScalar.mul w (4#usize) = _
    have hc : (4#usize).val = 4 := by scalar_tac
    change ¬ w.val*4 < 2^System.Platform.numBits at hb
    simp [UScalar.mul,UScalar.tryMk,UScalar.tryMkOpt,hc,hb]
  rw [hm]
  simp only [bind_fail]

end L14
