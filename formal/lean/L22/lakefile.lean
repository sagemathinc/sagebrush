import Lake
open Lake DSL
require aeneas from "../vendor/aeneas-lean"
package L22
lean_lib Engine
@[default_target] lean_lib Proofs where
  globs := #[.submodules `Proofs]
