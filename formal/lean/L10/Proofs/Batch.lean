import Aeneas
import PolyBatch.Funs
import MatrixBatch.Funs
import Proofs.Arithmetic
open Aeneas Aeneas.Std Result
namespace L10
set_option maxHeartbeats 3000000

@[step]
theorem poly_batch_exact (m : PolyBatch.nmod.Modulus) (hn : 2 ≤ m.n.val) :
    PolyBatch.nmod_poly.batch m ⦃ k => k.val = count m.n.val Usize.max ⦄ := by
  have hs := square_bounds m.n.val hn m.n.bv.isLt
  have hw : Usize.max ≤ U := by
    rcases Usize.bounds_eq with h | h <;> rw [h] <;> norm_num [U, U32.max, U32.numBits, U64.max, U64.numBits]
  have hc : (UScalar.cast .U128 m.n).val = m.n.val := by
    simp only [UScalar.cast_val_eq,UScalarTy.numBits]
    apply Nat.mod_eq_of_lt
    scalar_tac
  have smallN : m.n.val < 340282366920938463463374607431768211456 := by scalar_tac
  have smallW : Usize.max < 340282366920938463463374607431768211456 := by
    rcases Usize.bounds_eq with h | h <;> rw [h] <;> norm_num [U32.max, U32.numBits, U64.max, U64.numBits]
  unfold PolyBatch.nmod_poly.batch
  step*
  all_goals simp_all [square,count,U,UScalar.cast_val_eq,UScalarTy.numBits,U128.max,U128.rMax,U128.numBits,Nat.mod_eq_of_lt smallN,Nat.mod_eq_of_lt smallW]
  apply Nat.mod_eq_of_lt
  have hmin := min_le_right (340282366920938463463374607431768211455 / ((m.n.val-1)*(m.n.val-1))) Usize.max
  scalar_tac

@[step]
theorem matrix_batch_exact (m : MatrixBatch.nmod.Modulus) (hn : 2 ≤ m.n.val) :
    MatrixBatch.nmod_mat.batch_len m ⦃ k => k.val = count m.n.val (2^30) ⦄ := by
  have hs := square_bounds m.n.val hn m.n.bv.isLt
  have hw : 2^30 ≤ Usize.max := by scalar_tac
  have hc : (UScalar.cast .U128 m.n).val = m.n.val := by
    simp only [UScalar.cast_val_eq,UScalarTy.numBits]
    apply Nat.mod_eq_of_lt
    scalar_tac
  have smallN : m.n.val < 340282366920938463463374607431768211456 := by scalar_tac
  unfold MatrixBatch.nmod_mat.batch_len
  step*
  all_goals simp_all [square,count,U,UScalar.cast_val_eq,UScalarTy.numBits,U128.max,U128.rMax,U128.size,U128.numBits,Nat.mod_eq_of_lt smallN]
  apply Nat.mod_eq_of_lt
  have hmin := min_le_right (340282366920938463463374607431768211455 / ((m.n.val-1)*(m.n.val-1))) 1073741824
  scalar_tac

@[step]
theorem poly_batch_one (m : PolyBatch.nmod.Modulus) (hn : m.n.val = 1) :
    PolyBatch.nmod_poly.batch m ⦃ k => k.val = Usize.max ⦄ := by
  unfold PolyBatch.nmod_poly.batch
  step*

@[step]
theorem matrix_batch_one (m : MatrixBatch.nmod.Modulus) (hn : m.n.val = 1) :
    MatrixBatch.nmod_mat.batch_len m ⦃ k => k.val = Usize.max ⦄ := by
  unfold MatrixBatch.nmod_mat.batch_len
  step*

@[step]
theorem poly_batch_spec (m : PolyBatch.nmod.Modulus) (hn : 2 ≤ m.n.val) :
    PolyBatch.nmod_poly.batch m ⦃ k => k.val = count m.n.val Usize.max ∧
      1 ≤ k.val ∧ k.val ≤ Usize.max ∧ k.val*square m.n.val ≤ U ∧
      (k.val < Usize.max → U < (k.val+1)*square m.n.val) ⦄ := by
  apply WP.spec_mono (poly_batch_exact m hn)
  intro k hk
  refine ⟨hk,?_⟩
  rw [hk]
  have hs := square_bounds m.n.val hn m.n.bv.isLt
  exact count_properties m.n.val Usize.max hs.1 hs.2 (by scalar_tac)

@[step]
theorem matrix_batch_spec (m : MatrixBatch.nmod.Modulus) (hn : 2 ≤ m.n.val) :
    MatrixBatch.nmod_mat.batch_len m ⦃ k => k.val = count m.n.val (2^30) ∧
      1 ≤ k.val ∧ k.val ≤ 2^30 ∧ k.val*square m.n.val ≤ U ∧
      (k.val < 2^30 → U < (k.val+1)*square m.n.val) ⦄ := by
  apply WP.spec_mono (matrix_batch_exact m hn)
  intro k hk
  refine ⟨hk,?_⟩
  rw [hk]
  have hs := square_bounds m.n.val hn m.n.bv.isLt
  exact count_properties m.n.val (2^30) hs.1 hs.2 (by norm_num)

@[step]
theorem poly_accumulate_spec (m : PolyBatch.nmod.Modulus) (hn : 2 ≤ m.n.val) :
    PolyBatch.nmod_poly.batch m ⦃ k => ∀ t acc x y,
      t < k.val → acc ≤ t*square m.n.val → x < m.n.val → y < m.n.val →
      acc+x*y ≤ (t+1)*square m.n.val ∧ (t+1)*square m.n.val ≤ k.val*square m.n.val ∧ k.val*square m.n.val ≤ U ⦄ := by
  apply WP.spec_mono (poly_batch_spec m hn)
  intro k hk t acc x y ht ha hx hy
  exact next_product_safe m.n.val k.val t acc x y hn hk.2.2.2.1 ht ha hx hy

@[step]
theorem matrix_accumulate_spec (m : MatrixBatch.nmod.Modulus) (hn : 2 ≤ m.n.val) :
    MatrixBatch.nmod_mat.batch_len m ⦃ k => ∀ t acc x y,
      t < k.val → acc ≤ t*square m.n.val → x < m.n.val → y < m.n.val →
      acc+x*y ≤ (t+1)*square m.n.val ∧ (t+1)*square m.n.val ≤ k.val*square m.n.val ∧ k.val*square m.n.val ≤ U ⦄ := by
  apply WP.spec_mono (matrix_batch_spec m hn)
  intro k hk t acc x y ht ha hx hy
  exact next_product_safe m.n.val k.val t acc x y hn hk.2.2.2.1 ht ha hx hy
end L10
