import Aeneas
import SwapRows.Funs
import Laswp.Funs
import Proofs.Models
open Aeneas Aeneas.Std Result ControlFlow
namespace L11
set_option maxHeartbeats 4000000

@[step] theorem swap_loop_exact {α : Type} [Inhabited α]
    (iter : core.ops.range.Range Usize) (a : Slice α) (ld i p : Usize)
    (hsafe : ∀ j, iter.start.val ≤ j → j < iter.end.val →
      i.val+j*ld.val < a.length ∧ p.val+j*ld.val < a.length) :
    SwapRows.lu.swap_rows_loop iter a ld i p ⦃ b =>
      b.val = rowRun ld.val i.val p.val (iter.end.val-iter.start.val) iter.start.val a.val ⦄ := by
  unfold SwapRows.lu.swap_rows_loop
  apply loop.spec_decr_nat
    (fun s : core.ops.range.Range Usize × Slice α => s.1.end.val-s.1.start.val)
    (fun s => s.1.end = iter.end ∧ iter.start.val ≤ s.1.start.val ∧
      s.2.length = a.length ∧
      rowRun ld.val i.val p.val (s.1.end.val-s.1.start.val) s.1.start.val s.2.val =
        rowRun ld.val i.val p.val (iter.end.val-iter.start.val) iter.start.val a.val)
  · rintro ⟨it,v⟩ ⟨he,hs,hl,hv⟩
    dsimp only at he hs hl hv
    unfold SwapRows.lu.swap_rows_loop.body
    dsimp only
    by_cases ht : it.start.val < it.end.val
    · apply WP.spec_bind (core.iter.range.IteratorRange.next_Usize_some_spec it ht)
      rintro ⟨o,it'⟩ ⟨rfl,hstart,hend⟩
      have hb := hsafe it.start.val hs (by simpa [he] using ht)
      have hmul : it.start.val*ld.val ≤ Usize.max := by
        have := v.property
        simp only [Slice.length] at *
        omega
      step as ⟨off,hoff⟩
      step as ⟨ix,hix⟩
      step as ⟨px,hpx⟩
      step as ⟨v',hv'⟩
      refine ⟨by simp [hend,he],by omega,?_,?_,?_⟩
      · simp [Slice.length,hv',hl]
      · rw [hv']
        have hc : it.end.val-it.start.val = (it.end.val-(it.start.val+1))+1 := by omega
        rw [← hv,hc]
        simp only [rowRun]
        simp_all
      · simp_all; omega
    · apply WP.spec_bind (core.iter.range.IteratorRange.next_Usize_none_spec it (by omega))
      rintro ⟨o,it'⟩ ⟨ho,hit⟩
      subst o
      subst it'
      have hz : it.end.val-it.start.val=0 := by omega
      simpa [hz,rowRun] using hv
  · exact ⟨rfl,le_rfl,rfl,rfl⟩

@[step] theorem swap_rows_exact {α : Type} [Inhabited α] (a : Slice α) (ld cols i p : Usize)
    (hsafe : ∀ j, j < cols.val → i.val+j*ld.val<a.length ∧ p.val+j*ld.val<a.length) :
    SwapRows.lu.swap_rows a ld cols i p ⦃ b =>
      b.val = rowRun ld.val i.val p.val cols.val 0 a.val ⦄ := by
  unfold SwapRows.lu.swap_rows
  split
  · apply WP.spec_mono (swap_loop_exact _ a ld i p (by simpa using hsafe))
    intro b hb
    simpa using hb
  · simp_all [WP.spec_ok]

end L11
