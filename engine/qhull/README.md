# Qhull for scipy.spatial

The files in `libqhull_r/` are unchanged from
`subprojects/qhull_r/libqhull_r/` in the SciPy 1.18.1 source distribution
(SHA-256 52c4b7422442aba924d03ad4019852b08a92e64ea187b933135687bfe2747307).
Only the library and headers needed here are included. The host supplies
the allocation, logging and exit hooks. See COPYING.txt and NOTICE.md.

Build with `node scripts/build-qhull.mjs` (also part of build-engine).
On Linux x86-64 the build installs Zig 0.14.1 from a hash-pinned wheel in
the target directory. Alternatively set ZIG to that release's executable.
The compiler supplies the wasm32-wasi C library. No filesystem or clock
access is granted. The CLI and browser use the published module like the
other engine artifacts.

Each call instantiates the module on zeroed memory bounded by the engine
allowance. The bridge follows SciPy's facet traversal, including the
orientation swap for 2-D Delaunay and the Voronoi callback's visit numbers.
It emits contiguous arrays, prefixing each variable-length row with its
length. The host copies them into NumPy storage before discarding the
instance. A Qhull longjmp exits to the host, including a failed QJ attempt
that would require a restart. Incremental construction is unavailable.
