# GNU Octave fallback

**Distribution is blocked while corresponding source is incomplete.**
The eight binary pins identify the March 11, 2026 xeus-octave JupyterLite
deployment. Each original URL is `base` followed by the file key. The
original SHA-256 and the published `wire` digest are separate. Node's gzip
at level 9 leaves both compressed mounts alone. The notebook fetches only
`/vendor/octave/<version>/<wire>.bin` and verifies even cached responses.

## Source mirror

Use Node 24.21.0, Python 3.11+ with PyYAML, curl and Git. After the usual
CLI and web builds, run

```sh
node scripts/vendor-octave.mjs --sources-only
node scripts/test-octave-sources.mjs --mirror
```

This writes the verified subset and generated `SOURCES.md` in
`build/octave-mirror/source/` without enabling runtime staging. Preserve the
cache for repeat builds. The mirror contains unmodified release archives,
metadata tars from the emscripten-forge-4x packages, and full Git snapshots
of the matching recipe revisions. Each metadata tar preserves the package’s
`info/recipe/` files, including patches, plus the index, about and paths
records. Only conda metadata is read. Release archives stay closed.

For a pin update, compare the deployment hashes with `info/paths.json`.
Record the package hash from repodata, resolved host packages from the
rendered recipe, and the URL and SHA-256 from its finalized sources.
Compare the recipe tree (excluding generated rendered and variant metadata)
with Git. A matching tree identifies the recipe contents. The actual build
checkout is unrecorded. The staging and offline publication checks compare
the pins with the metadata again, including for cached downloads.

## Remaining gaps

Only liboctave, libxeus and libz match package hashes. The kernel JS, Wasm
and interpreter library differ. Prefix markers on the latter two leave
relocation to verify. Neither mount has a package digest or packing recipe.
Neither channel lists fuzzy-logic-toolkit or splines. The toolchain and
linked library questions are listed in the generated inventory. Keep the
release blocked until the deployment and every input can be verified.

For standalone development only, after building the CLI, run

```sh
SAGEBRUSH_OCTAVE_TEST=1 node scripts/vendor-octave.mjs
SAGEBRUSH_OCTAVE_TEST=1 SAGEBRUSH_NO_SITE=1 bun web/build.ts
CHROME=google-chrome bun web/fallback/test-fallback-runtimes.mjs --octave
```

The browser suite reports incomplete coverage as a failure even in a test
build. The offline build serves the inventory and archives beside the
binaries under the version's `source/` directory. Run target → About links
to the inventory and LICENSES. The runtime never fetches source downloads.
