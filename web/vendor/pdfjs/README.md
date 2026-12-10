# PDF.js vendor files

PDF.js 6.5.438 (the npm package `pdfjs-dist`), Apache-2.0; copyright Mozilla
Foundation. `LICENSE` is the package's own.

Two files of the package are shipped, unmodified: `build/pdf.min.mjs` (the
display layer, bundled into the lazy chunk `sagebrush-pdf.js` from
`web/pdf/view.ts`) and `build/pdf.worker.min.mjs` (copied by `web/build.ts` to
`sagebrush-pdf-worker.js`, beside the chunk). The chunk is loaded when a PDF's
preview is first opened in the Files panel; no CDN is used. Both run after
`web/pdf/polyfill.ts`, which defines what PDF.js calls unchecked and an older
browser lacks (Map's and WeakMap's `getOrInsert` and `getOrInsertComputed`,
`Math.sumPrecise`): the chunk imports it first, and the build puts it in front
of the worker's copy, whose vendored bytes follow unchanged.

Its data, unmodified too: `cmaps/` (the package's `cmaps/`, every `.bcmap` and
its `LICENSE`), packed by `web/build.ts` into `sagebrush-pdf-cmaps.bin`, and
`wasm/` (the package's `wasm/openjpeg.wasm` and `wasm/jbig2.wasm` with their
four `LICENSE_*` files), copied as `sagebrush-pdf-openjpeg.wasm` and
`sagebrush-pdf-jbig2.wasm`. The chunk hands them to PDF.js's worker through its
`BinaryDataFactory` (`useWorkerFetch: false`). Not vendored: the standard fonts
(the Liberation fonts are GPL-2.0; the system's fonts are used), the ICC
profiles and the color-management, scripting and non-wasm fallback files.

The package's optional native dependency, `@napi-rs/canvas` (for Node), is not
used: nothing here runs PDF.js outside a browser. `pdfjs-dist` is not a
dependency in `package.json` or the lockfile.

`provenance.json` records the registry tarball's integrity and each vendored
file's SHA-256 and size; `scripts/test-pdfjs-vendor.mjs` checks them.

To refresh, in a new empty directory:

```sh
npm view pdfjs-dist@VERSION dist.integrity
npm pack pdfjs-dist@VERSION
echo "sha512-$(openssl dgst -sha512 -binary pdfjs-dist-VERSION.tgz | base64 -w0)"
tar -xzf pdfjs-dist-VERSION.tgz
```

Check that the two integrities match, then copy `package/build/pdf.min.mjs`,
`package/build/pdf.worker.min.mjs`, `package/LICENSE`, `package/cmaps/*` (to
`cmaps/`) and the six `package/wasm` files above (to `wasm/`) here, update
`provenance.json` (version, integrity, each file's SHA-256 and byte length),
the version in this file, `NOTICE.md`'s PDF.js section and
`scripts/test-pdfjs-vendor.mjs`, then regenerate the notices
(`node scripts/third-party-notices.mjs`).
