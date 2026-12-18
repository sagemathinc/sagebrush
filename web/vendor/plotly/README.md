# Plotly.js vendor bundle

Plotly.js 3.1.0, MIT; copyright Plotly Technologies Inc.
Only the strict custom partial bundle is shipped. It is loaded on the first
Plotly MIME output; no CDN is used.

Rebuild in a separate upstream source directory with Node 24 and the exact
v3.1.0 package-lock.json. Install with `npm ci --ignore-scripts` (no native
optional canvas build), then invoke:

```sh
node scripts/vendor-plotly.mjs /path/to/plotly.js-3.1.0
```

The input archive's SHA-256 is
`d92b6bb05d9d997b5406943b02991a046808a967d893f79972f2f7e5e6c137b3`.
The upstream lockfile's SHA-256 is
`43b58b2fa839d95f8fcf2a273d0fe757f8cfb6f8854e6a679f8ad618198c67b0`.
The builder verifies these source pins, records its actual input closure, and
writes provenance plus complete bundled dependency license texts.

The renderer and Python migration are original Sagebrush code; no Python
Plotly implementation was ported. The upstream JavaScript bundle is vendored,
with its upstream MIT license and dependency notices retained.

For dependencies without a standalone license file, the generated collector
uses the package's unambiguous MIT declaration and clearly marks the standard
MIT text as a fallback. It preserves existing README copyright/license lines,
without inventing a holder or year. Provenance includes exact package/README
hashes and frozen npm archive integrities. Only the actual bundled dependency
closure appears here; upstream build tools are not shipped.

Source inspection: release metadata/docs/licenses and custom-builder/config
files were inspected before bundling; snapshot/toImage and GL3D scene code was
later inspected to diagnose an export fixture. No Python implementation was
read or ported. Sagebrush's renderer, facade migration and helpers are original.
