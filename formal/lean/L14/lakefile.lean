import Lake
open Lake DSL
require aeneas from "../vendor/aeneas-lean"
package L14
lean_lib Primitives
lean_lib Bound
@[default_target] lean_lib Proofs where
  globs := #[.submodules `Proofs]
