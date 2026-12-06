import Proofs.Common
open Aeneas Aeneas.Std Result
namespace L13

@[simp] theorem potrf_residual (T : Type) (o : Option Never) :
    Potrf.core.option.Option.Insts.CoreOpsTry_traitFromResidualOptionNever.from_residual T o = .ok none := by
  unfold Potrf.core.option.Option.Insts.CoreOpsTry_traitFromResidualOptionNever.from_residual
  rw [residual_discriminant_true o]
  simp [_root_.core.intrinsics.assume, L12Primitive.assume]

@[simp] theorem potrf_branch_none (T : Type) :
    Potrf.core.option.Option.Insts.CoreOpsTry_traitTry.branch (none : Option T) =
    .ok (core.ops.control_flow.ControlFlow.Break none) := rfl

@[simp] theorem potrf_branch_some (x : T) :
    Potrf.core.option.Option.Insts.CoreOpsTry_traitTry.branch (some x) =
    .ok (core.ops.control_flow.ControlFlow.Continue x) := rfl

@[simp] theorem potrs_residual (T : Type) (o : Option Never) :
    Potrs.core.option.Option.Insts.CoreOpsTry_traitFromResidualOptionNever.from_residual T o = .ok none := by
  unfold Potrs.core.option.Option.Insts.CoreOpsTry_traitFromResidualOptionNever.from_residual
  rw [residual_discriminant_true o]
  simp [_root_.core.intrinsics.assume, L12Primitive.assume]

@[simp] theorem potrs_branch_none (T : Type) :
    Potrs.core.option.Option.Insts.CoreOpsTry_traitTry.branch (none : Option T) =
    .ok (core.ops.control_flow.ControlFlow.Break none) := rfl

@[simp] theorem potrs_branch_some (x : T) :
    Potrs.core.option.Option.Insts.CoreOpsTry_traitTry.branch (some x) =
    .ok (core.ops.control_flow.ControlFlow.Continue x) := rfl

@[simp] theorem lusolve_residual (T : Type) (o : Option Never) :
    LuSolve.core.option.Option.Insts.CoreOpsTry_traitFromResidualOptionNever.from_residual T o = .ok none := by
  unfold LuSolve.core.option.Option.Insts.CoreOpsTry_traitFromResidualOptionNever.from_residual
  rw [residual_discriminant_true o]
  simp [_root_.core.intrinsics.assume, L12Primitive.assume]

@[simp] theorem lusolve_branch_none (T : Type) :
    LuSolve.core.option.Option.Insts.CoreOpsTry_traitTry.branch (none : Option T) =
    .ok (core.ops.control_flow.ControlFlow.Break none) := rfl

@[simp] theorem lusolve_branch_some (x : T) :
    LuSolve.core.option.Option.Insts.CoreOpsTry_traitTry.branch (some x) =
    .ok (core.ops.control_flow.ControlFlow.Continue x) := rfl

end L13
