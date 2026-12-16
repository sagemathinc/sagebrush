# Aeneas Lean backend

`aeneas-lean` contains the Lean backend files with unchanged definitions used by the accepted packets, from Aeneas commit `b434e6e83413c88a359dd15a2068885ccc4744c2` (`backends/lean`). It models Rust standard-library operations and supplies proof automation. Mathlib and its transitive dependencies are fetched by the pinned Lake manifests; generated build files are excluded.

Upstream: https://github.com/AeneasVerif/aeneas/tree/b434e6e83413c88a359dd15a2068885ccc4744c2/backends/lean
