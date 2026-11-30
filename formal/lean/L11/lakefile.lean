import Lake
open Lake DSL
require aeneas from "../vendor/aeneas-lean"
package L11
lean_lib SwapRows
lean_lib Laswp
@[default_target] lean_lib Proofs where
  globs := #[.submodules `Proofs]
