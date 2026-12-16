import Proofs.Descriptors
open Aeneas Aeneas.Std Result
namespace L14

theorem pairVal_injective : Function.Injective pairVal := by
  intro x y h
  cases x with
  | none => cases y <;> simp_all [pairVal]
  | some p =>
    cases y with
    | none => simp_all [pairVal]
    | some q =>
      simp only [pairVal,Option.map_some,Option.some.injEq,Prod.mk.injEq] at h
      have h1 := UScalar.val_eq_imp p.1 q.1 h.1
      have h2 := UScalar.val_eq_imp p.2 q.2 h.2
      cases p; cases q; simp_all

theorem value_none_iff (s n c : Nat) (f : Facts) :
  spanValue s n f c = none ↔ ¬ good s n f c := by
  by_cases h : good s n f c <;> simp [spanValue,h]

theorem value_some_iff (s n c a b : Nat) (f : Facts) :
  spanValue s n f c = some (a,b) ↔ good s n f c ∧ a=s ∧ b=s+n := by
  by_cases h : good s n f c
  · simp [spanValue,h,eq_comm]
  · simp [spanValue,h]

theorem empty_value (s c : Nat) (f : Facts) : spanValue s 0 f c = some (s,s) := by
  simp [spanValue,good]

theorem good_nonempty (s n c : Nat) (f : Facts) (hn : n ≠ 0) (h : good s n f c) :
  0<s ∧ f.floor.val ≤ s ∧ n ≤ c ∧ s+n ≤ U ∧ s+n ≤ f.mem.val := by
  simpa [good,hn] using h

theorem accepted_ordered (s n c a b : Nat) (f : Facts)
    (h : spanValue s n f c = some (a,b)) : a ≤ b ∧ b-a=n := by
  have hh := (value_some_iff s n c a b f).mp h
  omega

theorem accepted_byte (s n c a b i : Nat) (f : Facts)
    (h : spanValue s n f c = some (a,b)) (hi : i<n) :
    0<a+i ∧ f.floor.val ≤ a+i ∧ a+i<b ∧ a+i<f.mem.val ∧ a+i ≤ U ∧ n ≤ c := by
  have hh := (value_some_iff s n c a b f).mp h
  have hg := good_nonempty s n c f (by omega) hh.1
  omega

theorem descriptor_fixed_value (d : U64) (f : Facts) :
  descriptorValue d.val 11 f =
    if d.val%4=0 ∧ 0<d.val ∧ f.floor.val≤d.val ∧ 44≤f.max_len.val ∧ d.val+44≤f.mem.val
    then some (d.val,d.val+44) else none := by
  have hm : f.mem.val ≤ U := by dsimp [U]; scalar_tac
  unfold descriptorValue spanValue good
  norm_num
  split_ifs <;> simp_all <;> omega

theorem fixed_descriptor_slots (d : Nat) (w j : Nat) (hd : d%4=0) (hj : j<w) :
  (d+4*j)%4=0 ∧ d≤d+4*j ∧ d+4*j+4≤d+4*w := by
  constructor
  · omega
  constructor
  · omega
  · omega

theorem caller_word_counts_fit :
  11*4≤W ∧ 13*4≤W ∧ 8*4≤W := by dsimp[W]; scalar_tac

theorem descriptor_words_zero (d : Nat) (f : Facts) :
  descriptorValue d 0 f = if d%4=0 then some (d,d) else none := by
  simp [descriptorValue,empty_value]

end L14
