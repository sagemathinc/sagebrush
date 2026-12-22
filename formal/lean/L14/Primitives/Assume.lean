module
public import Aeneas
public import Primitives.OptionDiscriminant
@[expose] public section
namespace L12Primitive
open Aeneas Aeneas.Std Result
/-- Rust assume: undefined inputs fail. No success is permitted for false. -/
def assume (b : Bool) : Result Unit :=
  if b then .ok () else .fail .undef
end L12Primitive

/-- Shared binding used by each independently generated External template. -/
def core.intrinsics.assume (b : Bool) : Aeneas.Std.Result Unit :=
  L12Primitive.assume b
