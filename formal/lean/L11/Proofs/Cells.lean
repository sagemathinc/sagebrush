import Proofs.Grid
open Aeneas Aeneas.Std Result
namespace L11
set_option maxHeartbeats 4000000

theorem rowRun_cells {α : Type} [Inhabited α] (ld i p n j c : Nat) (v : List α)
    (hi : i<ld) (hp : p<ld) (hc : j≤c) (hcn : c<j+n)
    (hs : ∀ q, j≤q → q<j+n → i+q*ld<v.length ∧ p+q*ld<v.length) :
    (rowRun ld i p n j v)[i+c*ld]! = v[p+c*ld]! ∧
    (rowRun ld i p n j v)[p+c*ld]! = v[i+c*ld]! := by
  induction n generalizing j v with
  | zero => omega
  | succ n ih =>
    rw [rowRun]
    by_cases he : c=j
    · subst c
      have hb := hs j (by omega) (by omega)
      have hfi : ∀ q, j+1≤q → q<j+1+n → i+j*ld≠i+q*ld ∧ i+j*ld≠p+q*ld := by
        intro q hq hqn
        constructor
        · simpa [Nat.add_comm] using column_address_ne ld j q i i (by omega) hi hi
        · simpa [Nat.add_comm] using column_address_ne ld j q i p (by omega) hi hp
      have hfp : ∀ q, j+1≤q → q<j+1+n → p+j*ld≠i+q*ld ∧ p+j*ld≠p+q*ld := by
        intro q hq hqn
        constructor
        · simpa [Nat.add_comm] using column_address_ne ld j q p i (by omega) hp hi
        · simpa [Nat.add_comm] using column_address_ne ld j q p p (by omega) hp hp
      rw [rowRun_frame _ _ _ _ _ _ _ hfi,rowRun_frame _ _ _ _ _ _ _ hfp]
      simp [trans_get v _ _ _ hb.1 hb.2]
      intro h
      simp [h]
    · have ht := ih (j+1) (trans v (i+j*ld) (p+j*ld)) (by omega) (by omega)
        (by intro q hq hqn; simpa using hs q (by omega) (by omega))
      have hpi : p+c*ld≠i+j*ld := by simpa [Nat.add_comm] using column_address_ne ld c j p i he hp hi
      have hpp : p+c*ld≠p+j*ld := by simpa [Nat.add_comm] using column_address_ne ld c j p p he hp hp
      have hii : i+c*ld≠i+j*ld := by simpa [Nat.add_comm] using column_address_ne ld c j i i he hi hi
      have hip : i+c*ld≠p+j*ld := by simpa [Nat.add_comm] using column_address_ne ld c j i p he hi hp
      simpa only [trans_frame _ _ _ _ hpi hpp,trans_frame _ _ _ _ hii hip] using ht

@[step] theorem swap_rows_cells {α : Type} [Inhabited α] (a : Slice α) (ld cols i p : Usize)
    (hi : i.val<ld.val) (hp : p.val<ld.val)
    (hs : ∀ j, j<cols.val → i.val+j*ld.val<a.length ∧ p.val+j*ld.val<a.length) :
    SwapRows.lu.swap_rows a ld cols i p ⦃ b => ∀ c, c<cols.val →
      b.val[i.val+c*ld.val]! = a.val[p.val+c*ld.val]! ∧
      b.val[p.val+c*ld.val]! = a.val[i.val+c*ld.val]! ⦄ := by
  apply WP.spec_mono (swap_rows_exact a ld cols i p hs)
  intro b hb c hc
  rw [hb]
  exact rowRun_cells _ _ _ _ _ _ _ hi hp (by omega) (by simpa using hc) (by simpa using hs)

@[step] theorem laswp_row_order {α : Type} [Inhabited α]
    (a : Slice α) (ld cols : Usize) (piv : Slice Usize) (k0 k1 : Usize)
    (hoff : ∀ j, j<cols.val → j*ld.val ≤ a.length)
    (hpiv : ∀ j, j<cols.val → ∀ k, k0.val≤k → k<k1.val →
      k<piv.length ∧ k<a.length-j*ld.val ∧ piv.val[k]!.val<a.length-j*ld.val)
    (hrows : ∀ k, k0.val≤k → k<k1.val → k<ld.val ∧ piv.val[k]!.val<ld.val) :
    Laswp.lu.laswp a ld cols piv k0 k1 ⦃ b =>
      b.val = run (fun k => rowRun ld.val k piv.val[k]!.val cols.val 0) (k1.val-k0.val) k0.val a.val ⦄ := by
  apply WP.spec_mono (laswp_exact a ld cols piv k0 k1 hoff hpiv)
  intro b hb
  rw [hb]
  apply columnRun_row_order
  · simpa using hoff
  · intro c hc hcn k hk0 hk1
    exact (hpiv c (by omega) k hk0 hk1).2
  · exact hrows
end L11
