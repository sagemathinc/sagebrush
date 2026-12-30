#!/usr/bin/env bun
// The toolchain of every job that can write (a release's contents, a package registry through OIDC, ...) is pinned
// to exact versions, as its actions are pinned to commits (scripts/check-action-pins.mjs): an action's commit doesn't
// pin the node, npm or deno it then installs.  A job can write when its permissions, or else the workflow's, grant any
// `write`, or neither states any (the token's default is then the repository's setting, not this file).  Such a job,
// and what it delegates to, is held to a small, checkable form, and anything else fails:
//   - each setup action (SETUP below) names its version input, an exact X.Y.Z string; an action whose name looks
//     like a toolchain setup and isn't in SETUP fails, so a new one is decided here; actions/setup-node may instead
//     name the repository's .node-version (node-version-file: .node-version), which then holds one exact X.Y.Z line,
//     or take node-version: ${{ steps.node.outputs.node }} from the job's earlier Node version step, exactly
//     scripts/node-version-step.mjs's text with .node-version's content as its fallback;
//   - no Actions cache is restored (actions/cache, actions/cache/restore, a setup action's cache): any job of the
//     repository can write one, a read-only job running unpinned code included;
//   - a container or service image is pinned by digest (@sha256:...);
//   - each name an env: block sets (the workflow's, the job's, a step's, a local action's step's, a container's or
//     service's) is in ENV_REVIEWED, with what reads it; values are free;
//   - a local composite action (uses: ./...) and a local reusable workflow (jobs.<id>.uses: ./...) are checked as
//     part of the calling job; a remote reusable workflow, or a local action that isn't composite, fails; a local
//     action's step is skipped only when its whole if:, tokenized with GitHub's quoting, is a chain of && terms
//     (nothing else: no ||, !, parentheses or functions) one of which is inputs.NAME == 'v' or != 'v' made false by
//     the literal the caller passes (with: NAME, compared without case, as GitHub compares strings, and ASCII
//     only); an input the caller leaves to its default never is (skipped() below);
//   - a run step's script (bash or sh) is read in a small grammar: simple commands (leading NAME=value assignments,
//     words, single- and double-quoted literals, $NAME and ${NAME}, redirections to a word), one per line, joined by
//     && || and |, and # comments.  Anything else fails: ; & ( ) { } and backquotes, $( ) and every other expansion,
//     heredocs, a backslash outside double quotes (so line continuations), an unterminated quote.  Each command's
//     head must be one this file decides:
//       npm, pnpm, bun, yarn, npx, bunx, pip and deno in the forms below: a lockfile install (npm ci,
//         --frozen-lockfile), a package fetched by name at an exact version (name@X.Y.Z; pip: name==X.Y.Z, a literal
//         local path, or --require-hashes -r), and their non-installing subcommands;
//       node, bun, deno, python, bash and sh running a file (never inline code: node -e/-p, python -c/-m, sh -c;
//         never pnpm exec): a repo shell script is read in the same grammar, a package.json script that npm, pnpm
//         or bun runs too; any other repo file must be one REVIEWED below, whose text must not name an installer;
//         a file under build/ or release/ is this job's own output;
//       the commands of PLAIN (cd, echo, grep, cat, ...), which neither run another program nor fetch or
//         write anything (not even through their arguments: sort -o and uniq's output operand keep those two out);
//     every other head fails: another installer, eval, exec, sudo, env, xargs, find, sed, awk, a variable, and
//     everything that downloads, uploads or writes files (git, gh, curl, wget, aws, tar, cp, mv, chmod, zip, ...);
//     a redirection (on any command, an assignment alone and cd included) writes only to /dev/null, /dev/stdout,
//     /dev/stderr, $GITHUB_OUTPUT or $GITHUB_STEP_SUMMARY ($GITHUB_ENV and $GITHUB_PATH set a later step's
//     environment and PATH: never); no command assigns a variable (NAME=value, alone or before a command), and
//     export, set, printf and every other builtin that sets variables or options aren't heads, so neither the
//     redirection targets nor any tool's configuration can be rebound (a step uses its env: block);
//   - a step whose shell line is anything but none, bash, sh or GitHub's own forms of them (bash -e {0}, ...), or that
//     has a working-directory, is only accepted by STEP_REVIEWED;
//   - a step, or a repo shell script, that needs more is in STEP_REVIEWED, by the sha256 of its shell line, working
//     directory and exact text (reviewKey), with what
//     it runs, fetches and writes; an edited one is no longer there, and fails until it is reviewed again.  That is
//     the only way a download, an upload or a file write enters a job that can write, so a reviewer sees each one
//     once.  A pwsh (or any other shell's) step is only ever accepted that way.
// Every recursive entry (a reusable workflow, a local action, a script, a package.json script) counts against one
// depth limit (DEPTH).  Not covered: what a reviewed script's imports do, the runner image and the tools it has
// installed, and the dependencies a pinned package resolves (pip; npm's lockfile installs pin theirs).
//   bun scripts/check-release-toolchain.mjs [files...]   (default: .github/workflows/*.yml)
// scripts/test-check-release-toolchain.mjs runs it on planted workflows first.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname, normalize, relative, isAbsolute } from "node:path";
import { NODE_STEP_ID, NODE_STEP_OUTPUT, nodeStepRun } from "./node-version-step.mjs";

const EXACT = /^\d+\.\d+\.\d+$/;
export const DEPTH = 6;
// owner/repo of each setup action, and the input that names its version
export const SETUP = {
  "actions/setup-node": "node-version",
  "actions/setup-python": "python-version",
  "actions/setup-go": "go-version",
  "actions/setup-java": "java-version",
  "denoland/setup-deno": "deno-version",
  "oven-sh/setup-bun": "bun-version",
  "pnpm/action-setup": "version",
};
// how each setup action is kept from restoring an Actions cache: a cache is written by any job of the repository,
// a read-only one included (its permissions don't govern cache writes), so a job that can write restores none
const NO_CACHE = {
  "actions/setup-node": (w) => w.cache === undefined || w.cache === "" || "no cache input",
  "actions/setup-python": (w) => w.cache === undefined || w.cache === "" || "no cache input",
  "actions/setup-java": (w) => w.cache === undefined || w.cache === "" || "no cache input",
  "actions/setup-go": (w) => w.cache === false || w.cache === "false" || "cache: false (its default is true)",
  "denoland/setup-deno": (w) => w.cache === undefined || w.cache === false || w.cache === "false" || "no cache, or cache: false",
  "oven-sh/setup-bun": (w) => w["no-cache"] === true || w["no-cache"] === "true" || 'no-cache: "true" (it caches its download by default)',
  "pnpm/action-setup": () => true,
};
// (a setup action's version read from a file instead: only this file, which must hold one exact X.Y.Z line)
export const VERSION_FILE = { "actions/setup-node": ["node-version-file", ".node-version"] };
const CACHE_ACTIONS = new Set(["actions/cache", "actions/cache/restore"]);
const LOOKS_SETUP = /(^|\/)(setup-|action-setup|.*-toolchain)/;
// repo files (not shell scripts) a job that can write runs, reviewed: they fetch nothing at run time.  Their text is
// checked for an installer's name on every run, so a new one is reviewed again.
export const REVIEWED = {
  "scripts/wasm-artifact.mjs": "checks and copies an artifact this run built",
  "scripts/wasm-fetch.mjs": "downloads the pinned modules and checks each sha256 against wasm/pins.json",
  "scripts/release-versions.mjs": "reads package and project files",
  "scripts/nightly-red.mjs": "reads the nightly run's failed jobs and their logs, and opens or comments on one issue, through gh; runs and fetches no code",
  "scripts/build-cli.mjs": "bundles with the lockfile's tools; deno compile with the pinned deno (its runtimes are that deno's version)",
  "web/build.ts": "bundles with the lockfile's tools and the bundle just built",
  "web/test-cli-assets.mjs": "runs the bundle just built",
  "cdn/build.mjs": "bundles with the lockfile's tools",
  "cdn/smoke.mjs": "loads the bundle just built",
  "packages/sagebrush-board/build.mjs": "bundles with the lockfile's tsc",
  "scripts/flake-quarantine.mjs": "flake-quarantine.yml: reads runs, jobs, commits, pull requests' files, job logs and issues through gh api, and writes issues and test/quarantine.json's branch and pull request; runs nothing it reads (logs are parsed as text)",
  "scripts/native-packages.mjs": "stages the native platform packages from addons this run built (native-addons' artifact), writes the pins and optional dependencies, and with --publish runs npm view and npm publish --provenance on them",
};
// steps and repo shell scripts outside the grammar, reviewed, by reviewKey (the shell line, the working directory and
// the exact text): what each runs
export const STEP_REVIEWED = {
  "2df60f46b5bfe9f408b8249cc6521b0f56cc1222dce55440ddd815f1ebd3f7db":
    "cloud-dev-tick.yml tick (#5685): a shell function looping over five run statuses, gh api (GET cloud-dev.yml's run count per status) into $( ), [[ =~ ]], $(( )) and [ on the counts, twice, echo, then gh workflow run of cloud-dev.yml on master with mode deploy and tick true; no checkout, nothing fetched is run",
  "8d84e0a90dbeb98d55c241a62e98d9ef0a3fce788ab7a31976a83bb2e111c769":
    "pypi.yml dev-asset, attach the wheel to wheel-dev-<sha12>: bash arrays and [[ =~ ]] over the downloaded artifact's file names, sha256sum and cut to check the wheel against the build's own recorded sha256, then gh release view, gh api (read a tag ref) and gh release create of that one checked file; nothing downloaded is run",
  "1ffc5d5e5fa28eea5ba6597826c6a3f0a1720881784feca04531470be4005cb4":
    "queue-sweep.yml sweep: gh api (list merge_group runs and the gh-readonly-queue refs, read a run's status, POST its cancel or force-cancel), mktemp, sort, sed, grep, wc, sleep, echo; no checkout, nothing fetched is run",
  "ef0f1bf0cdebcdde1bb92469e1483c5485024719b02aef470ad6b848793f8612":
    "package.json build, tsc -p .: the lockfile's TypeScript compiler, writing the project's own outDir",
  "ceb4003e3c11d63da483c19aa262990603b5ecff2ace08b5ed115818df867d0a":
    ".github/actions/wasm-modules, the pin state: node scripts/wasm-pins.mjs --state (reads wasm/pins.json and hashes the engine's sources; its other subcommands write, so the file isn't REVIEWED) in $( ), echo to $GITHUB_OUTPUT",
  "c315783e5310377c76121646785b58512964e9e777b33c3b6350055bf86c7f91":
    ".github/actions/wasm-modules, fetch the modules: node scripts/wasm-fetch.mjs (REVIEWED), --release added by [ and echo in $( ) when RELEASE is true",
  "ae039083bcb79e22740be026f9375d1f6a26955be096d34012e26e05d2c6b8f5":
    "release.yml release, require green full CI: gh api and [ only",
  "94a02dc26588be5cfba93a82a6a887f075194bf568d4b4f27a45875e602ceec9":
    "release.yml release, build the bundle and executables: node scripts/build-cli.mjs, bun web/build.ts, node web/test-cli-assets.mjs (REVIEWED), the executables just built (build/), and mkdir, cp, zip, unzip, grep, xz, sha256sum, ls",
  "60dfcae7164f42f426d04927085e2c700464235fd12b56c260f322655ca7a73e":
    "release.yml release, upload to R2: aws s3 (a shell function over it), curl of this release's own files from get.sagebrush.space, checked with sha256sum -c; awk only to list SHA256SUMS's names; nothing downloaded is run; scripts/install.sh and scripts/remote.sh copied up as text",
  "1a2b4d72e63fb611d79ef7174731851d74b9c3f573aea713259f5153e5a2b8da":
    "release.yml release, publish to npm: node cdn/build.mjs and cdn/smoke.mjs, bun build.mjs in packages/sagebrush-board (REVIEWED), node -p reading package.json, npm view and npm publish --provenance (a shell function over it), grep",
  "413e7644bde74a4bb9a84a62c4b406669527e918a4d06075c7e0aed3f0916ac3":
    "release.yml release, GitHub release: gh release view, gh api (POST releases/generate-notes, which writes nothing), gh release create; head, tail, sed, wc and cp on that list in /tmp; nothing fetched is run",
  "dd042cc6ef2aedf8d920c1212dd674753b6284004a3c4341ab2ee740d80a949d":
    "windows-signing-check.yml check, the environment's names (pwsh): reads environment variables and matches a pattern; runs nothing",
  "5275a349991251bed35079076593250005df1bd1a44bd0314d1fdf3d3b2007ff":
    "windows-signing-check.yml check, build the throwaway executable (Windows PowerShell): New-Item, Add-Type compiling one line of C# here, Get-AuthenticodeSignature",
  "b357a2671b57e7049d442b4e756b1ea5ccf7e55baf2ed830ba973c4bd1fc7b31":
    "windows-signing-check.yml check, check the signature (pwsh): the runner's own signtool verify, Get-AuthenticodeSignature, Get-FileHash, Out-File",  // (cloud-dev.yml deploy and record-stop, cloud-prod.yml deploy: the hosted service's deploys, Environment dev or prod
  // (deployments and issues: write).  Each node file is a repo script of the hosted service's deploy and sync dirs
  // (CODEOWNERS: William) that runs no downloaded code (its network use is reads to check, and Cloudflare's and
  // GitHub's APIs); the only package fetch is npm ci from a lockfile, --ignore-scripts, and npx runs the cf it
  // installed; the shell's own writes are under $RUNNER_TEMP and the Worker's .cloudflare output dir)
  "79e794943e7190cdc8dc9be72287f32c42d2cbd16ee1c77827e1fb40c43772b1":
    "the cloud-dev.yml deploy, the artifact: echo to $RUNNER_TEMP/step, node deploy/check-artifact.mjs with the plan's commits and the run id",
  "893e7f4322bedaf45d191f2e181c26da3096de13cc922793383976239ed1bdcb":
    "the cloud-dev.yml deploy, the compat gate: echo to $RUNNER_TEMP/step, node deploy/gates.mjs compat (reads DEV's public floors)",
  "598f73034605a8c4f188f73cfa1020d70a979414d4a8aea10cee63f6b1e83717":
    "the cloud-dev.yml deploy, the engine is published: echo to $RUNNER_TEMP/step, jq in $( ), node deploy/engine-check.mjs --present (reads only)",
  "67935462cbeea88aae240bf1230009828e9334e54397e1494183844ac4f1c342":
    "the cloud-dev.yml deploy, the cf CLI: echo to $RUNNER_TEMP/step, npm ci --ignore-scripts in the site Worker's dir (its lockfile)",
  "9af895c938e12107835b565ad819cbf004dc8136e8ed9e55731678222210a8a5":
    "the cloud-dev.yml deploy, DEV's prior state: echo to $RUNNER_TEMP/step, node deploy/dev-state.mjs prior (Cloudflare's API, read only), writing $RUNNER_TEMP/prior.json",
  "5e53fe618ebd221a103561dc294cab0f6bff47cdbe2fc7af0f1b472b5aa332bb":
    "the cloud-dev.yml deploy, the attempt record: echo to $RUNNER_TEMP/step, node deploy/attempt.mjs start (a deployment record), writing $RUNNER_TEMP/attempt.json",
  "b1c079b0b40b38535c4e09f7ba1b5ade693cdcacd97518fa9c73d063aff6833c":
    "the cloud-dev.yml deploy, DEV's D1 migrations: set -o pipefail, echo to $RUNNER_TEMP/step, printf | tr in $( ) and [ ] to exit 0 on an empty MIGRATIONS before any node call, [ -f ] of d1-migrate.mjs (an error naming $COMMIT when files are named and it's missing), node deploy/d1-migrate.mjs plan --mode dev (writes the full and the named-only flat migration dirs under $RUNNER_TEMP/d1) and check, for loops (every database's before, then the applies, then every after), if/[ ], cat in $( ), npx cf d1 migrations list (the full dir) and apply (the named-only dir) (the lockfile's cf, in ( ), stdin /dev/null) with stdout and stderr logged apart under $RUNNER_TEMP/d1, node deploy/scan-log.mjs on both, tail",
  "f65f099793b10070f67eb411d4c87e0c4f45ac055269d5f27deab97b67a77853":
    "the cloud-dev.yml deploy, cf deploy: umask, mktemp/trap/rm of a private secrets dir under $RUNNER_TEMP, node deploy/write-secrets.mjs, rm/mkdir/cp of the artifact's output into the site Worker's dir/.cloudflare, echo to $RUNNER_TEMP, npx cf deploy --prebuilt (the lockfile's cf) logged to $RUNNER_TEMP, node deploy/scan-log.mjs, tail",
  "184326d4e785d00378c33019ae839d32822f329fea6d957209cebf33bbc977f3":
    "the cloud-dev.yml deploy, DEV's state after: [ -f ], node deploy/dev-state.mjs after (Cloudflare's API, read only), writing $RUNNER_TEMP/after.json",
  "4a6c379fb7bd9facb75a7014628fc197903e24c1d47b406a28ebc18b11656167":
    "the cloud-dev.yml deploy, the post-deploy checks: echo to $RUNNER_TEMP/step, sleep, jq in $( ), node deploy/engine-check.mjs, bash deploy/smoke-dev.sh (curl GETs of DEV), node deploy/token-check.mjs --files-only (two GETs of a URL it signs, for an object that doesn't exist, from DEV's files Worker), node deploy/dev-state.mjs verify",
  "30d1e3d9f1ded9befe36c85faaa3b8185fba4e8736d010d389ad6891576ce44c":
    "the cloud-dev.yml deploy, the size probe and purge canary: echo to $RUNNER_TEMP/step, jq in $( ), mkdir under $RUNNER_TEMP, node sync/dev-dbsize-probe.mjs and dev-purge-canary.mjs (against DEV), writing $RUNNER_TEMP/probe",
  "7a80c942d8407128f7bde9850b4c22f2027e7fc5276ee247fb096552d9b0941d":
    "the cloud-dev.yml deploy, the success record: echo to $RUNNER_TEMP/step, node deploy/payload.mjs to $RUNNER_TEMP/payload.json, record.mjs success and attempt.mjs finish (deployment records)",
  "7534005b0caac0992de23bd2f6a1c47d324de7f77f0607975e31bcb7a04016ad":
    "the cloud-dev.yml deploy, recover and record the failure: cat in $( ), if/[ ], printf to $RUNNER_TEMP/outcome.json, node deploy/dev-state.mjs recover (rolls back only this run's version), payload.mjs to $RUNNER_TEMP/payload.json, record.mjs failure, attempt.mjs finish, issue.mjs",
  "44585a72f28021da6eb8a58937e08896f5c977cf0dc52afffbff70b7c0c2b716":
    "the cloud-dev.yml record-stop: jq in $( ), node deploy/payload.mjs to $RUNNER_TEMP/payload.json, record.mjs failure, issue.mjs",
  // (cloud-dev.yml keys-dev: the keys Worker's DEV deploy, after the site's, every step continue-on-error; it writes no
  // record and rolls nothing back; issues: write only for a line on the open auto-dev issue)
  "5fe341ef22afdd580b09963678c8ad8bf2023ef867bd777da28b95bd2becba69":
    "the cloud-dev.yml keys-dev, the check: mkdir under $RUNNER_TEMP, node deploy/keys-dev.mjs check (verifies the artifact and the keys Worker's control data, reads only) writing $RUNNER_TEMP/keys/check.json, jq in $( ), echo to $GITHUB_OUTPUT",
  "edfe3db788dedcbe7e9238823819981c7d972679d8679062e606185d200f8afc":
    "the cloud-dev.yml keys-dev, cf deploy of the keys Worker: mktemp under $RUNNER_TEMP, mkdir/cp of the artifact's keys-dev output into its .cloudflare, the site Worker's lockfile cf (node_modules/.bin/cf) deploy --prebuilt with no secrets file, logged to $RUNNER_TEMP, node deploy/scan-log.mjs, tail",
  "3ef80f36fd0330ab72243ca6b8e013b5208ccbdb02916a17f475e3fe9fb37228":
    "the cloud-dev.yml keys-dev, the read-back: node deploy/keys-dev.mjs readback (Cloudflare's API, GETs of the keys Worker's deployments only), writing $RUNNER_TEMP/keys/readback.json",
  "911011d72693c61f780ba83f42bd1a14f18b9c778969dec880986164355a2428":
    "the cloud-dev.yml keys-dev, the health check: node deploy/keys-dev.mjs health (GETs of the keys Worker's /healthz, no credential), writing $RUNNER_TEMP/keys/health.json",
  "1c8b860a5894c73c920c1b1ce39f2958982fbf3098be88f6477213dcf0a14e30":
    "the cloud-dev.yml keys-dev, the report: mkdir under $RUNNER_TEMP, node deploy/keys-dev.mjs report (the summary to $GITHUB_STEP_SUMMARY; on a failure, a comment on the open auto-dev issue, never a new one)",
  // (cloud-dev.yml pay-dev: the payments Worker's DEV deploy, in the same way)
  "85a76e8d838e09c89f652040d9abec10b1571021ebd399042081a52bb30a4242":
    "the cloud-dev.yml pay-dev, the check: mkdir under $RUNNER_TEMP, node deploy/pay-dev.mjs check (verifies the artifact and the payments Worker's settings, reads only) writing $RUNNER_TEMP/pay/check.json, jq in $( ), echo to $GITHUB_OUTPUT",
  "6317ab278b35fc39074664654aaa9fc5ef1f73fccda93df735fa335508189829":
    "the cloud-dev.yml pay-dev, cf deploy of the payments Worker: with no token of its own it writes $RUNNER_TEMP/pay/token and stops; mktemp under $RUNNER_TEMP, mkdir/cp of the artifact's pay-dev output into its .cloudflare, the site Worker's lockfile cf (node_modules/.bin/cf) deploy --prebuilt with no secrets file, logged to $RUNNER_TEMP, node deploy/scan-log.mjs, tail",
  "5393b1da22da82b9466ee664a89ffde92609fd3f830d29c21894df210704a980":
    "the cloud-dev.yml pay-dev, the read-back: node deploy/pay-dev.mjs readback (Cloudflare's API, GETs of the payments Worker's deployments only), writing $RUNNER_TEMP/pay/readback.json",
  "6f4a6eebc7208b10bbee62751278eab5b1eb67334557929cd764e04033cd72a6":
    "the cloud-dev.yml pay-dev, the report: mkdir under $RUNNER_TEMP, node deploy/pay-dev.mjs report (the summary to $GITHUB_STEP_SUMMARY; on a failure, a comment on the open auto-dev issue, never a new one)",
  // (cloud-dev-rollback.yml record: no environment and no secret; issues: write only for one comment)
  "9d88ee029ec2a3cbc606e48e32f3f7a496af4b3edaf608e6775c554d9cd6c2e1":
    "the cloud-dev-rollback.yml record: node deploy/dev-rollback.mjs report (GETs of DEV's /api/version or the keys Worker's /healthz, the summary to $GITHUB_STEP_SUMMARY, one comment on the open auto-dev issue, never a new one; runs and fetches no code)",
  "0b74c48bad13141c9dc9f85d0b1705bde1c5e6d65ac1ff8d33356834f161738c":
    "the cloud-prod.yml deploy, the artifact: echo to $RUNNER_TEMP/step, node deploy/check-artifact.mjs",
  "1e895f0ac5f1b76f539d659c6b347a2efc35052aebe08608ecaf7da11f14978f":
    "the cloud-prod.yml deploy, the cf CLI: echo to $RUNNER_TEMP/step, npm ci --ignore-scripts in the site and files Workers' dirs, and in a for loop in the payments Worker's when the commit has it, [ ] (their lockfiles), each in ( )",
  "ccb92b7baffe2f4f31433ae3268aa3969016e7a99128e5f1b4c242449054688d":
    "the cloud-prod.yml deploy, PROD's D1 migrations: the same script as cloud-dev.yml's in mode prod: set -o pipefail, echo to $RUNNER_TEMP/step, printf | tr in $( ) and [ ] to exit 0 on an empty MIGRATIONS before any node call, [ -f ] of d1-migrate.mjs (an error naming $COMMIT when files are named and it's missing), node deploy/d1-migrate.mjs plan --mode prod (writes the full and the named-only flat migration dirs under $RUNNER_TEMP/d1) and check, for loops (every database's before, then the applies, then every after), if/[ ], cat in $( ), npx cf d1 migrations list (the full dir) and apply (the named-only dir) (the lockfile's cf, in ( ), stdin /dev/null) with stdout and stderr logged apart under $RUNNER_TEMP/d1, node deploy/scan-log.mjs on both, tail",
  "b332f542f1ed1b24aa60bf15972c0d430811c7950ed2d63e498fbe786753f01e":
    "the cloud-prod.yml deploy, the look at PROD's settings before its D1 migrations: [ ] to exit 0 unless PAST_STRICT_ONCE names the commit deployed, echo to $RUNNER_TEMP/step, sha256sum -c of deploy/prod-settings.mjs from the workflow's own commit, node on it (look: GETs of PROD's settings, compared with the artifact's; writes nothing)",
  "24dfda92c4caf0a541a31552e93d30380dacfa614e20b5c0c586eb1674c3126b":
    "the cloud-prod.yml deploy, cf deploy of the payments (when the commit has it, [ ] and continue), site and files Workers: set -o pipefail, a for loop, echo to $RUNNER_TEMP/step, rm/mkdir/cp of the artifact's output into each Worker's .cloudflare, npx cf deploy --prebuilt (the lockfile's cf) logged to $RUNNER_TEMP, node deploy/scan-log.mjs, tail; when cf refuses, node - with a program written in the step (reads only that log and the Worker's cloudflare.config.ts; prints fixed phrases, punctuation, field and kind names and words that file holds, never a line of the log), then exit with cf's code; only when PAST_STRICT_ONCE names the commit deployed: sha256sum -c of deploy/prod-settings.mjs from the workflow's own commit, which reads PROD's settings before and after the deploys (GETs) and changes one place in the installed cf when all is equal",
  "f538f1cac39a5e68560427ded42ff0e5ad56c3d57e03312d82d482466ab77282":
    "the cloud-prod.yml deploy, verify: echo to $RUNNER_TEMP/step, sleep, node deploy/prod.mjs verify (GETs of PROD)",
  "6e7dc3c303d8c0986e2d0831bbb8c53fa4e9a69996e84786ff8798c5f256bfef":
    "the cloud-prod.yml deploy, the success record: echo to $RUNNER_TEMP/step, node deploy/prod.mjs payload to $RUNNER_TEMP/payload.json, record.mjs success, echo to $RUNNER_TEMP/step again",
  "e3b81087e6f7ecfea9989159485b407e4ade5aa87ed59372ddbf0d87bfe6905d":
    "the cloud-prod.yml deploy, the site's list of deploys: node deploy/site-changes.mjs prod (GETs of GitHub's API, SQL to PROD's D1 over Cloudflare's; installs and runs nothing)",
  "14129e456cf2cf665c57123605647bf7287bb78ed19abb70afadfef9a6a9ea04":
    "the cloud-prod.yml deploy, the failure record: cat in $( ), [ ] to exit 0 once the deploy is recorded, node deploy/prod.mjs failure to $RUNNER_TEMP/payload.json, record.mjs failure, issue.mjs",
};
// commands that neither run another program nor fetch or write anything, nor change the shell's own state or the
// clock, nor hand off to a pager or helper (date, which can set the clock, and diff, whose --paginate runs pr, are
// absent; so is shasum, a Perl program; test and [, whose array subscripts are evaluated as arithmetic, which can
// assign; and df, whose --sync flushes writes) (they
// read, and print to standard output; cd only moves, and every redirection is checked).  export, set, printf,
// read, declare and the other builtins that set variables or options are absent: a step sets variables in its
// env: block, or is in STEP_REVIEWED.
// Everything that downloads, uploads or writes files (git, gh, curl, wget, aws, tar, cp, mv, chmod, zip, sort and
// uniq (sort -o, uniq's output operand), tsc, ...) is
// deliberately absent: a step that uses one is in STEP_REVIEWED, so each download or change is reviewed once.
export const PLAIN = new Set(["cd", "echo", "ls", "cat", "true", "false", "grep", "head", "tail", "wc", "sha256sum", "md5sum", "jq", "sleep", "exit", "cmp", "basename", "dirname", "realpath", "readlink", "du", "stat", "pwd"]);
// the environment variables a job that can write may set in an env: block (workflow, job, step, a local action's
// step, a container's or service's), each reviewed: what reads it.  Values are free (env: is how a step takes a
// ${{ }} value); any other name fails, since which variables a tool reads its configuration or code from (BASH_ENV,
// NODE_OPTIONS, LD_PRELOAD, npm_config_*, PYTHONPATH, PERL5OPT, GIT_*, ...) is the tool's to say.
export const ENV_REVIEWED = {
  SHA: "pypi.yml dev-asset: the commit (github.sha), checked as 40 lowercase hex by the step itself before it names the tag and gh release create's --target",
  GH_TOKEN: "gh's token (release.yml: the CI-green check and the GitHub release)",
  AWS_ACCESS_KEY_ID: "the aws CLI's R2 credentials (release.yml, upload to R2)",
  AWS_SECRET_ACCESS_KEY: "the aws CLI's R2 credentials (release.yml, upload to R2)",
  AWS_DEFAULT_REGION: "the aws CLI's region, auto for R2",
  AWS_REQUEST_CHECKSUM_CALCULATION: "the aws CLI's checksum mode, as R2 needs",
  AWS_RESPONSE_CHECKSUM_VALIDATION: "the aws CLI's checksum mode, as R2 needs",
  R2_ACCOUNT_ID: "read by the upload step's own script to build the R2 endpoint",
  TENANT: "read by the Windows signing check's own pwsh script",
  CLIENT: "read by the Windows signing check's own pwsh script",
  ENDPOINT: "read by the Windows signing check's own pwsh script",
  ACCOUNT: "read by the Windows signing check's own pwsh script",
  PROFILE: "read by the Windows signing check's own pwsh script",
  ALLOW_FRESH: "read by the wasm-modules action's own install step",
  RELEASE: "read by the wasm-modules action's own fetch step (its release input: add --release)",
  SAGEBRUSH_CPUS_OVERRIDE: "ci.yml's workflow env: read by scripts/ci-cpus.sh, which ci.yml's nightly-red job doesn't run",
  NUMERIC_CORPUS_GAINS: "ci.yml's workflow env: \"report\" or empty, read by the numeric-corpus gains report (the node-tests shards' gains step and its upload); ci.yml's nightly-red job runs neither",
  SEGMENT_DOWNLOAD_TIMEOUT_MINS: "ci.yml's workflow env: the Actions cache toolkit's download timeout; a job that can write restores no cache",
  GIT_HTTP_LOW_SPEED_LIMIT: "ci.yml's workflow env: git's own limit, bytes a second, below which a transfer counts as stalled; it can only end a transfer, not choose what git reads or runs",
  GIT_HTTP_LOW_SPEED_TIME: "ci.yml's workflow env: the seconds of such a stall after which git gives up",
  // (cloud-dev.yml and cloud-prod.yml, the hosted service's deploys: read by their own steps and the hosted service's deploy scripts)
  GITHUB_TOKEN: "the deploy scripts' token for deployment records and the failure issue (attempt.mjs, record.mjs, issue.mjs)",
  REPO: "the repository those records are in (the same scripts)",
  RUN_URL: "the run's own URL, written into a record (record.mjs, attempt.mjs, issue.mjs)",
  RECORD_ENV: "the deployment environment record.mjs writes to (prod-site in cloud-prod.yml)",
  COMMIT: "the cloud-prod.yml: the commit promoted, read by its own steps; the D1 migrations steps (both workflows): the commit deployed, named in the refusal when d1-migrate.mjs is missing",
  PAST_STRICT_ONCE: "the cloud-prod.yml: the one commit whose deploy may go past cf's refusal once deploy/prod-settings.mjs finds PROD's settings ours (empty: none); compared with COMMIT by the step and by that script",
  DEV_RUN: "the cloud-prod.yml: DEV's deploy run that built the artifact, read by its own steps",
  CLOUDFLARE_API_TOKEN: "the cf CLI's and dev-state.mjs's Cloudflare credential (the Environment's Worker token; PROD's D1 token in cloud-prod.yml's D1 migrations step and its list of deploys)",
  CLOUDFLARE_ACCOUNT_ID: "the cf CLI's and dev-state.mjs's Cloudflare account",
  DEV_AUTH_TOKEN: "a DEV Worker secret: write-secrets.mjs puts it in cf's --secrets-file; the probes of DEV sign in with it",
  SESSION_KEY: "a DEV Worker secret, read by write-secrets.mjs",
  SYNC_ACCOUNTS: "a DEV Worker secret, read by write-secrets.mjs",
  SYNC_URL_KEY: "a DEV Worker secret, read by write-secrets.mjs; token-check.mjs --files-only signs one URL with it, for the files Worker's check",
  MIGRATIONS: "the D1 migrations steps (cloud-dev.yml's migrations_applied, cloud-prod.yml's migrations): the files named, read by d1-migrate.mjs plan",
  SCAN_NAMES: "scan-log.mjs: the variables whose values must not appear in cf's log",
  NO_COLOR: "the cf CLI's output without color",
  CF_SEND_TELEMETRY: "the cf CLI's telemetry, off",
  AUTO_DEV_MESSAGE: "the cloud-dev.yml: this run's message on its Worker version (cf deploy --message), read back by dev-state.mjs and attempt.mjs",
  PROD_MESSAGE: "the cloud-prod.yml: this run's message on its Worker versions (cf deploy --message)",
  CLOUD_SHA: "the DEV size probe and purge canary: the commit deployed, in their records",
  CORE_SHA: "the DEV size probe: the core commit deployed, in its record",
  KEYS_NPM: "the cloud-dev.yml keys-dev: the cf CLI install step's outcome, read by keys-dev.mjs report",
  APP_SLUG: "flake-quarantine.yml: the pins App's slug, the list commit's author (scripts/flake-quarantine.mjs)",
  HOURS: "flake-quarantine.yml: how far back the detector reads ci.yml's runs, checked to be 1 to 72 by scripts/flake-quarantine.mjs",
  KEYS_DEPLOY: "the cloud-dev.yml keys-dev: the keys Worker's cf deploy step's outcome, read by keys-dev.mjs report",
  PAY_NPM: "the cloud-dev.yml pay-dev: the cf CLI install step's outcome, read by pay-dev.mjs report",
  PAY_DEPLOY: "the cloud-dev.yml pay-dev: the payments Worker's cf deploy step's outcome, read by pay-dev.mjs report",
  // (cloud-dev-rollback.yml: the dispatch's inputs and the rollback job's result, read only by dev-rollback.mjs, which
  // checks the inputs itself and prints them only as plain text)
  ROLLBACK_WORKER: "cloud-dev-rollback.yml: the input worker, checked by dev-rollback.mjs to be one of the two DEV Workers",
  ROLLBACK_VERSION: "cloud-dev-rollback.yml: the input version, checked by dev-rollback.mjs to be a full lowercase version id",
  ROLLBACK_REASON: "cloud-dev-rollback.yml: the input reason, free text, written into the summary and the issue comment by dev-rollback.mjs only",
  ROLLBACK_RESULT: "cloud-dev-rollback.yml record: the rollback job's result (one line of JSON), read by dev-rollback.mjs report",
  ROLLBACK_JOB: "cloud-dev-rollback.yml record: the rollback job's outcome, read by dev-rollback.mjs report",
};
// where a redirection may write: nowhere a later command reads code from ($GITHUB_ENV and $GITHUB_PATH, which set a
// later step's environment and PATH, are not here)
const REDIRECT_OK = new Set(["/dev/null", "/dev/stdout", "/dev/stderr", "$GITHUB_OUTPUT", "${GITHUB_OUTPUT}", "$GITHUB_STEP_SUMMARY", "${GITHUB_STEP_SUMMARY}"]);
const INSTALLER_TEXT = /(?:^|[\s"'`(,\[])(?:npm|npx|pnpm|yarn|bunx|pip3?|uvx?|pipx|corepack|cargo|gem|brew|apt-get|conda)["'`]?\s*,?\s*\[?\s*["'`]?(?:install|i|add|dlx|exec|ci|x)\b|\bnpx\s|\bbunx\s|\buvx\s/m;
const GENERATED = /^(build|release)\//;
const OTHER_INSTALLERS = new Set(["corepack", "uv", "uvx", "pipx", "cargo", "go", "gem", "conda", "mamba", "micromamba", "brew", "apt", "apt-get", "dnf", "yum", "apk", "snap", "choco", "winget", "nix", "nix-env", "sdk", "rustup", "volta", "nvm", "fnm", "asdf", "mise", "easy_install"]);

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
// a STEP_REVIEWED key: the shell line (a step's, as written, "" for none; "script" for a repo shell script or a
// package.json script), the working directory and the exact text
export const reviewKey = (shell, wd, text) => sha256(`${shell ?? ""}\0${wd ?? ""}\0${text}`);
// the shell lines a step in the grammar may have: none (bash), bash or sh by name, and GitHub's own expansions of
// them; any other (bash --rcfile ..., bash -c ...) is only by STEP_REVIEWED
const GRAMMAR_SHELLS = new Set(["", "bash", "sh", "bash -e {0}", "bash --noprofile --norc -eo pipefail {0}", "sh -e {0}"]);

function defaultFiles(root = ".") {
  const wf = join(root, ".github/workflows");
  return existsSync(wf) ? readdirSync(wf).sort().filter((f) => /\.ya?ml$/.test(f)).map((f) => join(wf, f)) : [];
}

// the permissions in force for a job: any write, or none stated at either level
export function canWrite(job, doc) {
  const p = job.permissions !== undefined ? job.permissions : doc.permissions;
  if (p === undefined || p === null) return true;
  if (typeof p === "string") return p === "write-all";
  return Object.values(p).some((v) => v === "write");
}

// A script in the small grammar: {commands: [[word, ...], ...]} with each word's text and whether it has an
// expansion, or {error} naming the first construct outside it.
export function parse(script) {
  const commands = [];
  let words = [];
  let redirs = []; // this command's redirection targets
  let word = null; // {text, expands}
  let quote = null;
  let redirect = false; // the next word is a redirection's target
  let opPending = false; // a && || | waiting for its right-hand command
  const fail = (what) => ({ error: what });
  const endWord = () => {
    if (word !== null) {
      if (redirect) {
        if (redirect === "out") redirs.push(word);
        redirect = false;
      } else words.push(word);
    }
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (redirect) return "a redirection with no target";
    if (words.length) {
      words.redirects = redirs;
      commands.push(words);
      opPending = false;
    } else if (redirs.length) return "a redirection with no command";
    words = [];
    redirs = [];
    return null;
  };
  const add = (c, expands = false) => {
    opPending = false;
    word = word ?? { text: "", expands: false };
    word.text += c;
    if (expands) word.expands = true;
  };
  const s = script;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote === "'") {
      if (c === "'") quote = null;
      else add(c);
      continue;
    }
    if (c === "$") {
      const m = s.slice(i).match(/^\$(?:([A-Za-z_][A-Za-z0-9_]*)|\{([A-Za-z_][A-Za-z0-9_]*)\}|([0-9?#@*]))/);
      if (!m) return fail(`the expansion ${JSON.stringify(s.slice(i, i + 3))} (only $NAME and \${NAME})`);
      add(m[0], true);
      i += m[0].length - 1;
      continue;
    }
    if (c === "`") return fail("a backquote");
    if (quote === '"') {
      if (c === '"') quote = null;
      else if (c === "\\") {
        const n = s[i + 1];
        if (n === "\n" || n === undefined) return fail("a backslash continuation");
        if ('"\\$`'.includes(n)) {
          add(n);
          i++;
        } else add(c);
      } else add(c);
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      opPending = false;
      word = word ?? { text: "", expands: false };
      continue;
    }
    if (c === "\\") return fail(s[i + 1] === "\n" ? "a backslash continuation" : "a backslash outside double quotes");
    if (c === "#" && word === null) {
      while (i < s.length && s[i] !== "\n") i++;
      i--;
      continue;
    }
    if (c === "\n") {
      if (opPending) continue;
      const e = endCommand();
      if (e) return fail(e);
      continue;
    }
    if (c === " " || c === "\t") {
      endWord();
      continue;
    }
    const two = s.slice(i, i + 2);
    if (two === "&&" || two === "||" || (c === "|" && s[i + 1] !== "&")) {
      endWord();
      if (!words.length) return fail(`${c === "|" && two !== "||" ? "|" : two} with no command before it`);
      const e = endCommand();
      if (e) return fail(e);
      opPending = true;
      if (two === "&&" || two === "||") i++;
      continue;
    }
    if (c === ">" || c === "<") {
      if (two === "<<") return fail("a heredoc");
      if (s[i + 1] === "(") return fail("a process substitution");
      // (a file descriptor number just before it is part of the redirection)
      if (word !== null && /^\d+$/.test(word.text) && !word.expands) word = null;
      else endWord();
      let j = i + 1;
      if (c === ">" && s[j] === ">") j++;
      if (s[j] === "&") {
        const m = s.slice(j + 1).match(/^\d+/);
        if (!m) return fail("a redirection to & without a file descriptor");
        i = j + m[0].length;
        continue;
      }
      i = j - 1;
      redirect = c === ">" ? "out" : "in";
      continue;
    }
    if (";&(){}".includes(c)) return fail(`"${c}" (the grammar has only && || and |)`);
    add(c);
  }
  if (quote) return fail("an unterminated quote");
  if (opPending && !words.length && word === null) return fail("a && || or | with no command after it");
  const e = endCommand();
  if (e) return fail(e);
  return { commands };
}

const exactNpm = (spec) => {
  const m = spec.match(/^(@[^@/\s]+\/[^@\s]+|[^@\s]+)@(.+)$/);
  return !!m && EXACT.test(m[2]);
};
const literalLocal = (spec) =>
  !/[$`*?]|:\/\/|^git\+|@/.test(spec) && (/^(\.{1,2}\/|\/)/.test(spec) || spec.includes("/") || /\.(whl|tar\.gz|zip)$/.test(spec));
const exactPip = (spec) => {
  const m = spec.match(/^([A-Za-z0-9_.-]+(?:\[[A-Za-z0-9_,.-]+\])?)==(.+)$/);
  return (!!m && EXACT.test(m[2])) || literalLocal(spec);
};

// a local action's step that can't run: its if: is, as a whole, a chain of && terms in a small grammar, one term
// inputs.NAME == 'v' (or != 'v') false for the literal the caller passes as NAME.  The expression is tokenized with
// GitHub's quoting ('' in a literal is a quote, so a literal can hold && or a comparison's text); each term is an
// operand (a 'literal' or a context path such as github.ref), or two joined by == or !=.  Anything else (||, !,
// parentheses, functions, numbers, ${{ or }} anywhere inside, a quoted literal's text included, a token the grammar doesn't have) keeps the step checked, as do
// an input the caller leaves to its default, passes as an expression, or names twice.  GitHub compares strings
// without case; ASCII only (GitHub folds case by upper-casing, as .NET's OrdinalIgnoreCase does, and outside ASCII
// that differs from JavaScript's lower-casing: U+017F upper-cases to S, and lower-cases to itself)
const NON_ASCII = /[^\x20-\x7e]/;
const EXPR_TOKEN = /\s+|(&&|==|!=)|('(?:[^']|'')*')|([A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z_][A-Za-z0-9_-]*)*)/y;
export function exprTerms(e) {
  const toks = [];
  EXPR_TOKEN.lastIndex = 0;
  while (EXPR_TOKEN.lastIndex < e.length) {
    const at = EXPR_TOKEN.lastIndex;
    const m = EXPR_TOKEN.exec(e);
    if (!m || m.index !== at) return null;
    if (m[1]) toks.push({ op: m[1] });
    else if (m[2] !== undefined) toks.push({ str: m[2].slice(1, -1).replaceAll("''", "'") });
    else if (m[3]) toks.push({ path: m[3] });
  }
  const terms = [];
  let k = 0;
  const operand = () => (toks[k] && !toks[k].op ? toks[k++] : null);
  for (;;) {
    const a = operand();
    if (!a) return null;
    let term = { a };
    if (toks[k]?.op === "==" || toks[k]?.op === "!=") {
      const op = toks[k++].op;
      const b = operand();
      if (!b) return null;
      term = { a, op, b };
    }
    terms.push(term);
    if (k === toks.length) return terms;
    if (toks[k++].op !== "&&") return null;
  }
}
export function skipped(cond, withs) {
  if (typeof cond !== "string") return false;
  let e = cond.trim();
  const w = e.match(/^\$\{\{([\s\S]*)\}\}$/);
  if (w) e = w[1];
  // (GitHub looks for ${{ in the raw text before any quoting: one left anywhere, a literal's inside included, makes
  // the if: a format() of text and expressions, a nonempty string, so true; and }} left means the wrapper was two)
  if (e.includes("${{") || e.includes("}}")) return false;
  const terms = exprTerms(e);
  if (!terms) return false;
  if (Object.keys(withs).some((k) => NON_ASCII.test(k))) return false;
  return terms.some(({ a, op, b }) => {
    const name = a.path?.match(/^inputs\.([A-Za-z_][A-Za-z0-9_-]*)$/)?.[1];
    if (!name || !op || b.str === undefined || NON_ASCII.test(b.str)) return false;
    const keys = Object.keys(withs).filter((k) => k.toLowerCase() === name.toLowerCase());
    if (keys.length !== 1) return false;
    const v = withs[keys[0]];
    if (typeof v !== "string" || v.includes("${{") || NON_ASCII.test(v)) return false;
    const same = v.toLowerCase() === b.str.toLowerCase();
    return op === "==" ? !same : same;
  });
}

class Checker {
  constructor(root) {
    this.root = root;
    this.nodeStepText = () => {
      const p = join(this.root, ".node-version");
      const t = existsSync(p) ? readFileSync(p, "utf8") : "";
      return /^\d+\.\d+\.\d+\n?$/.test(t) ? nodeStepRun(t.trim()) : null;
    };
    this.errors = [];
    this.jobs = 0;
  }
  err(where, msg) {
    this.errors.push(`${where}: ${msg}`);
  }
  deep(where, depth) {
    if (depth <= DEPTH) return false;
    this.err(where, `nested past the guard's depth (${DEPTH})`);
    return true;
  }
  repoPath(p, cwd) {
    for (const base of [cwd, "."]) {
      const rel = normalize(join(base, p));
      if (!rel.startsWith("..") && !isAbsolute(rel) && existsSync(join(this.root, rel)) && statSync(join(this.root, rel)).isFile()) return rel;
    }
    return null;
  }

  env(where, env) {
    if (env === undefined || env === null) return;
    if (typeof env !== "object") return this.err(where, `an env: that isn't a mapping (${JSON.stringify(env)}), which the guard can't read`);
    for (const name of Object.keys(env)) if (!Object.hasOwn(ENV_REVIEWED, name)) this.err(where, `env: sets ${name}, which isn't in ENV_REVIEWED (a variable a job that can write sets is reviewed: what reads it)`);
  }

  job(where, job, doc, depth) {
    if (this.deep(where, depth)) return;
    this.jobs++;
    this.env(`${where} (the workflow's env:)`, doc.env);
    this.env(`${where} (the job's env:)`, job.env);
    for (const [what, c] of [["container", job.container], ...Object.entries(job.services ?? {}).map(([n, s]) => [`service ${n}`, s])]) if (c && typeof c === "object") this.env(`${where} (the ${what}'s env:)`, c.env);
    for (const [what, c] of [["container", job.container], ...Object.entries(job.services ?? {}).map(([n, s]) => [`service ${n}`, s])]) {
      if (c === undefined) continue;
      const image = typeof c === "string" ? c : c?.image;
      if (typeof image !== "string" || !/@sha256:[0-9a-f]{64}$/.test(image)) this.err(where, `${what} image ${JSON.stringify(image)} isn't pinned by @sha256 digest`);
    }
    if (typeof job.uses === "string") {
      if (!job.uses.startsWith("./")) return this.err(where, `a remote reusable workflow (${job.uses}) the guard can't read`);
      const path = job.uses.replace(/^\.\//, "").split("@")[0];
      if (!existsSync(join(this.root, path))) return this.err(where, `the reusable workflow ${path} isn't there`);
      const called = Bun.YAML.parse(readFileSync(join(this.root, path), "utf8"));
      // (called under the caller's permissions: every job of it is checked)
      for (const [n, j] of Object.entries(called?.jobs ?? {})) if (j && typeof j === "object") this.job(`${where} -> ${path}: job ${n}`, j, called, depth + 1);
      return;
    }
    const run = { ...(doc.defaults?.run ?? {}), ...(job.defaults?.run ?? {}) };
    this.steps(where, job.steps ?? [], depth, run.shell, run["working-directory"]);
  }

  steps(where, steps, depth, shell, wd, inputs) {
    steps.forEach((step, k) => {
      if (inputs && skipped(step?.if, inputs)) return;
      const at = `${where}, step ${k + 1}${step?.name ? ` (${step.name})` : ""}`;
      this.env(`${at} (its env:)`, step?.env);
      if (typeof step?.uses === "string") this.uses(at, step, depth, steps.slice(0, k));
      if (typeof step?.run === "string") this.script(at, step.run, step.shell ?? shell, ".", depth, "step", step["working-directory"] ?? wd);
    });
  }

  uses(at, step, depth, before = []) {
    const u = step.uses;
    if (u.startsWith("docker://")) {
      if (!/@sha256:[0-9a-f]{64}$/.test(u)) this.err(at, `${u} isn't pinned by @sha256 digest`);
      return;
    }
    if (u.startsWith("./")) {
      if (this.deep(`${at} (the local action ${u})`, depth + 1)) return;
      const dir = u.replace(/^\.\//, "").replace(/\/$/, "");
      const file = ["action.yml", "action.yaml"].map((f) => join(dir, f)).find((f) => existsSync(join(this.root, f)));
      if (!file) return this.err(at, `the local action ${u} has no action.yml`);
      const action = Bun.YAML.parse(readFileSync(join(this.root, file), "utf8"));
      if (action?.runs?.using !== "composite") return this.err(at, `the local action ${u} isn't composite (${action?.runs?.using}): the guard can't read what it runs`);
      return this.steps(`${at} -> ${file}`, action.runs.steps ?? [], depth + 1, undefined, undefined, step.with ?? {});
    }
    const repo = u.split("@")[0].split("/").slice(0, 2).join("/");
    if (CACHE_ACTIONS.has(u.split("@")[0])) return this.err(at, `${u.split("@")[0]} restores an Actions cache, which any job of the repository can have written`);
    const cacheOk = NO_CACHE[repo]?.(step.with ?? {});
    if (typeof cacheOk === "string") this.err(at, `${repo} may restore an Actions cache (which any job can have written): it needs ${cacheOk}`);
    const input = SETUP[repo];
    if (input !== undefined) {
      const v = step.with?.[input];
      const [fileInput, fileName] = VERSION_FILE[repo] ?? [];
      const f = fileInput === undefined ? undefined : step.with?.[fileInput];
      if (v === undefined && f !== undefined) {
        if (f !== fileName) this.err(at, `${repo} ${fileInput} ${JSON.stringify(f)} isn't ${fileName}`);
        else {
          const text = existsSync(join(this.root, fileName)) ? readFileSync(join(this.root, fileName), "utf8") : null;
          if (text === null || !/^\d+\.\d+\.\d+\n?$/.test(text)) this.err(at, `${repo} ${fileInput} ${fileName}: ${text === null ? "no such file" : `${JSON.stringify(text)} is not one exact X.Y.Z line`}`);
        }
      } else if (v !== undefined && f !== undefined) this.err(at, `${repo} names both ${input} and ${fileInput}`);
      else if (repo === "actions/setup-node" && v === NODE_STEP_OUTPUT) {
        // (the job's Node version step: the last step before this one with its id, exactly the reviewed text, its
        //  fallback .node-version's own content)
        const text = existsSync(join(this.root, ".node-version")) ? readFileSync(join(this.root, ".node-version"), "utf8") : null;
        const resolver = before.filter((s) => s?.id === NODE_STEP_ID).at(-1);
        if (text === null || !/^\d+\.\d+\.\d+\n?$/.test(text)) this.err(at, `${repo} ${input} from the Node version step, but .node-version ${text === null ? "isn't there" : `${JSON.stringify(text)} is not one exact X.Y.Z line`}`);
        else if (!resolver || resolver.run !== nodeStepRun(text.trim()) || resolver.shell !== "bash") this.err(at, `${repo} ${input} ${v}: no earlier Node version step (id ${NODE_STEP_ID}, shell bash) exactly as reviewed, its fallback ${text.trim()}`);
      }
      else if (v === undefined) this.err(at, `${repo} without ${input}: its default is whatever is current`);
      else if (typeof v !== "string" || !EXACT.test(v)) this.err(at, `${repo} ${input} ${JSON.stringify(v)} is not an exact X.Y.Z (a string)`);
    } else if (LOOKS_SETUP.test(repo)) {
      this.err(at, `${repo} looks like a toolchain setup the guard doesn't know: add its version input to SETUP`);
    }
  }

  // a script (a step's, a repo shell script's, a package.json script's): in STEP_REVIEWED, or in the grammar
  // (a step's key covers its shell line and working directory with its text, so changing either drops the review)
  script(at, text, shell, cwd, depth, what, wd) {
    if (this.deep(at, depth)) return;
    const key = reviewKey(what === "step" ? shell : "script", what === "step" ? wd : undefined, text);
    if (key in STEP_REVIEWED) return;
    // (the Node version step, reviewed in scripts/node-version-step.mjs: exactly its text, shell bash, its fallback
    //  .node-version's content; cat, a [[ =~ ]] test and echo into $GITHUB_OUTPUT, no fetch)
    if (what === "step" && shell === "bash" && text === this.nodeStepText()) return;
    const hint = `(or put it in STEP_REVIEWED: ${key})`;
    if (what === "step" && !GRAMMAR_SHELLS.has(shell ?? "")) {
      const sh = String(shell).split(/\s+/)[0];
      if (["bash", "sh"].includes(sh)) return this.err(at, `the shell line ${JSON.stringify(shell)}, which isn't one the guard reads steps under (${[...GRAMMAR_SHELLS].filter(Boolean).join("; ")}), not in STEP_REVIEWED ${hint}`);
      return this.err(at, `a ${sh} ${what}, which the guard doesn't parse, not in STEP_REVIEWED ${hint}`);
    }
    if (what === "step" && wd !== undefined) return this.err(at, `a working-directory (${wd}), which the guard doesn't follow, not in STEP_REVIEWED ${hint}`);
    const p = parse(text);
    if (p.error) return this.err(at, `the ${what} is outside the guard's grammar: ${p.error} ${hint}`);
    for (const words of p.commands) {
      // (every command's redirections and assignments first, whatever the command: an assignment alone, or a cd,
      // writes through them as much as any other)
      const shown = `"${words.map((x) => x.text).join(" ")}"`;
      for (const r of words.redirects ?? []) if (!REDIRECT_OK.has(r.text)) this.err(at, `${shown}: a redirection to ${r.text}, a write the guard doesn't decide (a step that writes files is in STEP_REVIEWED)`);
      // (no assignment at all, alone or before a command: which variables a tool reads its configuration or code
      // from (NODE_OPTIONS, PERL5OPT, GCONV_PATH, ...) is the tool's, not this file's, so a step sets variables in
      // its env: block, or is in STEP_REVIEWED)
      if (words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0].text)) {
        this.err(at, `${shown}: the assignment ${words[0].text} (set variables in the step's env: block)`);
        continue;
      }
      if (!words.length) continue;
      if (words[0].text === "cd") {
        if (words.length !== 2 || words[1].expands) return this.err(at, `"cd ${words.slice(1).map((w) => w.text).join(" ")}": cd to one literal directory only`);
        cwd = normalize(join(cwd, words[1].text));
        continue;
      }
      this.command(at, words, cwd, depth);
    }
  }

  command(at, words, cwd, depth) {
    const w = words.map((x) => x.text);
    const show = `"${w.join(" ")}"`;
    const bad = (msg) => this.err(at, `${show}: ${msg}`);
    if (words[0].expands) return bad("a command named by an expansion");
    const head = w[0];
    const name = head.split("/").pop();
    const args = (from) => w.slice(from).filter((x) => !x.startsWith("-"));
    const global = w.includes("-g") || w.includes("--global");
    const sub = w[1];
    const needExact = (specs) => {
      if (!specs.length) return bad("no package named");
      for (const s of specs) if (!exactNpm(s)) bad(`fetches ${s}, not name@X.Y.Z`);
    };
    const script = (pm, s) => this.packageScript(at, s, cwd, depth, show, pm);
    const file = (f) => this.file(at, f, cwd, depth, show);
    // (a path as the head: a repo script or this job's own output, or a tool by path)
    if (head.includes("/") && !/^pip3?(\.\d+)?$/.test(name)) {
      if (isAbsolute(head)) return bad("a program by absolute path, which the guard doesn't decide");
      return file(head);
    }
    if (OTHER_INSTALLERS.has(name)) return bad(`${name}, an installer the guard doesn't model`);
    if (PLAIN.has(name)) return;
    switch (name) {
      case "npm":
        if (["install", "i", "add"].includes(sub) && global) return needExact(args(2));
        if (["ci", "publish", "view", "pack", "version", "whoami", "--version", "-v"].includes(sub)) return;
        if (["run", "run-script"].includes(sub)) return script("npm", args(2)[0]);
        if (sub === "test") return script("npm", "test");
        return bad(`npm ${sub ?? ""}, a form the guard doesn't model`);
      case "npx":
      case "bunx":
        return needExact(args(1).slice(0, 1));
      case "pnpm":
        if (["install", "i"].includes(sub) && !global && args(2).length === 0) return w.includes("--frozen-lockfile") ? undefined : bad("pnpm install without --frozen-lockfile");
        if (["add", "install", "i"].includes(sub) && global) return needExact(args(2));
        if (sub === "dlx") return needExact(args(2).slice(0, 1));
        if (["--version", "-v", "publish", "pack"].includes(sub)) return;
        if (sub === "run") return script("pnpm", args(2)[0]);
        if (sub === "test") return script("pnpm", "test");
        return bad(`pnpm ${sub ?? ""}, a form the guard doesn't model`);
      case "yarn":
        if (sub === "global" && w[2] === "add") return needExact(args(3));
        return bad(`yarn ${sub ?? ""}, a form the guard doesn't model`);
      case "bun":
        if (["install", "i"].includes(sub) && !global && args(2).length === 0) return w.includes("--frozen-lockfile") ? undefined : bad("bun install without --frozen-lockfile");
        if (["add", "install", "i"].includes(sub) && global) return needExact(args(2));
        if (sub === "x") return needExact(args(2).slice(0, 1));
        if (["build", "test", "--version", "-v"].includes(sub)) return;
        if (sub === "run") return /[./]/.test(args(2)[0] ?? "") ? file(args(2)[0]) : script("bun", args(2)[0]);
        if (sub && !sub.startsWith("-")) return file(sub);
        return bad(`bun ${sub ?? ""}, a form the guard doesn't model`);
      case "deno": {
        if (!["run", "compile", "test", "check"].includes(sub)) return bad(`deno ${sub ?? ""}, a form the guard doesn't model`);
        for (const a of w.slice(2)) if (/^(npm:|jsr:|https?:)/.test(a) && !/@\d+\.\d+\.\d+(\/|$)/.test(a)) bad(`fetches ${a}, not at an exact version`);
        const f = args(2).find((a) => !/^(npm:|jsr:|https?:)/.test(a));
        return f ? file(f) : args(2).length ? undefined : bad("deno with no file or package");
      }
      case "node": {
        const opts = w.slice(1).filter((x) => x.startsWith("-"));
        const bannedOpt = opts.find((o) => /^(-e|-p|--eval|--print|-r|--require|--import|--loader|--experimental-loader|-i|--interactive)(=|$)/.test(o));
        if (bannedOpt) return bad(`node ${bannedOpt}: inline or preloaded code, which the guard doesn't read`);
        const f = w.slice(1).find((x) => !x.startsWith("-"));
        return f ? file(f) : bad("node reading its program from input");
      }
      case "bash":
      case "sh": {
        const opts = w.slice(1).filter((x) => x.startsWith("-"));
        if (opts.some((o) => o.includes("c") || o.includes("s"))) return bad(`${name} ${opts.join(" ")}: inline code or input, which the guard doesn't read`);
        const f = w.slice(1).find((x) => !x.startsWith("-"));
        return f ? file(f) : bad(`${name} reading its script from input`);
      }
    }
    if (/^pip3?(\.\d+)?$/.test(name)) return this.pip(bad, w.slice(1));
    if (/^python3?(\.\d+)?$/.test(name)) {
      const opts = w.slice(1).filter((x) => x.startsWith("-"));
      if (opts.some((o) => !["-u", "-I", "-B", "-E", "-s"].includes(o))) return bad(`python ${opts.join(" ")}: inline code or a module, which the guard doesn't read`);
      const f = w.slice(1).find((x) => !x.startsWith("-"));
      return f ? file(f) : bad("python reading its program from input");
    }
    return bad(`${name}, a command head the guard doesn't decide`);
  }

  pip(bad, w) {
    const sub = w[0];
    if (["list", "show", "freeze", "--version", "check"].includes(sub)) return;
    if (sub !== "install") return bad(`pip ${sub ?? ""}, a form the guard doesn't model`);
    const hashes = w.includes("--require-hashes");
    const SIMPLE = new Set(["-q", "--quiet", "-qq", "--no-deps", "--require-hashes", "--no-cache-dir", "--disable-pip-version-check", "--only-binary=:all:", "--no-build-isolation", "-U", "--upgrade", "--force-reinstall", "--no-index", "--isolated"]);
    let named = 0;
    for (let k = 1; k < w.length; k++) {
      const a = w[k];
      if (["-r", "--requirement", "-c", "--constraint"].includes(a)) {
        if (!hashes) bad(`${a} without --require-hashes: its packages' versions aren't the guard's to see`);
        k++;
        named++;
      } else if (["-i", "--index-url", "--extra-index-url", "-f", "--find-links", "-e", "--editable", "-t", "--target", "--prefix", "--root", "--src"].includes(a)) {
        bad(`pip option ${a}, which the guard doesn't model (an index, a link, an editable install, a target)`);
        k++;
      } else if (a.startsWith("-")) {
        if (!SIMPLE.has(a)) bad(`pip option ${a}, which the guard doesn't model`);
      } else {
        named++;
        if (!exactPip(a)) bad(`fetches ${a}, not name==X.Y.Z or a literal local path`);
      }
    }
    if (!named) bad("no package named");
  }

  packageScript(at, s, cwd, depth, show, pm) {
    if (!s) return this.err(at, `${show}: no script named`);
    const pj = this.repoPath("package.json", cwd);
    const body = pj && JSON.parse(readFileSync(join(this.root, pj), "utf8")).scripts?.[s];
    if (typeof body !== "string") return this.err(at, `${show}: ${pm} runs "${s}", which isn't a script of ${pj ?? "a package.json"} the guard can read`);
    this.script(`${at} -> ${pj} "${s}"`, body, "bash", dirname(pj), depth + 1, "package.json script");
  }

  file(at, f, cwd, depth, show) {
    if (/[$`*?]/.test(f)) return this.err(at, `${show}: runs ${f}, which the guard can't resolve`);
    const rel = this.repoPath(f, cwd);
    if (!rel) {
      if (GENERATED.test(normalize(join(cwd, f))) || GENERATED.test(normalize(f))) return;
      return this.err(at, `${show}: runs ${f}, which isn't a repo file the guard can read`);
    }
    if (/\.(sh|bash)$/.test(rel)) return this.script(`${at} -> ${rel}`, readFileSync(join(this.root, rel), "utf8"), "bash", dirname(rel), depth + 1, "script");
    if (!(rel in REVIEWED)) return this.err(at, `${show}: runs ${rel}, which isn't in the guard's REVIEWED list (a file it delegates to must fetch nothing at run time)`);
    if (INSTALLER_TEXT.test(readFileSync(join(this.root, rel), "utf8"))) this.err(at, `${show}: ${rel} is REVIEWED but now names an installer: review it again`);
  }
}

export function check(files, { root = "." } = {}) {
  const c = new Checker(root);
  for (const file of files) {
    const doc = Bun.YAML.parse(readFileSync(file, "utf8"));
    for (const [name, job] of Object.entries(doc?.jobs ?? {})) {
      if (!job || typeof job !== "object" || !canWrite(job, doc)) continue;
      c.job(`${relative(root, file) || file}: job ${name}`, job, doc, 0);
    }
  }
  return { errors: c.errors, jobs: c.jobs };
}

if (import.meta.main) {
  const files = process.argv.slice(2).length ? process.argv.slice(2) : defaultFiles();
  const { errors, jobs } = check(files);
  for (const e of errors) console.log(e);
  console.log(errors.length ? `${errors.length} toolchain inputs not shown exact in jobs that can write` : `ok: ${jobs} jobs that can write, every toolchain input exact (${files.length} workflows)`);
  process.exit(errors.length ? 1 : 0);
}
