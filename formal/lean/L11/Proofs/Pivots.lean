import Proofs.Rows
open Aeneas Aeneas.Std Result ControlFlow
namespace L11
set_option maxHeartbeats 4000000

@[step] theorem pivot_loop_exact {α : Type} [Inhabited α]
    (iter : core.ops.range.Range Usize) (piv : Slice Usize) (a : Slice α)
    (hsafe : ∀ k, iter.start.val ≤ k → k < iter.end.val →
      k < piv.length ∧ k < a.length ∧ piv.val[k]!.val < a.length) :
    Laswp.lu.laswp_loop0_loop0 iter piv a ⦃ b =>
      b.val = pivotRun piv.val (iter.end.val-iter.start.val) iter.start.val a.val ⦄ := by
  unfold Laswp.lu.laswp_loop0_loop0
  apply loop.spec_decr_nat
    (fun s : core.ops.range.Range Usize × Slice α => s.1.end.val-s.1.start.val)
    (fun s => s.1.end = iter.end ∧ iter.start.val ≤ s.1.start.val ∧ s.2.length = a.length ∧
      pivotRun piv.val (s.1.end.val-s.1.start.val) s.1.start.val s.2.val =
        pivotRun piv.val (iter.end.val-iter.start.val) iter.start.val a.val)
  · rintro ⟨it,v⟩ ⟨he,hs,hl,hv⟩
    dsimp only at he hs hl hv
    unfold Laswp.lu.laswp_loop0_loop0.body
    dsimp only
    by_cases ht : it.start.val < it.end.val
    · apply WP.spec_bind (core.iter.range.IteratorRange.next_Usize_some_spec it ht)
      rintro ⟨o,it'⟩ ⟨rfl,hstart,hend⟩
      have hb := hsafe it.start.val hs (by simpa [he] using ht)
      step as ⟨pv,hpv⟩
      have hpvbang : pv = piv.val[it.start.val]! := by
        rw [hpv]
        exact (getElem!_pos piv.val it.start.val hb.1).symm
      have hpvb : pv.val < v.length := by rw [hpvbang,hl]; exact hb.2.2
      step as ⟨v',hv'⟩
      refine ⟨by simp [hend,he],by omega,?_,?_,?_⟩
      · simp [Slice.length,hv',hl]
      · rw [hv']
        have hc : it.end.val-it.start.val = (it.end.val-(it.start.val+1))+1 := by omega
        rw [← hv,hc]
        simp only [pivotRun]
        simp_all
      · simp_all; omega
    · apply WP.spec_bind (core.iter.range.IteratorRange.next_Usize_none_spec it (by omega))
      rintro ⟨o,it'⟩ ⟨ho,hit⟩
      subst o
      subst it'
      have hz : it.end.val-it.start.val=0 := by omega
      simpa [hz,pivotRun] using hv
  · exact ⟨rfl,le_rfl,rfl,rfl⟩

@[step] theorem columns_loop_exact {α : Type} [Inhabited α]
    (iter : core.ops.range.Range Usize) (a : Slice α) (ld : Usize)
    (piv : Slice Usize) (k0 k1 : Usize)
    (hoffsafe : ∀ j, iter.start.val ≤ j → j < iter.end.val → j*ld.val ≤ a.length)
    (hpivsafe : ∀ j, iter.start.val ≤ j → j < iter.end.val → ∀ k,
      k0.val ≤ k → k < k1.val → k < piv.length ∧ k < a.length-j*ld.val ∧ piv.val[k]!.val < a.length-j*ld.val) :
    Laswp.lu.laswp_loop0 iter a ld piv k0 k1 ⦃ b =>
      b.val = columnRun ld.val piv.val k0.val k1.val (iter.end.val-iter.start.val) iter.start.val a.val ⦄ := by
  unfold Laswp.lu.laswp_loop0
  apply loop.spec_decr_nat
    (fun s : core.ops.range.Range Usize × Slice α => s.1.end.val-s.1.start.val)
    (fun s => s.1.end=iter.end ∧ iter.start.val ≤ s.1.start.val ∧ s.2.length=a.length ∧
      columnRun ld.val piv.val k0.val k1.val (s.1.end.val-s.1.start.val) s.1.start.val s.2.val =
        columnRun ld.val piv.val k0.val k1.val (iter.end.val-iter.start.val) iter.start.val a.val)
  · rintro ⟨it,v⟩ ⟨he,hs,hl,hv⟩
    dsimp only at he hs hl hv
    unfold Laswp.lu.laswp_loop0.body
    dsimp only
    by_cases ht : it.start.val < it.end.val
    · apply WP.spec_bind (core.iter.range.IteratorRange.next_Usize_some_spec it ht)
      rintro ⟨o,it'⟩ ⟨rfl,hstart,hend⟩
      have hb := hoffsafe it.start.val hs (by simpa [he] using ht)
      have hmul : it.start.val*ld.val ≤ Usize.max := le_trans hb a.property
      step as ⟨off,hoff⟩
      step as ⟨col,back,hcol,hclen,hback⟩
      have hpi : ∀ k, k0.val ≤ k → k < k1.val → k < piv.length ∧ k < col.length ∧ piv.val[k]!.val < col.length := by
        intro k hk0 hk1
        have hg := hpivsafe it.start.val hs (by simpa [he] using ht) k hk0 hk1
        simpa [hclen,hl,hoff] using hg
      step as ⟨col',hc'⟩
      have hback' := hback col'
      refine ⟨by simp [hend,he],by omega,?_,?_,?_⟩
      · simp [Slice.length,hback',hl]
      · rw [hback',hc']
        have hc : it.end.val-it.start.val = (it.end.val-(it.start.val+1))+1 := by omega
        rw [← hv,hc]
        simp only [columnRun]
        simp_all
      · simp_all; omega
    · apply WP.spec_bind (core.iter.range.IteratorRange.next_Usize_none_spec it (by omega))
      rintro ⟨o,it'⟩ ⟨ho,hit⟩
      subst o
      subst it'
      have hz : it.end.val-it.start.val=0 := by omega
      simpa [hz,columnRun] using hv
  · exact ⟨rfl,le_rfl,rfl,rfl⟩

@[step] theorem laswp_exact {α : Type} [Inhabited α]
    (a : Slice α) (ld cols : Usize) (piv : Slice Usize) (k0 k1 : Usize)
    (hoff : ∀ j, j < cols.val → j*ld.val ≤ a.length)
    (hpiv : ∀ j, j < cols.val → ∀ k, k0.val ≤ k → k < k1.val →
      k < piv.length ∧ k < a.length-j*ld.val ∧ piv.val[k]!.val < a.length-j*ld.val) :
    Laswp.lu.laswp a ld cols piv k0 k1 ⦃ b =>
      b.val = columnRun ld.val piv.val k0.val k1.val cols.val 0 a.val ⦄ := by
  unfold Laswp.lu.laswp
  apply WP.spec_mono (columns_loop_exact _ a ld piv k0 k1 (by simpa using hoff) (by simpa using hpiv))
  intro b hb
  simpa using hb
end L11
