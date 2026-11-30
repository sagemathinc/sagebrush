import Lake
open Lake DSL
require aeneas from "../vendor/aeneas-lean"
package L13
lean_lib Primitives
lean_lib Potrf
lean_lib Potrs
lean_lib LuSolve
lean_lib Cond
@[default_target] lean_lib Proofs where
  globs := #[.submodules `Proofs]
