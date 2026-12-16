import Proofs.Columns
open Aeneas Aeneas.Std Result
namespace L11
set_option maxHeartbeats 4000000

theorem trans_commute {α : Type} [Inhabited α] (v : List α) (a b c d : Nat)
    (hac : a≠c) (had : a≠d) (hbc : b≠c) (hbd : b≠d) :
    trans (trans v a b) c d = trans (trans v c d) a b := by
  change ((trans v a b).set c (trans v a b)[d]!).set d (trans v a b)[c]! =
    ((trans v c d).set a (trans v c d)[b]!).set b (trans v c d)[a]!
  rw [trans_frame v a b d (Ne.symm had) (Ne.symm hbd),
      trans_frame v a b c (Ne.symm hac) (Ne.symm hbc),
      trans_frame v c d b hbc hbd, trans_frame v c d a hac had]
  unfold trans
  rw [List.set_comm _ _ hbc, List.set_comm _ _ hac,
      List.set_comm _ _ hbd, List.set_comm _ _ had]

theorem column_address_ne (ld c d x y : Nat) (hcd : c≠d) (hx : x<ld) (hy : y<ld) :
    c*ld+x ≠ d*ld+y := by
  by_contra h
  have hpos : 0<ld := by omega
  have h1 : (c*ld+x)/ld = c := by rw [Nat.mul_comm c ld,Nat.mul_add_div hpos]; simp [Nat.div_eq_of_lt hx]
  have h2 : (d*ld+y)/ld = d := by rw [Nat.mul_comm d ld,Nat.mul_add_div hpos]; simp [Nat.div_eq_of_lt hy]
  rw [h] at h1
  exact hcd (h1.symm.trans h2)

theorem disjoint_column_trans_commute {α : Type} [Inhabited α] (v : List α)
    (ld c d k p q r : Nat) (hcd : c≠d)
    (hk : k<ld) (hp : p<ld) (hq : q<ld) (hr : r<ld) :
    trans (trans v (c*ld+k) (c*ld+p)) (d*ld+q) (d*ld+r) =
      trans (trans v (d*ld+q) (d*ld+r)) (c*ld+k) (c*ld+p) :=
  trans_commute v _ _ _ _ (column_address_ne _ _ _ _ _ hcd hk hq)
    (column_address_ne _ _ _ _ _ hcd hk hr) (column_address_ne _ _ _ _ _ hcd hp hq)
    (column_address_ne _ _ _ _ _ hcd hp hr)

@[step] theorem swap_rows_spec {α : Type} [Inhabited α] (a : Slice α) (ld cols i p : Usize)
    (hs : ∀ j, j<cols.val → i.val+j*ld.val<a.length ∧ p.val+j*ld.val<a.length) :
    SwapRows.lu.swap_rows a ld cols i p ⦃ b =>
      b.val = rowRun ld.val i.val p.val cols.val 0 a.val ∧ b.length=a.length ∧ b.val.Perm a.val ∧
      ∀ z, (∀ j, j<cols.val → z≠i.val+j*ld.val ∧ z≠p.val+j*ld.val) → b.val[z]! = a.val[z]! ⦄ := by
  apply WP.spec_mono (swap_rows_exact a ld cols i p hs)
  intro b hb
  refine ⟨hb,?_,?_,?_⟩
  · simp [Slice.length,hb]
  · rw [hb]
    exact rowRun_perm _ _ _ _ _ _ (by simpa using hs)
  · intro z hz
    rw [hb]
    exact rowRun_frame _ _ _ _ _ _ _ (by simpa using hz)

@[step] theorem laswp_spec {α : Type} [Inhabited α]
    (a : Slice α) (ld cols : Usize) (piv : Slice Usize) (k0 k1 : Usize)
    (hoff : ∀ j, j<cols.val → j*ld.val ≤ a.length)
    (hpiv : ∀ j, j<cols.val → ∀ k, k0.val≤k → k<k1.val →
      k<piv.length ∧ k<a.length-j*ld.val ∧ piv.val[k]!.val<a.length-j*ld.val) :
    Laswp.lu.laswp a ld cols piv k0 k1 ⦃ b =>
      b.val = columnRun ld.val piv.val k0.val k1.val cols.val 0 a.val ∧ b.length=a.length ∧ b.val.Perm a.val ∧
      ∀ z, z<a.length → (∀ j, j<cols.val → ∀ k, k0.val≤k → k<k1.val → z≠j*ld.val+k ∧ z≠j*ld.val+piv.val[k]!.val) → b.val[z]! = a.val[z]! ⦄ := by
  apply WP.spec_mono (laswp_exact a ld cols piv k0 k1 hoff hpiv)
  intro b hb
  refine ⟨hb,?_,?_,?_⟩
  · simp [Slice.length,hb]
  · rw [hb]
    exact columnRun_perm _ _ _ _ _ _ _ (by intro j hj hjn k hk0 hk1; exact (hpiv j (by omega) k hk0 hk1).2)
  · intro z hz hf
    rw [hb]
    exact columnRun_frame _ _ _ _ _ _ _ _ hz (by simpa using hf)
end L11
