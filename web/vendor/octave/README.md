# GNU Octave fallback

The version suffix is the first eight hex digits of the SHA-256 of
`scripts/octave-build/expected.json`. That file pins the eight raw outputs
of the [reproducible build](../../../scripts/octave-build/README.md) and
the digest of its complete lock. Use a new version when changing the pins.
Keep the versioned inventory and build lock links in LICENSES in sync.

## Stage and check

Use Node 24.21.0 (including its zlib), Python 3.11+ with PyYAML, curl and
Git. Start with the usual dependencies, pinned Wasm modules and CLI build.
Set `OCTAVE_RUNTIME_DIR` to the recipe's output directory containing
`bin/`, `xoctave/`, `kernel_packages/` and `libxeus.so`. Alternatively,
set `OCTAVE_RUNTIME_BASE` to a directory, file URL or HTTPS base with the
same layout. It takes precedence. The default remote location is unset.

For a new build, run `node scripts/vendor-octave.mjs --update-wire` once.
It verifies all eight raw files before writing the manifest. Review and
commit the resulting wire hashes. Node applies gzip level 9 to six files.
The two compressed mounts keep their raw hashes. Staging refuses unfilled
wire hashes.

```sh
node scripts/vendor-octave.mjs
node scripts/test-octave-sources.mjs --mirror
SAGEBRUSH_NO_SITE=1 bun web/build.ts
CHROME=google-chrome bun web/fallback/test-fallback-runtimes.mjs --octave
```

The vendoring step fills the source cache first. Use `--sources-only` to
stop there. A repeat run checks cached raw and wire hashes. The offline
web build verifies both caches again and publishes the inventory, source
files and LICENSES beside the runtime. Run target → About links to them.
Only the eight immutable `/vendor/octave/<version>/<wire>.bin` files are
needed at startup. The notebook verifies even cache hits.

## Corresponding source

`build/octave-mirror/source/SOURCES.md` links every mirrored file and
records its SHA-256. It includes the whole lock with the upstream URLs and
digests of all 233 inputs. The three unavailable historical compiler and
ABI records are separate in the lock and explained in the build README.
The mirror supplies upstream sources for the linked dependencies, including
those used as pinned binaries. Native build tools and the installed SDK
packages can be fetched by their lock entries.

The mirror also contains all six build files, test metadata and verifier,
the locked recipe snapshot, package metadata tars and matching revisions.
The verifier checks package hashes before extracting metadata and compares
each target's recipe, build script and patches with the locked snapshot.
Individual patch hashes come from these verified copies on each publication.
Upstream releases stay unopened. When editing the build directory, refresh
the corresponding SHA-256 entries in `sources.json` and run both
`python3 -B scripts/octave-build/test_build.py` and
`node scripts/test-octave-sources.mjs`.
