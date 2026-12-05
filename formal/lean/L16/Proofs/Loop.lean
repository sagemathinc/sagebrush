import Engine.Funs
open Aeneas Aeneas.Std Result ControlFlow
namespace L16
set_option maxHeartbeats 1000000

def corr (p y : Nat) : Nat := if p ≤ y then y-p else y

@[step] theorem correction_exact (y p : U64) :
    (if y≥ p then y-p else ok y) ⦃ r => r.val=corr p.val y.val ⦄ := by
  by_cases h : p.val≤ y.val
  · have hw : p≤ y := by scalar_tac
    simp only [ite_eq_left hw,corr,ite_eq_left h]
    step*
  · have hw : ¬p≤ y := by scalar_tac
    simp only [ite_eq_right hw,corr,ite_eq_right h]
    simp only [WP.spec_ok]

@[step] theorem axpy_loop_exact
    (iter : core.ops.range.Range Usize) (c p : U64) (a : Slice U64) (b : Slice U32)
    (hsafe : ∀ j, iter.start.val≤ j → j< iter.end.val →
      j< a.length ∧ j< b.length ∧ a.val[j]!.val+c.val*b.val[j]!.val≤ U64.max) :
    Engine.spelim.dense_axpy_u64_loop iter c p a b ⦃ v =>
      v.length=a.length ∧ ∀ j, j< a.length →
        v.val[j]!.val = if iter.start.val≤ j ∧ j< iter.end.val
          then corr p.val (a.val[j]!.val+c.val*b.val[j]!.val) else a.val[j]!.val ⦄ := by
  unfold Engine.spelim.dense_axpy_u64_loop
  apply loop.spec_decr_nat
    (fun s : core.ops.range.Range Usize × Slice U64 => s.1.end.val-s.1.start.val)
    (fun s => s.1.end=iter.end ∧ iter.start.val≤ s.1.start.val ∧
      s.2.length=a.length ∧ ∀ j, j< a.length →
        s.2.val[j]!.val = if iter.start.val≤ j ∧ j< min s.1.start.val iter.end.val
          then corr p.val (a.val[j]!.val+c.val*b.val[j]!.val) else a.val[j]!.val)
  · rintro ⟨it,v⟩ ⟨he,hs,hl,hv⟩
    dsimp only at he hs hl hv
    unfold Engine.spelim.dense_axpy_u64_loop.body
    dsimp only
    by_cases ht : it.start.val< it.end.val
    · apply WP.spec_bind (core.iter.range.IteratorRange.next_Usize_some_spec it ht)
      rintro ⟨o,it'⟩ ⟨rfl,hstart,hend⟩
      have hb := hsafe it.start.val hs (by simpa [he] using ht)
      have hcur : v.val[it.start.val]!.val=a.val[it.start.val]!.val := by
        simpa using hv it.start.val hb.1
      have hprod : c.val*b.val[it.start.val]!.val≤ U64.max := by omega
      step as ⟨x,hx⟩
      step as ⟨w,hw⟩
      step as ⟨cw,hcw⟩
      have hcwval : cw.val=b.val[it.start.val]!.val := by
        simp [hcw,hw,show it.start.val<b.val.length by simpa using hb.2.1]
      have hxval : x.val=a.val[it.start.val]!.val := by simpa [hx,show it.start.val<v.val.length by simpa [hl,Slice.length] using hb.1] using hcur
      have hmul : c.val*cw.val≤ U64.max := by simpa [hcwval] using hprod
      step as ⟨prod,hprod'⟩
      have hadd : x.val+prod.val≤ U64.max := by simpa [hxval,hprod',hcwval] using hb.2.2
      step as ⟨y,hy⟩
      step as ⟨z,hz⟩
      step as ⟨v',hv'⟩
      refine ⟨by simp [hend,he],by omega,?_,?_,?_⟩
      · simp [hv',Slice.length,hl]
      · intro j hj
        by_cases hjcur : j=it.start.val
        · subst j
          have hjnew : it.start.val< min it'.start.val iter.end.val := by simp_all <;> omega
          have hix : it.start.val<v.val.length := by simpa [Slice.length,hl] using hb.1
          simp [hv',Slice.set_val_eq,hix,hs,hjnew,hz,hy,hxval,hprod',hcwval]
        · have hold := hv j hj
          have hcond : (iter.start.val≤ j ∧ j< min it'.start.val iter.end.val) ↔
              (iter.start.val≤ j ∧ j< min it.start.val iter.end.val) := by simp_all <;> omega
          rw [hv',Slice.set_val_eq]
          have hlook : (v.val.set it.start.val z)[j]! =v.val[j]! := by simp [hjcur]
          rw [hlook]
          simpa only [hcond] using hold
      · simp_all <;> omega
    · apply WP.spec_bind (core.iter.range.IteratorRange.next_Usize_none_spec it (by omega))
      rintro ⟨o,it'⟩ ⟨ho,hit⟩
      subst o
      subst it'
      have hh : ∀ j, j<a.length → v.val[j]!.val=
          if iter.start.val≤ j ∧ j< iter.end.val then corr p.val (a.val[j]!.val+c.val*b.val[j]!.val) else a.val[j]!.val := by
        intro j hj
        have h := hv j hj
        have hc : min it.start.val iter.end.val=iter.end.val := by simp_all <;> omega
        simpa [hc] using h
      simpa using And.intro hl hh
  · refine ⟨rfl,le_rfl,rfl,?_⟩
    intro j hj
    dsimp only
    split_ifs with h
    · exfalso; omega
    · rfl
end L16
