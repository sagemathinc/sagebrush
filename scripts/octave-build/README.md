# Frozen browser Octave build

Run from this directory on an x86-64 Ubuntu 24.04 cloud VM as an unprivileged
user with passwordless sudo for namespace setup. Use an empty, executable
work directory on a single disk. The base image needs Bash, Python 3.12,
curl and CA certificates, GNU tar and gzip, bzip2, patch, Git, coreutils and
util-linux. No channel configuration, SDK, account or package manager login
is needed. The script never runs apt. The base OS is outside the lock.

```sh
work=$HOME/octave-work
timeout -k 30s 45m bash build.sh --fetch-only "$work"
tail -12 "$work/build.log"
python3 -B test_build.py -v

# Compilation milestone only
timeout -k 60s 8h bash build.sh "$work"
```

Budget 8 vCPUs, 32 GiB RAM and an 80 GiB disk. Allow roughly 30–50 GiB
free and 2–6 hours to build at the recipe's three make jobs. These are
estimates pending the first compile. Fetching alone needs about 3 GiB.
Each invocation replaces `build.log`. Keep `cache/` across attempts. A
failed download is never promoted to the cache. A corrupt cached file
fails verification and must be moved aside. Move any previous `run/`
and `out/` aside before another compile.

## What is frozen

* The recipe snapshot is the GitHub tarball of the full revision in
  `lock.json`. Its SHA-256 was measured on download. Both build scripts,
  both recipe files and all 19 Octave patches are compared with the
  independently pinned conda recipe metadata.
* Start with the package SHA-256 values in `web/vendor/octave/sources.json`.
  For each package in `recipes`, read only `info/recipe/rendered_recipe.yaml`
  and take the union of `finalized_dependencies.{build,host}.resolved`
  by filename. The lock records each URL, size and SHA-256 once. The
  verifier repeats this comparison, including the older toolchain recipes.
  The `host` group includes wasm32 packages and ABI markers. The `build`
  group includes native packages from historical environments too.
* Octave and xeus-octave release URLs and hashes come from
  `finalized_sources`. The other two come from the Octave Packages index
  ([fuzzy-logic-toolkit](https://github.com/gnu-octave/packages/blob/main/packages/fuzzy-logic-toolkit.yaml)
  and [splines](https://github.com/gnu-octave/packages/blob/main/packages/splines.yaml)).
  The PyYAML wheel hash comes from PyPI 6.0.3 release metadata. Only its
  pure Python modules are imported, directly from the verified zip.
* Both rendered builds record rattler-build 0.57.2. Its Linux musl binary
  and the recipe's custom LLVM 20.1.7 archive use the SHA-256 digests
  published for the respective GitHub release assets. The Emscripten
  compiler packages already contain the installed SDK. No emsdk installer
  runs. Octave uses build 7 and xeus-octave uses build 8 of 4.0.9.

Three historical packages have hashes but no verified public download.
The BLAS and LAPACK records reference an unavailable 4.0.18 ABI marker.
The bzip2, nlohmann_json and older zlib recipes refer to a local arm64
macOS compiler build and ABI marker. The published same-named ABI marker
has a different hash. These are listed in `unavailable`, excluded from the
verified count and rejected as exceptions in either actual build environment.
They block a full replay of the historical dependency builds. This build
uses their pinned binary outputs. It does not establish complete
corresponding source for distribution.

## Replay and outputs

The fetch pass checks every download before use, including cache hits.
The compile phase mounts the work directory at a stable path inside new
mount, PID and network namespaces, drops privileges and rechecks the lock
inputs. Rattler receives metadata-only packages with finalized file URLs,
empty channels, fixed build paths and the original patches. The only
download in the Octave recipe is replaced with a local LLVM copy.
The timestamp and timezone are fixed. Rattler compares each rebuilt
archive to its metadata-only input and will report different output.
This comparison is expected. The kernel host record is updated with the
new Octave package's size and digest before the second rebuild.

The browser filesystem root replaces binary conda prefixes with NUL
padding. The two mounts contain the installed share trees, including the
add-ons' inst files and packinfo. The recipe enables package registry
rebuilding. Generated add-on doc caches are omitted. Verify package
discovery and help in the browser before release. Tar uses sorted names,
zero mtime and numeric owner/group zero, then gzip -n. The eight raw files
and `out/manifest.json` appear together after packing. Compare the manifest
(including `lockSha256`) across two fresh builds before claiming reproducibility.

## M3 only

1. Record the reviewed `out/manifest.json` as
   `web/vendor/octave/build-manifest.json` alongside the lock revision.
   Update `web/vendor/octave/manifest.json` with the new version, origin,
   raw and wire hashes. Update `web/vendor/octave/sources.json`,
   `web/vendor/octave/LICENSES` and `web/vendor/octave/README.md` with the
   actual inputs, licenses, source locations and build instructions.
2. Update the mirror generator in `scripts/octave-sources.mjs` and
   `scripts/octave-recipes.py` to verify and publish the recorded build,
   lock, scripts and corresponding source. Regenerate SOURCES.md.
3. Change the distribution gate in `scripts/octave-sources.mjs` and
   staging in `scripts/vendor-octave.mjs` to require the recorded lock
   digest and exact artifact set. Each raw file must match its recorded
   build hash before wrapping. Recheck cached wire bytes and preserve
   the source completeness checks. Pin rejection cases in
   `scripts/test-octave-sources.mjs`. Run the existing offline publication
   and browser checks with the new version. M1 leaves staging blocked.
