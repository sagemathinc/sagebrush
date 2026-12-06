import Aeneas
open Aeneas Aeneas.Std Result
namespace L15
set_option maxHeartbeats 3000000
abbrev B : Nat := 2^64
theorem shoup_bounds (B n a w wp : Nat)
    (hB : 0 < B) (hn : 0 < n) (ha : a < B)
    (hwp : wp = w * B / n) :
    let q := a * wp / B
    q * n ≤ a * w ∧ a * w - q * n < 2*n := by
  dsimp only
  have hwlow : wp * n ≤ w * B := by
    rw [hwp]
    exact Nat.div_mul_le_self _ _
  have hwhigh : w * B < (wp + 1) * n := by
    rw [hwp]
    simpa [Nat.mul_comm] using Nat.lt_mul_div_succ (w*B) hn
  have hqlow : (a * wp / B) * B ≤ a * wp := Nat.div_mul_le_self _ _
  have hqhigh : a * wp < (a * wp / B + 1) * B := by
    simpa [Nat.mul_comm] using Nat.lt_mul_div_succ (a*wp) hB
  have hlow1 := Nat.mul_le_mul_right n hqlow
  have hlow2 := Nat.mul_le_mul_left a hwlow
  have hlow : (a * wp / B) * n ≤ a * w := by
    nlinarith
  have hhigh1 := Nat.mul_le_mul_left a (Nat.le_of_lt hwhigh)
  have hhigh2 := Nat.mul_lt_mul_of_pos_right hqhigh hn
  have hhigh3 := Nat.mul_lt_mul_of_pos_right ha hn
  constructor
  · exact hlow
  · have : a * w < (a * wp / B) * n + 2*n := by nlinarith
    omega

theorem shoup_remainder (x q n : Nat) (h : q*n ≤ x) :
    (x-q*n) % n = x % n := by
  have heq : x = q*n + (x-q*n) := by omega
  conv_rhs => rw [heq]
  simp


theorem reciprocal_bounds (p x r : Nat) (hp : 0 < p) (hx : x < B)
    (hr : r = B/p) :
    (x*r/B)*p ≤ x ∧ x-(x*r/B)*p < 2*p := by
  have h := shoup_bounds B p x 1 r (by norm_num[B]) hp hx (by simpa using hr)
  simpa using h

theorem corrected_mod (p x q : Nat) (hp : 0 < p) (hq : q*p ≤ x)
    (ht : x-q*p < 2*p) :
    let t := x-q*p
    let y := if p ≤ t then t-p else t
    y = x%p ∧ y<p := by
  dsimp only
  have hm := shoup_remainder x q p hq
  split_ifs with h
  · have hy : x-q*p-p < p := by omega
    have hmod := shoup_remainder (x-q*p) 1 p (by simpa using h)
    simp only [Nat.one_mul,Nat.mod_eq_of_lt hy] at hmod
    exact ⟨hmod.trans hm,hy⟩
  · have hy : x-q*p < p := by omega
    rw [Nat.mod_eq_of_lt hy] at hm
    exact ⟨hm,hy⟩
end L15
