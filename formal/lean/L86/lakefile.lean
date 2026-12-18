import Lake
open Lake DSL
require aeneas from "../vendor/aeneas-lean"
package L86
@[default_target] lean_lib Engine where
  roots := #[`Engine.Types, `Engine.Funs]
@[default_target] lean_lib Proofs where
  globs := #[.submodules `Proofs]
