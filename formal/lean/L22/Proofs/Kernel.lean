import Proofs.Words
open Aeneas Aeneas.Std Result
namespace L22
set_option maxHeartbeats 1000000

def ZeroBranch (a b : Usize) : Prop := a.val< 40 ∨ b.val< 40
instance (a b : Usize) : Decidable (ZeroBranch a b) := by unfold ZeroBranch; infer_instance

def Length (a b : Usize) : Nat := a.val+b.val-1

theorem branch_equation (a b : Usize) (ha : a≠0#usize) (hb : b≠0#usize) :
    Engine.nmod_poly.mul_table_len a b =
      if ZeroBranch a b then ok (0#usize) else
        (do let s ← UScalar.tryMk .Usize (a.val+b.val)
            s-1#usize) := by
  unfold Engine.nmod_poly.mul_table_len
  simp only [ha,hb,ite_false,lift,bind_ok]
  have hcut : (core.cmp.impls.OrdUsize.min a b< Engine.nmod_poly.MUL_CUTOFF) ↔ ZeroBranch a b := by
    simp only [Engine.nmod_poly.MUL_CUTOFF,ZeroBranch]
    scalar_tac
  simp only [hcut]
  split
  · rfl
  · rfl

theorem full_equation (a b : Usize) :
    Engine.nmod_poly.mul_table_len a b =
      if ZeroBranch a b then ok (0#usize) else
        (do let s ← UScalar.tryMk .Usize (a.val+b.val)
            s-1#usize) := by
  by_cases ha : a=0#usize
  · simp [Engine.nmod_poly.mul_table_len,ha,ZeroBranch]
  · by_cases hb : b=0#usize
    · simp [Engine.nmod_poly.mul_table_len,ha,hb,ZeroBranch]
    · exact branch_equation a b ha hb

theorem zero_exact (a b : Usize) (hz : ZeroBranch a b) :
    Engine.nmod_poly.mul_table_len a b=ok (0#usize) := by
  rw [full_equation,if_pos hz]

@[step] theorem positive_exact (a b : Usize) (hz : ¬ ZeroBranch a b)
    (hfit : a.val+b.val≤ Usize.max) :
    Engine.nmod_poly.mul_table_len a b ⦃ r => r.val=Length a b ∧ 79≤ r.val ⦄ := by
  have hp : 40≤ a.val ∧ 40≤ b.val := by unfold ZeroBranch at hz; omega
  rw [full_equation,if_neg hz]
  change (do let s ← a+b; s-1#usize) ⦃ r => r.val=Length a b ∧ 79≤ r.val ⦄
  step as ⟨s,hs⟩
  step as ⟨r,hr⟩
  constructor
  · simpa [Length,hs] using hr
  · omega

theorem checked_overflow (a b : Usize) (hz : ¬ ZeroBranch a b) (hfit : Usize.max< a.val+b.val) :
    Engine.nmod_poly.mul_table_len a b=fail .integerOverflow := by
  rw [full_equation,if_neg hz,tryMk_fail _ hfit]
  simp
end L22
