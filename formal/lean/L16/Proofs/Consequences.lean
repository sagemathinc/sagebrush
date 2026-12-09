import Proofs.Arithmetic
open Aeneas Aeneas.Std Result
namespace L16
set_option maxHeartbeats 1000000

theorem dense_axpy_mod (a : Slice U64) (c p : U64) (b : Slice U32)
    (hp : 0< p.val)
    (hsafe : ∀ j, j< min a.length b.length →
      a.val[j]!.val+c.val*b.val[j]!.val≤ U64.max)
    (hsmall : ∀ j, j< min a.length b.length →
      a.val[j]!.val+c.val*b.val[j]!.val<2*p.val) :
    Engine.spelim.dense_axpy_u64 a c p b ⦃ v =>
      v.length=a.length ∧
      (∀ j, j< min a.length b.length →
        v.val[j]!.val=(a.val[j]!.val+c.val*b.val[j]!.val)%p.val ∧ v.val[j]!.val< p.val) ∧
      (∀ j, min a.length b.length≤ j → j< a.length → v.val[j]! =a.val[j]!) ⦄ := by
  apply WP.spec_mono (dense_axpy_exact a c p b hsafe)
  intro v hv
  refine ⟨hv.1,?_,?_⟩
  · intro j hj
    rw [hv.2 j (by omega),ite_eq_left hj]
    exact corr_mod p.val _ hp (hsmall j hj)
  · intro j hj hjlen
    apply UScalar.val_eq_imp
    simpa [show ¬j< min a.length b.length by omega] using hv.2 j hjlen

theorem dense_axpy_modular (a : Slice U64) (c p2 : U64) (b : Slice U32)
    (p : Nat) (hp : 0< p) (hpmax : p<2^31) (hp2 : p2.val=p*p) (hc : c.val≤ p)
    (ha : ∀ j, j< min a.length b.length → a.val[j]!.val< p*p)
    (hb : ∀ j, j< min a.length b.length → b.val[j]!.val< p) :
    Engine.spelim.dense_axpy_u64 a c p2 b ⦃ v =>
      v.length=a.length ∧
      (∀ j, j< min a.length b.length →
        v.val[j]!.val=(a.val[j]!.val+c.val*b.val[j]!.val)%(p*p) ∧
        v.val[j]!.val< p*p ∧
        v.val[j]!.val%p=(a.val[j]!.val+c.val*b.val[j]!.val)%p) ∧
      (∀ j, min a.length b.length≤ j → j< a.length → v.val[j]! =a.val[j]!) ⦄ := by
  have bounds := fun j hj => modular_bounds p c.val a.val[j]!.val b.val[j]!.val hp hpmax hc (ha j hj) (hb j hj)
  apply WP.spec_mono (dense_axpy_mod a c p2 b (by nlinarith)
    (by intro j hj; exact (bounds j hj).2.2)
    (by intro j hj; simpa [hp2] using (bounds j hj).1))
  intro v hv
  refine ⟨hv.1,?_,hv.2.2⟩
  intro j hj
  obtain ⟨he,hr⟩ := hv.2.1 j hj
  rw [hp2] at he hr
  refine ⟨he,hr,?_⟩
  rw [he]
  exact Nat.mod_mod_of_dvd _ (dvd_mul_right p p)

theorem slices_eq_of_values (v a : Slice U64) (hl : v.length=a.length)
    (hv : ∀ j, j< a.length → v.val[j]!.val=a.val[j]!.val) : v=a := by
  apply Slice.ext
  apply List.ext_getElem!
  · exact hl
  · intro j
    by_cases hj : j< a.length
    · exact UScalar.val_eq_imp _ _ (hv j hj)
    · rw [getElem!_neg _ _ (by simpa [Slice.length] using (show ¬j< v.length by omega)),
        getElem!_neg _ _ (by simpa [Slice.length] using hj)]

theorem dense_axpy_empty (a : Slice U64) (c p : U64) (b : Slice U32)
    (hempty : a.length=0 ∨ b.length=0) :
    Engine.spelim.dense_axpy_u64 a c p b ⦃ v => v=a ⦄ := by
  have hn : min a.length b.length=0 := by omega
  apply WP.spec_mono (dense_axpy_exact a c p b (by simp [hn]))
  intro v hv
  apply slices_eq_of_values v a hv.1
  intro j hj
  simpa [hn] using hv.2 j hj

theorem dense_axpy_zero_c (a : Slice U64) (c p : U64) (b : Slice U32)
    (hc : c.val=0) (ha : ∀ j, j< min a.length b.length → a.val[j]!.val< p.val) :
    Engine.spelim.dense_axpy_u64 a c p b ⦃ v => v=a ⦄ := by
  apply WP.spec_mono (dense_axpy_exact a c p b (by intro j hj; simp [hc]; scalar_tac))
  intro v hv
  apply slices_eq_of_values v a hv.1
  intro j hj
  rw [hv.2 j hj]
  split
  · simp only [hc,zero_mul,Nat.add_zero]
    exact corr_small _ _ (ha j (by assumption))
  · rfl

theorem dense_axpy_zero_p (a : Slice U64) (c p : U64) (b : Slice U32)
    (hp : p.val=0)
    (hsafe : ∀ j, j< min a.length b.length → a.val[j]!.val+c.val*b.val[j]!.val≤ U64.max) :
    Engine.spelim.dense_axpy_u64 a c p b ⦃ v =>
      v.length=a.length ∧ ∀ j, j< a.length →
        v.val[j]!.val=if j< min a.length b.length
          then a.val[j]!.val+c.val*b.val[j]!.val else a.val[j]!.val ⦄ := by
  apply WP.spec_mono (dense_axpy_exact a c p b hsafe)
  intro v hv
  simpa [hp,corr_zero] using hv
theorem axpy_loop_empty (iter : core.ops.range.Range Usize) (c p : U64)
    (a : Slice U64) (b : Slice U32) (h : iter.end.val≤ iter.start.val) :
    Engine.spelim.dense_axpy_u64_loop iter c p a b ⦃ v => v=a ⦄ := by
  apply WP.spec_mono (axpy_loop_exact iter c p a b (by intro j hj hj1; omega))
  intro v hv
  apply slices_eq_of_values v a hv.1
  intro j hj
  have hx : ¬(iter.start.val≤ j ∧ j< iter.end.val) := by omega
  simpa only [ite_eq_right hx] using hv.2 j hj
end L16
