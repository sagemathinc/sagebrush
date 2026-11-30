import Proofs.Span
import Proofs.Workspace
import Proofs.Geometry
open Aeneas Aeneas.Std Result
namespace L12
set_option maxHeartbeats 3000000

theorem optionVal_none_iff (o : Option Usize) : optionVal o = none ↔ o = none := by
  cases o <;> simp [optionVal]

theorem optionVal_some_iff (o : Option Usize) (n : Nat) :
    optionVal o = some n ↔ ∃ z, o = some z ∧ z.val = n := by
  cases o <;> simp [optionVal]

theorem span_invalid_ld (r c d : Usize) (hd : d.val < max r.val 1) :
    Span.gemm.span r c d ⦃ o => o = none ⦄ := by
  apply WP.spec_mono (span_exact r c d)
  intro o ho
  apply (optionVal_none_iff o).1
  simpa [spanValue,hd] using ho

theorem span_empty (r c d : Usize) (hd : max r.val 1 ≤ d.val)
    (he : r.val = 0 ∨ c.val = 0) :
    Span.gemm.span r c d ⦃ o => ∃ z, o = some z ∧ z.val = 0 ⦄ := by
  apply WP.spec_mono (span_exact r c d)
  intro o ho
  apply (optionVal_some_iff o 0).1
  simpa [spanValue,show ¬ d.val < max r.val 1 by omega,he] using ho

theorem span_nonempty (r c d : Usize) (hr : 0 < r.val) (hc : 0 < c.val)
    (hd : max r.val 1 ≤ d.val) :
    Span.gemm.span r c d ⦃ o =>
      (o = none ↔ W < (c.val-1)*d.val+r.val) ∧
      (∀ z, o = some z → z.val = (c.val-1)*d.val+r.val ∧
        (∀ i j, i < r.val → j < c.val → i+j*d.val < z.val) ∧
        (r.val-1)+(c.val-1)*d.val+1 = z.val) ⦄ := by
  apply WP.spec_mono (span_exact r c d)
  intro o ho
  have hs : optionVal o = represent ((c.val-1)*d.val+r.val) := by
    simpa [spanValue,show ¬ d.val < max r.val 1 by omega,
      show ¬ r.val = 0 by omega,show ¬ c.val = 0 by omega] using ho
  constructor
  · rw [← optionVal_none_iff o,hs]
    simp [represent]
  · intro z hz
    rw [hz] at hs
    have hzv : z.val = (c.val-1)*d.val+r.val := by
      simp only [optionVal,Option.map_some] at hs
      unfold represent at hs
      split at hs <;> simp_all
    refine ⟨hzv,?_,?_⟩
    · intro i j hi hj
      rw [hzv]
      exact cells_below_span r.val c.val d.val i j hc hi hj
    · rw [hzv]
      exact last_cell_exact _ _ _ hr

theorem getrf_none_iff (m n : Usize) :
    GetrfWork.lu.getrf_work_len m n ⦃ o =>
      o = none ↔ W < min m.val n.val*n.val+S ⦄ := by
  apply WP.spec_mono (getrf_exact m n)
  intro o ho
  rw [← optionVal_none_iff o,ho]
  simp [represent]

theorem getrs_none_iff (n r : Usize) :
    GetrsWork.lu.getrs_work_len n r ⦃ o =>
      o = none ↔ W < n.val*r.val+S ⦄ := by
  apply WP.spec_mono (getrs_exact n r)
  intro o ho
  rw [← optionVal_none_iff o,ho]
  simp [represent]

theorem getrf_empty (m n : Usize) (he : m.val = 0 ∨ n.val = 0) :
    GetrfWork.lu.getrf_work_len m n ⦃ o => ∃ z, o = some z ∧ z.val = S ⦄ := by
  apply WP.spec_mono (getrf_exact m n)
  intro o ho
  apply (optionVal_some_iff o S).1
  have hw : S ≤ W := by dsimp [S,W]; scalar_tac
  rcases he with he | he <;> simpa [represent,he,hw] using ho

theorem getrs_empty (n r : Usize) (he : n.val = 0 ∨ r.val = 0) :
    GetrsWork.lu.getrs_work_len n r ⦃ o => ∃ z, o = some z ∧ z.val = S ⦄ := by
  apply WP.spec_mono (getrs_exact n r)
  intro o ho
  apply (optionVal_some_iff o S).1
  have hw : S ≤ W := by dsimp [S,W]; scalar_tac
  rcases he with he | he <;> simpa [represent,he,hw] using ho

end L12

namespace L12

theorem optionVal_injective : Function.Injective optionVal := by
  intro a b h
  cases a with
  | none => cases b <;> simp_all [optionVal]
  | some x =>
    cases b with
    | none => simp_all [optionVal]
    | some y =>
      have hv : x.val = y.val := by simpa [optionVal] using h
      have he := UScalar.val_eq_imp x y hv
      rw [he]

theorem getrf_capacity (m n : Usize) :
    GetrfWork.lu.getrf_work_len m n ⦃ o => ∀ z, o = some z →
      z.val = min m.val n.val*n.val+S ∧ min m.val n.val*n.val ≤ W ∧
      z.val-(min m.val n.val*n.val) = S ⦄ := by
  apply WP.spec_mono (getrf_exact m n)
  intro o ho z hz
  rw [hz] at ho
  have hh : z.val = min m.val n.val*n.val+S := by
    simp only [optionVal,Option.map_some] at ho
    unfold represent at ho
    split at ho <;> simp_all
  have hw : z.val ≤ Usize.max := by scalar_tac
  dsimp [W] at *
  omega

theorem getrs_capacity (n r : Usize) :
    GetrsWork.lu.getrs_work_len n r ⦃ o => ∀ z, o = some z →
      z.val = n.val*r.val+S ∧ n.val*r.val ≤ W ∧ z.val-(n.val*r.val) = S ⦄ := by
  apply WP.spec_mono (getrs_exact n r)
  intro o ho z hz
  rw [hz] at ho
  have hh : z.val = n.val*r.val+S := by
    simp only [optionVal,Option.map_some] at ho
    unfold represent at ho
    split at ho <;> simp_all
  have hw : z.val ≤ Usize.max := by scalar_tac
  dsimp [W] at *
  omega

end L12
