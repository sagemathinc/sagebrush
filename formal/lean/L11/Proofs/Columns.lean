import Proofs.Consequences
open Aeneas Aeneas.Std Result
namespace L11
set_option maxHeartbeats 4000000

theorem trans_get {α : Type} [Inhabited α] (v : List α) (x y z : Nat)
    (hx : x<v.length) (hy : y<v.length) :
    (trans v x y)[z]! = if z=x then v[y]! else if z=y then v[x]! else v[z]! := by
  by_cases hzx : z=x <;> by_cases hzy : z=y <;> simp_all [trans]

theorem suffix_trans {α : Type} [Inhabited α] (v : List α) (off x y : Nat)
    (hx : x<v.length-off) (hy : y<v.length-off) :
    v.setSlice! off (trans (v.drop off) x y) = trans v (off+x) (off+y) := by
  apply List.ext_getElem!
  · simp
  · intro z
    by_cases hz : z<v.length
    · by_cases hb : z<off
      · rw [List.getElem!_setSlice!_prefix _ _ _ _ hb]
        rw [trans_frame]
        all_goals omega
      · have hzoff : off ≤ z := by omega
        rw [List.getElem!_setSlice!_middle]
        · rw [trans_get _ _ _ _ (by simpa using hx) (by simpa using hy)]
          rw [trans_get v (off+x) (off+y) z (by omega) (by omega)]
          simp only [List.getElem!_drop]
          split_ifs <;> congr 1 <;> omega
        · simp only [trans_length,List.length_drop]
          omega
    · rw [getElem!_neg _ _ (by simpa using hz),getElem!_neg _ _ (by simpa using hz)]

@[simp] theorem columnRun_empty {α : Type} [Inhabited α] (ld : Nat) (piv : List Usize) (k0 k1 n j : Nat) (v : List α)
    (hk : k1≤k0) : columnRun ld piv k0 k1 n j v = v := by
  induction n generalizing j v with
  | zero => rfl
  | succ n ih => simp [columnRun,Nat.sub_eq_zero_of_le hk,pivotRun,ih,List.setSlice!_drop]

@[step] theorem laswp_empty {α : Type} [Inhabited α]
    (a : Slice α) (ld cols : Usize) (piv : Slice Usize) (k0 k1 : Usize)
    (hk : k1.val ≤ k0.val) (hoff : ∀ j, j<cols.val → j*ld.val ≤ a.length) :
    Laswp.lu.laswp a ld cols piv k0 k1 ⦃ b => b=a ⦄ := by
  apply WP.spec_mono (laswp_exact a ld cols piv k0 k1 hoff (by intro j hj k hk0 hk1; omega))
  intro b hb
  apply Slice.ext
  simpa [columnRun_empty _ _ _ _ _ _ _ hk] using hb

theorem suffix_pivots_perm {α : Type} [Inhabited α] (v : List α) (off : Nat) (piv : List Usize) (n k : Nat)
    (hs : ∀ q, k≤q → q<k+n → q<v.length-off ∧ piv[q]!.val<v.length-off) :
    (v.setSlice! off (pivotRun piv n k (v.drop off))).Perm v := by
  have hp := pivotRun_perm piv n k (v.drop off) (by simpa using hs)
  have he : v.setSlice! off (pivotRun piv n k (v.drop off)) = v.take off ++ pivotRun piv n k (v.drop off) := by
    simp [List.setSlice!,List.take_of_length_le]; omega
  rw [he]
  simpa using List.Perm.append_left (v.take off) hp

theorem columnRun_perm {α : Type} [Inhabited α] (ld : Nat) (piv : List Usize) (k0 k1 n j : Nat) (v : List α)
    (hs : ∀ c, j≤c → c<j+n → ∀ k, k0≤k → k<k1 → k<v.length-c*ld ∧ piv[k]!.val<v.length-c*ld) :
    (columnRun ld piv k0 k1 n j v).Perm v := by
  induction n generalizing j v with
  | zero => exact List.Perm.refl _
  | succ n ih =>
    have hp := suffix_pivots_perm v (j*ld) piv (k1-k0) k0 (by intro q hq hqn; exact hs j (by omega) (by omega) q hq (by omega))
    exact (ih (j+1) _ (by intro c hc hcn k hk0 hk1; simpa using hs c (by omega) (by omega) k hk0 hk1)).trans hp

theorem columnRun_frame {α : Type} [Inhabited α] (ld : Nat) (piv : List Usize) (k0 k1 n j z : Nat) (v : List α)
    (hz : z<v.length)
    (hs : ∀ c, j≤c → c<j+n → ∀ k, k0≤k → k<k1 → z≠c*ld+k ∧ z≠c*ld+piv[k]!.val) :
    (columnRun ld piv k0 k1 n j v)[z]! = v[z]! := by
  induction n generalizing j v with
  | zero => rfl
  | succ n ih =>
    rw [columnRun, ih (j+1) _ (by simpa using hz) (by intro c hc hcn k hk0 hk1; exact hs c (by omega) (by omega) k hk0 hk1)]
    by_cases hb : z<j*ld
    · exact List.getElem!_setSlice!_prefix _ _ _ _ hb
    · rw [List.getElem!_setSlice!_middle]
      · rw [pivotRun_frame piv (k1-k0) k0 (z-j*ld) _]
        · simp only [List.getElem!_drop]; congr 1; omega
        · intro q hq hqn
          have h := hs j (by omega) (by omega) q hq (by omega)
          constructor <;> omega
      · simp; omega
end L11
