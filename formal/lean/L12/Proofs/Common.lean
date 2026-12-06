import Span.Funs
import GetrfWork.Funs
import GetrsWork.Funs
open Aeneas Aeneas.Std Result
namespace L12
set_option maxHeartbeats 2000000

abbrev W : Nat := Usize.max
abbrev S : Nat := 155648

def optionVal (o : Option Usize) : Option Nat := o.map (fun x => x.val)
def represent (n : Nat) : Option Nat := if n ≤ W then some n else none
def spanValue (r c d : Nat) : Option Nat :=
  if d < max r 1 then none
  else if r = 0 ∨ c = 0 then some 0
  else represent ((c-1)*d+r)

theorem never_empty (n : Never) : False := by cases n

theorem option_never_none (o : Option Never) : o = none := by
  cases o with
  | none => rfl
  | some n => cases n

theorem assume_true : L12Primitive.assume true = .ok () := by
  simp [L12Primitive.assume]

theorem assume_false : L12Primitive.assume false = .fail .undef := by
  simp [L12Primitive.assume]

theorem residual_discriminant_true (o : Option Never) :
    (read_discriminant o = (0#isize)) := by
  rw [option_never_none o]
  rfl

theorem checked_mul_value (x y : Usize) :
    optionVal (Usize.checked_mul x y) = represent (x.val*y.val) := by
  have h := Usize.checked_mul_bv_spec x y
  cases he : Usize.checked_mul x y with
  | none =>
    simp only [he] at h
    simp [optionVal,represent,W,show ¬ x.val*y.val ≤ W by exact Nat.not_le.mpr h]
  | some z =>
    simp only [he] at h
    simp [optionVal,represent,W,h.1,h.2.1]

theorem checked_add_value (x y : Usize) :
    optionVal (Usize.checked_add x y) = represent (x.val+y.val) := by
  have h := Usize.checked_add_bv_spec x y
  cases he : Usize.checked_add x y with
  | none =>
    simp only [he] at h
    simp [optionVal,represent,W,show ¬ x.val+y.val ≤ W by exact Nat.not_le.mpr h]
  | some z =>
    simp only [he] at h
    simp [optionVal,represent,W,h.1,h.2.1]

end L12
