import Proofs.Lists
open Aeneas Aeneas.Std Result
namespace L17

def Good (m : Engine.nmod_mat.Mat) (i j : Usize) : Prop :=
  min i.val j.val < Usize.max ∧
  (max i.val j.val+1)*m.cols.val ≤ m.d.val.length ∧
  (i.val≠j.val ∨ m.cols.val=0)

theorem bounds_lt (m : Engine.nmod_mat.Mat) (i j : Usize) (h : Good m i j)
    (hij : i.val< j.val) :
    i.val< Usize.max ∧ (i.val+1)*m.cols.val≤ j.val*m.cols.val ∧
      j.val*m.cols.val+m.cols.val≤ m.d.val.length := by
  obtain ⟨hlo,hhi,hneq⟩ := h
  have hle : i.val≤ j.val := by omega
  simp only [Nat.min_eq_left hle,Nat.max_eq_right hle] at hlo hhi
  refine ⟨hlo,Nat.mul_le_mul_right _ (by omega),?_⟩
  simpa [Nat.add_mul] using hhi

theorem bounds_ge (m : Engine.nmod_mat.Mat) (i j : Usize) (h : Good m i j)
    (hij : j.val≤ i.val) :
    j.val< Usize.max ∧ (j.val+1)*m.cols.val≤ i.val*m.cols.val ∧
      i.val*m.cols.val+m.cols.val≤ m.d.val.length := by
  obtain ⟨hlo,hhi,hneq⟩ := h
  simp only [Nat.min_eq_right hij,Nat.max_eq_left hij] at hlo hhi
  refine ⟨hlo,?_,by simpa [Nat.add_mul] using hhi⟩
  by_cases he : i.val=j.val
  · obtain hn | hz := hneq
    · exact False.elim (hn he)
    · simp [hz]
  · exact Nat.mul_le_mul_right _ (by omega)

theorem good_distinct (m : Engine.nmod_mat.Mat) (i j : Usize)
    (hij : i.val≠j.val) (hfit : (max i.val j.val+1)*m.cols.val≤ m.d.val.length) :
    Good m i j := by
  refine ⟨?_,hfit,Or.inl hij⟩
  have hi : i.val≤Usize.max := by scalar_tac
  have hj : j.val≤Usize.max := by scalar_tac
  omega

theorem good_matrix (m : Engine.nmod_mat.Mat) (i j : Usize)
    (hshape : m.d.val.length=m.rows.val*m.cols.val)
    (hi : i.val< m.rows.val) (hj : j.val< m.rows.val) (hij : i.val≠j.val) :
    Good m i j := by
  apply good_distinct m i j hij
  rw [hshape]
  apply Nat.mul_le_mul_right
  omega
end L17
