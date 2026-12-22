import Lake
open Lake DSL
require aeneas from "../vendor/aeneas-lean"
package L16
lean_lib Engine
@[default_target] lean_lib Proofs where
  globs := #[.submodules `Proofs]
