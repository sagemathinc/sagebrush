# Qhull for scipy.spatial

The files in `libqhull_r/` are unchanged from
`subprojects/qhull_r/libqhull_r/` in the SciPy 1.18.1 source distribution
(SHA-256 52c4b7422442aba924d03ad4019852b08a92e64ea187b933135687bfe2747307).
`node scripts/build-qhull.mjs --check` checks the complete vendored file list
and hashes against `SHA256SUMS` and both verbatim copyright notices.
`bridge.c` and `include/setjmp.h` are Sagebrush glue.
Only the library and headers needed here are included. The host supplies
the allocation, logging and exit hooks. See COPYING.txt and NOTICE.md.

Build with `node scripts/build-qhull.mjs` (also part of build-engine).
On Linux x86-64 the build installs the Zig wheel pinned by hash in
`scripts/native-build-requirements.txt` (also used for releases) in
the target directory. On other platforms, use the same release on PATH
or set ZIG to its executable.
The compiler supplies the wasm32-wasi C library. No filesystem or clock
access is granted. The CLI and browser use the published module like the
other engine artifacts.

The first construction loads the module. Each call gets a fresh instance
on zeroed memory with a 2 MiB initial size. Its maximum is the least of
the engine allowance, the array byte allowance and the wasm32 address
space, minus outstanding retired memory, rounded down to 64 KiB pages.
A refused allocation raises MemoryError. The bridge follows SciPy's facet traversal, including the
orientation swap for 2-D Delaunay and the Voronoi callback's visit numbers.
It emits contiguous arrays, prefixing each variable-length row with its
length. The host copies them into NumPy storage before discarding the
instance. A Qhull longjmp exits to the host, including a failed QJ attempt
that would require a restart. Incremental construction is unavailable.
