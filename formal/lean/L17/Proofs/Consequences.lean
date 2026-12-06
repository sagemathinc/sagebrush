import Proofs.Rows
open Aeneas Aeneas.Std Result
namespace L17
set_option maxHeartbeats 1000000

theorem row_intervals_disjoint (i j d : Nat) (hij : i≠j) :
    (i+1)*d≤ j*d ∨ (j+1)*d≤ i*d := by
  by_cases h : i< j
  · exact Or.inl (Nat.mul_le_mul_right d (by omega))
  · exact Or.inr (Nat.mul_le_mul_right d (by omega))

theorem good_zero (m : Engine.nmod_mat.Mat) (i j : Usize)
    (hc : m.cols.val=0) (hlo : min i.val j.val< Usize.max) : Good m i j := by
  exact ⟨hlo,by simp [hc],Or.inr hc⟩

theorem back_frame (m : Engine.nmod_mat.Mat) (i j : Usize) (r s : Slice U64)
    (back : Slice U64 → Engine.nmod_mat.Mat) (hp : RowsPost m i j r s back)
    (t : Slice U64) (ht : t.length=m.cols.val) (k : Nat)
    (hk : k< i.val*m.cols.val ∨ (i.val+1)*m.cols.val≤ k) :
    (back t).d.val[k]! = m.d.val[k]! := by
  have hb := hp.2.2.2.2 t ht
  rw [hb.2.2.2]
  rcases hk with hl | hr
  · exact List.getElem!_setSlice!_prefix _ _ _ _ hl
  · apply List.getElem!_setSlice!_suffix
    have htlen : t.val.length=m.cols.val := ht
    rw [htlen]
    nlinarith

theorem back_cells (m : Engine.nmod_mat.Mat) (i j : Usize) (r s : Slice U64)
    (back : Slice U64 → Engine.nmod_mat.Mat) (hp : RowsPost m i j r s back)
    (hgood : Good m i j) (t : Slice U64) (ht : t.length=m.cols.val)
    (k : Nat) (hk : k< m.cols.val) :
    (back t).d.val[i.val*m.cols.val+k]! = t.val[k]! := by
  have hb := hp.2.2.2.2 t ht
  rw [hb.2.2.2,List.getElem!_setSlice!_middle]
  · simp
  · obtain ⟨_,hfit,_⟩ := hgood
    have hi : i.val*m.cols.val+m.cols.val≤ m.d.val.length := by
      have hle := Nat.mul_le_mul_right m.cols.val (Nat.le_max_left i.val j.val)
      nlinarith
    have htlen : t.val.length=m.cols.val := ht
    simp only [Nat.add_sub_cancel_left,htlen]
    omega

theorem rows2_isolated (m : Engine.nmod_mat.Mat) (i j : Usize) (hgood : Good m i j) :
    Engine.nmod_mat.Mat.rows2 m i j ⦃ rs back =>
      RowsPost m i j rs.1 rs.2 back ∧
      ∀ t, t.length=m.cols.val →
        (back t).d.val.length=m.d.val.length ∧
        (∀ k, k< i.val*m.cols.val ∨ (i.val+1)*m.cols.val≤ k →
          (back t).d.val[k]! = m.d.val[k]!) ∧
        (∀ k, k< m.cols.val → (back t).d.val[i.val*m.cols.val+k]! = t.val[k]!) ⦄ := by
  apply WP.spec_mono (rows2_exact m i j hgood)
  rintro ⟨rs,back⟩ hp
  dsimp only [Std.WP.uncurry'] at hp ⊢
  refine ⟨hp,?_⟩
  intro t ht
  have hb := hp.2.2.2.2 t ht
  refine ⟨by simp [hb.2.2.2],?_,?_⟩
  · intro k hk
    exact back_frame m i j rs.1 rs.2 back hp t ht k hk
  · intro k hk
    exact back_cells m i j rs.1 rs.2 back hp hgood t ht k hk

theorem rows2_matrix (m : Engine.nmod_mat.Mat) (i j : Usize)
    (hshape : m.d.val.length=m.rows.val*m.cols.val)
    (hi : i.val< m.rows.val) (hj : j.val< m.rows.val) (hij : i.val≠j.val) :
    Engine.nmod_mat.Mat.rows2 m i j ⦃ rs back => RowsPost m i j rs.1 rs.2 back ⦄ :=
  rows2_exact m i j (good_matrix m i j hshape hi hj hij)
theorem back_other_cells (m : Engine.nmod_mat.Mat) (i j : Usize) (r s : Slice U64)
    (back : Slice U64 → Engine.nmod_mat.Mat) (hp : RowsPost m i j r s back)
    (hgood : Good m i j) (t : Slice U64) (ht : t.length=m.cols.val)
    (k : Nat) (hk : k< m.cols.val) :
    (back t).d.val[j.val*m.cols.val+k]! = m.d.val[j.val*m.cols.val+k]! := by
  have hne : i.val≠j.val := by
    obtain hn | hz := hgood.2.2
    · exact hn
    · omega
  apply back_frame m i j r s back hp t ht
  obtain hleft | hright := row_intervals_disjoint i.val j.val m.cols.val hne
  · exact Or.inr (by omega)
  · exact Or.inl (by nlinarith)

theorem mat_eq_of_fields (m v : Engine.nmod_mat.Mat) (hr : v.rows=m.rows)
    (hc : v.cols=m.cols) (hm : v.m=m.m) (hd : v.d.val=m.d.val) : v=m := by
  have he : v.d=m.d := (alloc.vec.Vec.eq_iff _ _).2 hd
  cases m
  cases v
  simp_all

theorem rows2_zero (m : Engine.nmod_mat.Mat) (i j : Usize)
    (hc : m.cols.val=0) (hlo : min i.val j.val< Usize.max) :
    Engine.nmod_mat.Mat.rows2 m i j ⦃ rs back =>
      rs.1.val=[] ∧ rs.2.val=[] ∧ ∀ t, t.length=0 → back t=m ⦄ := by
  apply WP.spec_mono (rows2_exact m i j (good_zero m i j hc hlo))
  rintro ⟨rs,back⟩ hp
  dsimp only [Std.WP.uncurry'] at hp ⊢
  obtain ⟨hr,hrlen,hs,hslen,hback⟩ := hp
  refine ⟨by simpa [hc] using hr,by simpa [hc] using hs,?_⟩
  intro t ht
  have hb := hback t (by omega)
  have htval : t.val=[] := List.length_eq_zero_iff.mp ht
  apply mat_eq_of_fields m (back t) hb.1 hb.2.1 hb.2.2.1
  simpa [htval,List.setSlice!] using hb.2.2.2
end L17
