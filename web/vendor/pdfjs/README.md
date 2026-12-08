# PDF.js vendor files

PDF.js 6.5.438 (the npm package `pdfjs-dist`), Apache-2.0; copyright Mozilla
Foundation. `LICENSE` is the package's own.

Two files of the package are shipped, unmodified: `build/pdf.min.mjs` (the
display layer, bundled into the lazy chunk `sagebrush-pdf.js` from
`web/pdf/view.ts`) and `build/pdf.worker.min.mjs` (copied by `web/build.ts` to
`sagebrush-pdf-worker.js`, beside the chunk). The chunk is loaded when a PDF's
preview is first opened in the Files panel; no CDN is used, and no fonts,
cMaps or wasm files are vendored or fetched.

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
`package/build/pdf.worker.min.mjs` and `package/LICENSE` here, update
`provenance.json` (version, integrity, each file's SHA-256 and byte length),
the version in this file, `NOTICE.md`'s PDF.js section and
`scripts/test-pdfjs-vendor.mjs`, then regenerate the notices
(`node scripts/third-party-notices.mjs`).
