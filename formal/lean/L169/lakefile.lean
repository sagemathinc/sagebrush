import Lake
open Lake DSL
require aeneas from "../vendor/aeneas-lean"
package L169
@[default_target] lean_lib Engine where
  roots := #[`Engine.Types, `Engine.Funs]
@[default_target] lean_lib Release where
  roots := #[`Release.Types, `Release.Funs]
@[default_target] lean_lib Proofs where
  globs := #[.submodules `Proofs]
