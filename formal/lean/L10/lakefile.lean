import Lake
open Lake DSL
require aeneas from "../vendor/aeneas-lean"
package L10
lean_lib PolyBatch
lean_lib MatrixBatch
@[default_target] lean_lib Proofs where
  globs := #[.submodules `Proofs]
