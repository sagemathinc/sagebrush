# GNU Octave fallback

**Distribution is blocked while corresponding source is incomplete.**
See `sources.json` for the unresolved inputs and the measured archive hashes.
For a standalone local test with Node 24.21.0, after the usual CLI build, run

```sh
SAGEBRUSH_OCTAVE_TEST=1 node scripts/vendor-octave.mjs
SAGEBRUSH_OCTAVE_TEST=1 SAGEBRUSH_NO_SITE=1 bun web/build.ts
node scripts/test-octave-sources.mjs
CHROME=google-chrome bun web/fallback/test-fallback-runtimes.mjs --octave
```

The binary manifest identifies the March 11, 2026 xeus-octave JupyterLite
deployment. Each upstream URL is `base` followed by the file key. Preserve
the ignored staging directory for repeat builds. Each `sha256` covers the
original artifact and each `wire` covers the published bytes. Node's gzip at
level 9 leaves the two already compressed mounts alone. The notebook fetches
only `/vendor/octave/<version>/<wire>.bin` and verifies even cached responses.

The separate source inventory maps those artifacts to components. Staging
downloads archives unchanged. The offline build rechecks staged files and
writes the archives and generated `SOURCES.md` under the version's `source/`
directory. The notebook links to that inventory and LICENSES in Run target →
About. Source downloads are independent of the runtime and its cache.

Before distribution, match the deployment to the conda package records,
including static libraries. Verify the release hashes against published
checksums and add the exact recipe archives including patches and build
scripts. Update the pins, outstanding items and license notice together.
