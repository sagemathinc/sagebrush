import Lake
open Lake DSL
require aeneas from "../vendor/aeneas-lean"
package L12
lean_lib Primitives
lean_lib Span
lean_lib GetrfWork
lean_lib GetrsWork
@[default_target] lean_lib Proofs where
  globs := #[.submodules `Proofs]
