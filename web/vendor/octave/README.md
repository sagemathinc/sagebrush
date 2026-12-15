# GNU Octave fallback

Run `node scripts/vendor-octave.mjs` with Node 24.21.0 before `bun web/build.ts`.
This stages the optional distribution in the ignored build tree. The web build
works offline and checks every staged file again for both the standalone site
and the public asset tree. Run the browser suite with
`CHROME=google-chrome bun web/fallback/test-fallback-runtimes.mjs --octave`.

The manifest identifies the March 11, 2026 xeus-octave JupyterLite deployment.
Each exact upstream URL is `base` followed by the file key. The upstream site
can change in place. Preserve the staged files for repeat builds. A changed
upstream file or compression result fails closed. Each `sha256` covers the
original artifact and each `wire` covers the published bytes. Node's gzip at
level 9 leaves the two already compressed mounts alone. The notebook fetches
only `/vendor/octave/<version>/<wire>.bin` and verifies even cached responses.

The upstream kernel reports xoctave 0.7.0 and Octave 10.3.0 through
`kernel_info_request`. See LICENSES for component versions and source locations.
Before distributing binaries, verify that the exact recipe revisions, patches,
build instructions and upstream archives for this deployment remain available
to recipients, and mirror them if needed. Update the offer and pins together.
