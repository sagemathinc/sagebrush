import Aeneas
open Aeneas Aeneas.Std Result
namespace L10
set_option maxHeartbeats 2000000
abbrev U : Nat := 2^128-1
def square (n : Nat) : Nat := (n-1)*(n-1)
def count (n cap : Nat) : Nat := min (U / square n) cap

theorem square_bounds (n : Nat) (hn : 2 ≤ n) (hword : n < 2^64) :
    0 < square n ∧ square n ≤ U := by
  have hp : 0 < n-1 := by omega
  have hm : n-1 ≤ 2^64-2 := by omega
  have hh := Nat.mul_self_le_mul_self hm
  constructor
  · exact Nat.mul_pos hp hp
  · unfold square
    norm_num at hh ⊢
    omega

theorem count_properties (n cap : Nat) (hs : 0 < square n)
    (hS : square n ≤ U) (hc : 0 < cap) :
    1 ≤ count n cap ∧ count n cap ≤ cap ∧
    count n cap * square n ≤ U ∧
    (count n cap < cap → U < (count n cap+1)*square n) := by
  have hq : 1 ≤ U / square n := (Nat.le_div_iff_mul_le hs).2 (by simpa)
  have hk : count n cap ≤ U / square n := min_le_left _ _
  refine ⟨le_min hq hc,min_le_right _ _,?_,?_⟩
  · exact le_trans (Nat.mul_le_mul_right (square n) hk) (Nat.div_mul_le_self U (square n))
  · intro h
    have he : count n cap = U / square n := by unfold count at *; omega
    rw [he]
    exact (Nat.div_lt_iff_lt_mul hs).1 (Nat.lt_succ_self _)

theorem next_product_safe (n k t acc x y : Nat) (hn : 2 ≤ n)
    (hk : k*square n ≤ U) (ht : t < k) (ha : acc ≤ t*square n)
    (hx : x < n) (hy : y < n) :
    acc+x*y ≤ (t+1)*square n ∧ (t+1)*square n ≤ k*square n ∧ k*square n ≤ U := by
  have hp : x*y ≤ square n := Nat.mul_le_mul (by omega) (by omega)
  have hstep := Nat.mul_le_mul_right (square n) (Nat.succ_le_of_lt ht)
  refine ⟨?_,hstep,hk⟩
  calc
    acc+x*y ≤ t*square n+square n := Nat.add_le_add ha hp
    _ = (t+1)*square n := by ring

theorem sum_products_le (n : Nat) (xs : List (Nat × Nat))
    (h : ∀ xy ∈ xs, xy.1 < n ∧ xy.2 < n) :
    (xs.map (fun xy => xy.1*xy.2)).sum ≤ xs.length*square n := by
  induction xs with
  | nil => simp
  | cons xy xs ih =>
    have hxy := h xy (by simp)
    have ht : ∀ z ∈ xs, z.1<n ∧ z.2<n := by intro z hz; exact h z (by simp [hz])
    have hp : xy.1*xy.2 ≤ square n := Nat.mul_le_mul (by omega) (by omega)
    have hi := ih ht
    simp only [List.map_cons,List.sum_cons,List.length_cons]
    nlinarith

theorem batch_sum_safe (n k : Nat) (xs : List (Nat × Nat))
    (h : ∀ xy ∈ xs, xy.1 < n ∧ xy.2 < n)
    (hlen : xs.length ≤ k) (hk : k*square n ≤ U) :
    (xs.map (fun xy => xy.1*xy.2)).sum ≤ U :=
  le_trans (sum_products_le n xs h) (le_trans (Nat.mul_le_mul_right (square n) hlen) hk)
end L10
