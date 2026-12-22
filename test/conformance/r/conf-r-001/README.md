# conf-r-001: numeric and vector boundaries

160 public-observation programs, seed `260113`. This is an independent small batch, not a replacement for the Rill corpus. The inputs add type/name/shape observations and nearby controls to boundary families: integer overflow/promotion, recycling, empty operands, NA/NaN order, signed zero, reductions and indexing. No exact input program duplicates an existing public corpus case at the recorded branch pins. Coverage overlap by feature is intentional.

`inputs.json` contains the programs. `golden.json` contains their real R 4.5.3 stdout, stderr and exit status. No expected answer is inferred from mathematics or Rill. `known.json` retains the reference answer and pins each currently differing public observation separately. It lists the tested revisions that produced each signature. The test accepts an exact reference match or a listed signature; any other observation fails. A correction is reported as `now exact` so its annotation can be removed once supported branches agree. No unbounded xfail predicate is used.

## Replay without R

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm exec tsc -p .
node scripts/engine-cache.mjs
node scripts/engine-cache.mjs --check
node --test dist/test/rill-conformance-001.test.js
```

The test is also discovered by the normal `test/*.test.ts` build and test glob. Each program gets a fresh Rill session. Process failure, timeout, malformed JSON, missing/duplicate/reordered results and host exceptions fail before any KNOWN comparison. An executable harness control checks unmarked mismatches and signature drift; both must fail. CI never invokes the recorder or needs R.

## Record explicitly with real R

```sh
python3 test/conformance/r/conf-r-001/record.py \
  --rscript /path/to/canonical-Rscript-launcher --output /new/recording-directory
```

The output directory must be new. Repeat with another new directory and compare both `golden.json` and `raw.json` byte for byte before copying the golden fixture. Recording runs a fresh R process per input. The recorder preserves raw input/stdout/stderr/status and runtime provenance. It checks R 4.5.3, C.UTF-8 LC_CTYPE data and ICU 78.3. The operator must additionally verify the mapped libc/libm files are the canonical glibc 2.43 bytes; a private loader and matching locale bundle are needed on older spot images. Set single BLAS/OMP threads as the recorder does. This batch has no BLAS-dependent numerical operation, so no assertion about actual BLAS core selection is needed.

The public transcript is preserved byte for byte, including Rscript’s stable `Execution halted` footer. Four error cases pin Rill’s documented CLI-wrapper omission of that footer as `intentional-cli-wrapper`, with the real R expected transcript retained. Warning/error wording, spacing, NA versus NaN, types and signed-zero observations are exact. There is no numerical tolerance, decimal/libm exception or temporary-path normalization in public observations. Process-map addresses are omitted from provenance; mapped paths are retained. `1/x` exposes zero signs without relying on default printing to show them.

Reference source is not inspected. The recorder executes only user-written R observations and runtime metadata queries. The existing Rill corpus programs, expected-output metadata and KNOWN decisions are target-tree reference-derived data used to check duplication and scope, not reference implementation source.


### Explicit committed runtime profile

`runtime-profile.json` consciously pins the R-capable runtime revision and its R-owned module digests. It names the historical TRACK observation revision and the current recorded runtime revision. The replay accepts a KNOWN signature only when it was recorded at the current runtime revision; TRACK-only and MASTER-only observations are history and cannot match this profile, so a case that now matches R cannot fall back to an old failure. Six current-runtime observations are classified as `refusal`: `dimnames() not implemented; all prior output matches R`. Their complete printed prefixes, exact refusal text and status are pinned. The reference goldens are unchanged. The R area owns the getter follow-up due December 7.

The normal replay child loads the test preload `runtime-provenance.cjs`. At process exit it reads the existing loader's in-memory record of source text actually executed, hashes each loaded Rill module, and appends one provenance envelope. It does not reread source files or guess a revision from results. The parent requires the exact committed module set and digests before comparing any outcome. Missing, duplicate, ambiguous or mismatched provenance fails closed. This uses the existing unbundled CLI and loader API; a runtime lacking that API is rejected.

No Git command, ancestry, history, network request, runtime-detected profile choice or environment profile override is used. CI checkout configuration is unchanged. Moving the runtime forward requires a conscious profile update: record the actual loaded modules, verify their digests against the named R-owned source revision, rerun all cases, and review any observation change. A substituted old MASTER CLI is rejected by actual loaded-source provenance; even without that check its MASTER-only signatures cannot match the committed TRACK/current observation revisions.

The offline recorder uses binary subprocess pipes and strict UTF-8 decoding, preserving CR and CRLF in stdout and stderr. Golden provenance publishes runtime file names. Transcript bytes are never normalized. Controls cover both streams, runtime identity, missing provenance, and all 156 cross-profile downgrade signatures.
