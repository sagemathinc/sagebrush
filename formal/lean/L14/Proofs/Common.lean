import Bound.Funs
open Aeneas Aeneas.Std Result
namespace L14
set_option maxHeartbeats 2000000
abbrev U : Nat := U64.max
abbrev W : Nat := Usize.max
abbrev Facts := Bound.boundary.Facts

def pairVal (o : Option (U64 × U64)) : Option (Nat × Nat) :=
  o.map (fun p => (p.1.val,p.2.val))
def good (s n : Nat) (f : Facts) (c : Nat) : Prop :=
  n = 0 ∨ (0 < s ∧ f.floor.val ≤ s ∧ n ≤ c ∧ s+n ≤ U ∧ s+n ≤ f.mem.val)
instance (s n : Nat) (f : Facts) (c : Nat) : Decidable (good s n f c) :=
  inferInstanceAs (Decidable (n = 0 ∨ (0 < s ∧ f.floor.val ≤ s ∧ n ≤ c ∧ s+n ≤ U ∧ s+n ≤ f.mem.val)))

def spanValue (s n : Nat) (f : Facts) (c : Nat) : Option (Nat × Nat) :=
  if good s n f c then some (s,s+n) else none

theorem never_empty (n : Never) : False := by cases n
theorem option_never_none (o : Option Never) : o = none := by
  cases o with
  | none => rfl
  | some n => cases n
theorem assume_true : L12Primitive.assume true = .ok () := by simp [L12Primitive.assume]
theorem assume_false : L12Primitive.assume false = .fail .undef := by simp [L12Primitive.assume]
theorem residual_discriminant_true (o : Option Never) : read_discriminant o = (0#isize) := by
  rw [option_never_none o]; rfl
@[simp] theorem residual (T : Type) (o : Option Never) :
    Bound.core.option.Option.Insts.CoreOpsTry_traitFromResidualOptionNever.from_residual T o = .ok none := by
  unfold Bound.core.option.Option.Insts.CoreOpsTry_traitFromResidualOptionNever.from_residual
  rw [residual_discriminant_true o]
  simp [_root_.core.intrinsics.assume,L12Primitive.assume]
@[simp] theorem branch_none (T : Type) :
  Bound.core.option.Option.Insts.CoreOpsTry_traitTry.branch (none : Option T) =
  .ok (core.ops.control_flow.ControlFlow.Break none) := rfl
@[simp] theorem branch_some (x : T) :
  Bound.core.option.Option.Insts.CoreOpsTry_traitTry.branch (some x) =
  .ok (core.ops.control_flow.ControlFlow.Continue x) := rfl
@[step] theorem then_some_exact (b : Bool) (x : T) :
  Bound.core.bool.Bool.then_some b x ⦃ o => o = if b then some x else none ⦄ := by
  unfold Bound.core.bool.Bool.then_some
  split <;> simp_all

theorem usize_le_u64 : W ≤ U := by
  have h := Usize.bounds_eq
  rcases h with h | h <;> dsimp [W,U] <;> rw [h] <;> scalar_tac
@[step] theorem cast_usize_u64 (x : Usize) :
  lift (UScalar.cast .U64 x) ⦃ y => y.val = x.val ⦄ := by
  apply UScalar.cast_inBounds_spec
  have h := usize_le_u64
  simp only [UScalar.max_UScalarTy_U64_eq]
  have hx : x.val ≤ W := by dsimp [W]; scalar_tac
  exact le_trans hx h
theorem spec_to_eq (r : Result T) (x : T) (h : r ⦃ y => y = x ⦄) : r = .ok x := by
  cases r with
  | ret y => simp_all
  | vis e k => simp at h
  | div => simp at h
end L14
