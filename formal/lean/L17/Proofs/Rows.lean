import Proofs.Bounds
open Aeneas Aeneas.Std Result
namespace L17
set_option maxHeartbeats 1000000

def RowsPost (m : Engine.nmod_mat.Mat) (i j : Usize) (r s : Slice U64)
    (back : Slice U64 → Engine.nmod_mat.Mat) : Prop :=
  r.val=m.d.val.slice (i.val*m.cols.val) ((i.val+1)*m.cols.val) ∧
  r.length=m.cols.val ∧
  s.val=m.d.val.slice (j.val*m.cols.val) ((j.val+1)*m.cols.val) ∧
  s.length=m.cols.val ∧
  ∀ t, t.length=m.cols.val →
    (back t).rows=m.rows ∧ (back t).cols=m.cols ∧ (back t).m=m.m ∧
    (back t).d.val=m.d.val.setSlice! (i.val*m.cols.val) t.val

@[step] theorem rows2_exact (m : Engine.nmod_mat.Mat) (i j : Usize) (hgood : Good m i j) :
    Engine.nmod_mat.Mat.rows2 m i j ⦃ rs back => RowsPost m i j rs.1 rs.2 back ⦄ := by
  have hdlen : m.d.slice.length=m.d.val.length := rfl
  have hN : m.d.val.length≤ Usize.max := m.d.property
  unfold Engine.nmod_mat.Mat.rows2
  split
  · rename_i hij
    have hijn : i.val< j.val := by scalar_tac
    obtain ⟨hinc,horder,hfit⟩ := bounds_lt m i j hgood hijn
    simp only [alloc.vec.Vec.deref_mut,lift,bind_ok]
    step as ⟨cut,hcut⟩
    have hsplit : cut.val≤m.d.slice.length := by rw [hdlen]; omega
    step as ⟨left,right,sback,hl0,hl1,hv0,hv1,hback⟩
    step as ⟨off,hoff⟩
    step as ⟨ip1,hip1⟩
    step as ⟨fin,hfin⟩
    step as ⟨r,rback,hr,hrlen,hrback⟩
    step as ⟨s,hs,hslen⟩
    simp only [WP.spec_ok,Std.WP.uncurry',RowsPost]
    refine ⟨?_,by simpa [hoff,hfin,hip1,Nat.add_mul] using hrlen,?_,hslen,?_⟩
    · rw [hr,hv0]
      simpa [hoff,hfin,hip1,hcut,alloc.vec.Vec.val] using
        view_left m.d.val (j.val*m.cols.val) (i.val*m.cols.val) ((i.val+1)*m.cols.val) horder
    · rw [hs,hv1]
      simpa [hcut,Nat.add_mul,alloc.vec.Vec.val] using view_right m.d.val (j.val*m.cols.val) m.cols.val
    · intro t ht
      refine ⟨True.intro,True.intro,True.intro,?_⟩
      have hrl : (rback t).length=cut.val := by rw [hrback]; simp [Slice.setSlice!_length,hl0]
      have hb := hback (rback t) right hrl hl1
      simp only [alloc.vec.Vec.val]
      rw [hb.1,hrback,Slice.setSlice!_val,hv0,hv1]
      have htlen : t.val.length=m.cols.val := ht
      simpa [hoff,hcut,alloc.vec.Vec.val] using write_left m.d.val t.val (j.val*m.cols.val) (i.val*m.cols.val)
        (by omega) (by rw [htlen]; nlinarith)
  · rename_i hij
    have hijn : j.val≤ i.val := by scalar_tac
    obtain ⟨hinc,horder,hfit⟩ := bounds_ge m i j hgood hijn
    simp only [alloc.vec.Vec.deref_mut,lift,bind_ok]
    step as ⟨cut,hcut⟩
    have hsplit : cut.val≤m.d.slice.length := by rw [hdlen]; omega
    step as ⟨left,right,sback,hl0,hl1,hv0,hv1,hback⟩
    step as ⟨r,rback,hr,hrlen,hrback⟩
    step as ⟨off,hoff⟩
    step as ⟨jp1,hjp1⟩
    step as ⟨fin,hfin⟩
    step as ⟨s,hs,hslen⟩
    simp only [WP.spec_ok,Std.WP.uncurry',RowsPost]
    refine ⟨?_,hrlen,?_,by simpa [hoff,hfin,hjp1,Nat.add_mul] using hslen,?_⟩
    · rw [hr,hv1]
      simpa [hcut,Nat.add_mul,alloc.vec.Vec.val] using view_right m.d.val (i.val*m.cols.val) m.cols.val
    · rw [hs,hv0]
      simpa [hoff,hfin,hjp1,hcut,alloc.vec.Vec.val] using
        view_left m.d.val (i.val*m.cols.val) (j.val*m.cols.val) ((j.val+1)*m.cols.val) horder
    · intro t ht
      refine ⟨True.intro,True.intro,True.intro,?_⟩
      have hrl : (rback t).length=m.d.slice.length-cut.val := by
        simp [Slice.length,hrback,hl1]
      have hb := hback left (rback t) hl0 hrl
      simp only [alloc.vec.Vec.val]
      rw [hb.1,hrback,hv0,hv1]
      have htlen : t.val.length=m.cols.val := ht
      simpa [hcut,alloc.vec.Vec.val] using write_right m.d.val t.val (i.val*m.cols.val) (by rw [htlen]; omega)
end L17
