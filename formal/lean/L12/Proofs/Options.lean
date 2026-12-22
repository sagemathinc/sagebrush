import Proofs.Common
open Aeneas Aeneas.Std Result
namespace L12

@[simp] theorem span_residual (T : Type) (o : Option Never) :
    Span.core.option.Option.Insts.CoreOpsTry_traitFromResidualOptionNever.from_residual T o = .ok none := by
  unfold Span.core.option.Option.Insts.CoreOpsTry_traitFromResidualOptionNever.from_residual
  rw [residual_discriminant_true o]
  simp [_root_.core.intrinsics.assume, L12Primitive.assume]

@[simp] theorem span_branch_none (T : Type) :
    Span.core.option.Option.Insts.CoreOpsTry_traitTry.branch (none : Option T) =
    .ok (core.ops.control_flow.ControlFlow.Break none) := rfl

@[simp] theorem span_branch_some (x : T) :
    Span.core.option.Option.Insts.CoreOpsTry_traitTry.branch (some x) =
    .ok (core.ops.control_flow.ControlFlow.Continue x) := rfl

@[simp] theorem getrfwork_residual (T : Type) (o : Option Never) :
    GetrfWork.core.option.Option.Insts.CoreOpsTry_traitFromResidualOptionNever.from_residual T o = .ok none := by
  unfold GetrfWork.core.option.Option.Insts.CoreOpsTry_traitFromResidualOptionNever.from_residual
  rw [residual_discriminant_true o]
  simp [_root_.core.intrinsics.assume, L12Primitive.assume]

@[simp] theorem getrfwork_branch_none (T : Type) :
    GetrfWork.core.option.Option.Insts.CoreOpsTry_traitTry.branch (none : Option T) =
    .ok (core.ops.control_flow.ControlFlow.Break none) := rfl

@[simp] theorem getrfwork_branch_some (x : T) :
    GetrfWork.core.option.Option.Insts.CoreOpsTry_traitTry.branch (some x) =
    .ok (core.ops.control_flow.ControlFlow.Continue x) := rfl

@[simp] theorem getrswork_residual (T : Type) (o : Option Never) :
    GetrsWork.core.option.Option.Insts.CoreOpsTry_traitFromResidualOptionNever.from_residual T o = .ok none := by
  unfold GetrsWork.core.option.Option.Insts.CoreOpsTry_traitFromResidualOptionNever.from_residual
  rw [residual_discriminant_true o]
  simp [_root_.core.intrinsics.assume, L12Primitive.assume]

@[simp] theorem getrswork_branch_none (T : Type) :
    GetrsWork.core.option.Option.Insts.CoreOpsTry_traitTry.branch (none : Option T) =
    .ok (core.ops.control_flow.ControlFlow.Break none) := rfl

@[simp] theorem getrswork_branch_some (x : T) :
    GetrsWork.core.option.Option.Insts.CoreOpsTry_traitTry.branch (some x) =
    .ok (core.ops.control_flow.ControlFlow.Continue x) := rfl

end L12
