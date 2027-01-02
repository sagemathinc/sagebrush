#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { gateInputs } from "./size-measure.mjs";
import { headers } from "./web-tests.mjs";
import { BUILD_INPUT_PATHS } from "./build-inputs.mjs";
import { listExamples, select as selectExamples, shardCount } from "./examples-lib.mjs";
import { onTrack, runRefs } from "./pin-policy.mjs";
import { MODULES, ROOT, pinsTextState, sourceOf } from "./wasm-modules.mjs";
import { changedRuns, fastPull, payload, reviewed, switchOn } from "./changed-suites.mjs";
import { FAST_SHARDS, SHARDS, pathShards } from "./node-test-shards.mjs";

const event = process.env.GITHUB_EVENT_NAME ?? "local";
const ref = process.env.GITHUB_REF ?? "";
const head = process.env.GITHUB_SHA || "HEAD";

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

// (a list of paths from git, NUL-separated: git quotes a name with a UTF-8 byte, a quote or a control character in its
// line output ("web/cocalc/caf\303\251.ipynb", in quotes), and an anchored path rule never matches the quoted form)
function gitNames(...args) {
  return execFileSync("git", [args[0], "-z", ...args.slice(1)], { encoding: "utf8" }).split("\0").filter((name) => name !== "");
}

function hasCommit(commit) {
  try {
    execFileSync("git", ["cat-file", "-e", `${commit}^{commit}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

// (--no-renames: a rename is its deletion and its addition, so both names
// are classified; git's rename detection would report only the new one, and
// a file moved out of a selecting path, engine/py/x.py -> web/x.py, would
// select nothing)
function changedFiles() {
  if (event === "workflow_dispatch" || event === "schedule") return [];
  if (event === "merge_group") {
    const ev = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
    const { base_sha: base, head_sha: groupHead } = ev.merge_group ?? {};
    if (!/^[0-9a-f]{40}$/.test(base ?? "") || !/^[0-9a-f]{40}$/.test(groupHead ?? "") || base === groupHead || git("rev-parse", head) !== groupHead)
      throw new Error("merge_group needs its exact base_sha and checked-out head_sha");
    git("merge-base", "--is-ancestor", base, groupHead);
    return gitNames("diff", "--name-only", "--no-renames", base, groupHead);
  }
  if (event === "pull_request") {
    const base = `origin/${process.env.GITHUB_BASE_REF}`;
    const mergeBase = git("merge-base", base, head);
    return gitNames("diff", "--name-only", "--no-renames", `${mergeBase}...${head}`);
  }
  if (event === "push") {
    const before = process.env.GITHUB_EVENT_BEFORE ?? "";
    if (/^[0]+$/.test(before) || !before) {
      return gitNames("show", "--pretty=", "--name-only", "--no-renames", head);
    }
    // A rebased/force-pushed branch can name an unreachable old SHA in
    // `before`.  Compare the whole branch with master rather than failing or
    // accidentally certifying a partial path set.
    if (!hasCommit(before)) {
      const mergeBase = git("merge-base", "origin/master", head);
      return gitNames("diff", "--name-only", "--no-renames", `${mergeBase}...${head}`);
    }
    return gitNames("diff", "--name-only", "--no-renames", before, head);
  }
  return gitNames("show", "--pretty=", "--name-only", "--no-renames", head);
}

// (tests replay a file list through the classifier: one path a line)
// The pins' state at `rev` in this checkout ("pending" when anything can't be read: then the run builds).  Pins that
// omit a module of MODULES are pending, always (design/wasm-artifacts.md section 13 "Adding a module", readPins)
function pinsStateOf(rev) {
  try {
    const at = execFileSync("git", ["-C", ROOT, "show", `${rev}:wasm/pins.json`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return pinsTextState(at, sourceOf(ROOT, rev), MODULES);
  } catch {
    return "pending";
  }
}
const files = process.env.CI_PATHS_FILES
  ? readFileSync(process.env.CI_PATHS_FILES, "utf8").split("\n").filter(Boolean)
  : changedFiles();

// A merge queue group's whole change against its target branch: the group head's diff from its merge-base with
// origin/<base_ref>.  A group's base_sha is the previous queue entry's head when entries are stacked, so its own diff
// (files) can be one pull request's while the entries below it, untested by any group that passed, merge with it
// (the queue merges every entry under a green head).  null where it can't be read: no fast path then.
function targetFiles() {
  if (process.env.CI_PATHS_TARGET_FILES) return readFileSync(process.env.CI_PATHS_TARGET_FILES, "utf8").split("\n").filter(Boolean);
  if (process.env.CI_PATHS_FILES) return files;
  try {
    const ev = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
    const target = (ev.merge_group?.base_ref ?? "").replace(/^refs\/heads\//, "");
    if (!target) return null;
    // (the target by its exact ref, so no tag or branch of a similar name can stand in for it; the names NUL-separated
    // and untrimmed, so every name is read as git wrote it, a whitespace-only one too)
    // (show-ref --verify looks up exactly that ref, never a tag or branch git's revision lookup would also accept)
    const tip = git("show-ref", "--verify", "--hash", `refs/remotes/origin/${target}`);
    const mergeBase = git("merge-base", tip, head);
    return execFileSync("git", ["diff", "--name-only", "-z", "--no-renames", mergeBase, head], { encoding: "utf8" }).split("\0").filter((name) => name !== "");
  } catch {
    return null;
  }
}
const matches = (patterns) => files.some((file) => patterns.some((pattern) => pattern.test(file)));
const every = (patterns) => files.length > 0 && files.every((file) => patterns.some((pattern) => pattern.test(file)));

// The LaTeX group's inputs and its measure (latexBudgetPaths): they select the full tier on a pull request (fullTierPaths),
// and keep web-artifacts, whose suite checks the group's caps, under PR CI light too (latex_budget below): #1702 grew the
// group 45 B past its raw cap on a light pull request, and 4 merge_group runs failed on it, Nov 24 2026.
const latexBudgetPaths = [
  // (the LaTeX group's absolute ceiling and its lazy chunks' caps, checked only in web-artifacts (scripts/test-latex-group-budget.mjs): the
  // inputs of sagebrush-latex.js and its worker, as the build's metafile lists them (build/latex-metafile.json):
  // web/latex's own sources (not its suites), core/ and engine/, web/workspace/paths.ts; and the group's measure.
  // That suite checks every input of the two bundles is matched here)
  /^web\/latex\/(?!test-)[^/]+\.(?:ts|mts|js|mjs)$/, /^web\/latex\/(?:core|engine)\//, /^web\/workspace\/paths\.ts$/, /^scripts\/latex-group\.mjs$/,
  // (and the lazy chunks' inputs outside web/latex, each chunk under its own cap in the same check: the agent
  // pairing's modules (its doc-protocol.ts is above, with sync), the mode registry, which verbs.ts reads, and the view
  // chunk's kept views (view-state.ts, design/view-state.md); and an entry's page address, which the pairing adds to
  // its answers (entry-url.ts, with the code page's languages and address))
  // (the agent pairing chunk's doc-protocol.ts: also a sync path, fullTierPaths, but listed here for latex_budget)
  /^web\/sync-protocol\/doc-protocol\.ts$/,
  // (the preview's last pass before the page and the rules it shares with the site's other sanitizer: safe-preview.ts,
  // safe-markup.ts, safe-svg-values.js; also security paths, fullTierPaths)
  /^web\/safe-(?:preview|markup)\.ts$/, /^web\/safe-svg-values\.js$/,
  /^web\/workspace\/(?:agent-ui|agent-pair|agent-made-tex|pair-link|notebook-edit|notebook-form|agent-grant|agent-schema|verbs|verbs-page|branch-rules|git-branch|view-state|entry-url|image-store)\.ts$/, /^src\/modes\.ts$/,
  /^web\/code\/(?:langs|url)\.ts$/,
  // (and what the pages keep for work without a connection)
  /^web\/keep-offline\.ts$/,
  // (and where the pages' About and share links lead, the notebook page or the site's first page: page.ts)
  /^web\/workspace\/about-url\.ts$/,
  // (and the highlighting chunk's highlighter, the notebook's)
  /^web\/notebook\/highlight\.js$/,
  // (and the editor's own page's, /tex-frame/, frame.ts: its comments' Markdown, its File menu, look and split, and the classes its
  // Run starts Sage with)
  /^web\/(?:cocalc-blob|docs-link|image-size|markdown|markdown-lexer|markdown-scan|markdown-text|safe-html|tauri-ipc)\.ts$/, /^web\/stall-fetch\.js$/,
  /^web\/workspace\/(?:filemenu|resize|theme)\.ts$/, /^web\/notebook\/(?:files-runner|runner-browser|runner-worker|worker-kernel)\.js$/,
  // (and what makes those bundles from them, which no metafile lists: the build and its helpers and the dependencies;
  // the coordinator's ruling, Nov 4. Not .github/workflows/ci.yml, which pins bun and node but changes in about one pull
  // request in six: a bun or node bump carries the full-ci label instead)
  /^web\/build(?:-[^/]+)?\.(?:ts|mts|mjs)$/, /^package\.json$/, /^pnpm-lock\.yaml$/,
];
// The two tiers (CI speed plan option 2, William, Nov 2 2026): a pull request runs the fast tier, unless it has the
// `full-ci` label or changes a path where a bug loses data or trust: sync, sharing and security (CSP, HTML
// sanitizing), and data loss (save, Trash, export, purge). Then it runs the full suite, as every master or track/**
// integration push, the nightly schedule and a dispatch do. A save or Trash change inside web/index.html is not seen here: its author adds
// the label.  (test/ci-paths.test.ts has a case for each path class)
const fullTierPaths = [
  // sync and its journals and merges
  /^web\/sync\//, /^web\/sync-protocol\//, /^web\/journal\//, /^web\/workspace\/[^/]*sync[^/]*$/,
  /^web\/notebook\/(?:sync-rows|journal|journal-rows|db-merge3|p2c-merge|merge3)[^/]*$/, /^web\/board\/(?:syncdb|journal|merge)\.ts$/,
  // sharing and security
  /^web\/share\//, /^web\/share-client\//, /^web\/csp(?:-policy)?\.m?ts$/, /^web\/safe-(?:html|preview|markup)\.ts$/, /^web\/safe-svg(?:-values)?\.js$/,
  // (the account at the top right, which reads the share dialog's first check: the share dialog's suite, below)
  /^web\/workspace\/account\.ts$/,
  // (the hosted service's sharing, remotes, LTI tool, support Worker, sync server, site and files Worker, fund ledger,
  // MS-RSL: their suites run only in web-sync's full-tier shards)
  /^web\/cloud\/share\//, /^web\/cloud\/remote\//, /^web\/cloud\/lti\//, /^web\/cloud\/support\//,
  /^web\/cloud\/(?:sync|files|site|fund|portable|deploy|auto-dev)\//, /^web\/cloud\/ci-portable\.sh$/,
  // (the signer origin's keys Worker and the fleet's routes: the signer gate's rows, web-sync.1, run only in the full tier)
  /^web\/cloud\/(?:keys|fleet)\//,
  // (the CoCalc session client: its tokens, re-auth, kill switch and file sync; the entry Worker and page that serve its
  // session page; and their suites)
  /^web\/cocalc\//, /^web\/cocalc-entry-worker\//, /^web\/cocalc-entry\.mts$/, /^web\/test-cocalc-[^/]*\.mjs$/,
  // data loss: save, Trash, export, purge, and the workspace's store and its migrations
  /^web\/workspace\/[^/]*(?:trash|export|purge|save)[^/]*$/, /^web\/workspace\/export\//,
  /^web\/workspace\/(?:db|migrate|migrator|file-bytes)\.ts$/,
  // (the workspace's API: Trash's remove, restore and move, and emptying it)
  /^web\/workspace\/api\.ts$/, /^web\/board\/export\.ts$/, /^web\/latex\/save\.ts$/,
  /^scripts\/check-export-size\.mjs$/,
  // (sources whose tests run only in the full tier: the service worker and its test hook (web-sync.2's PWA and
  // offline pages), the dependency files and the site preview (web-sync.4))
  /^web\/sw\.js$/, /^web\/sw-hook\.mts$/, /^web\/deps\/(?:file-deps|deps-client)\.ts$/, /^web\/site\/src\/preview\.ts$/,
  // (the Miniflare dispatch helper: its direct consumers, test-sync and test-share among them, run only in web-sync.1
  // and web-sync.2)
  /^web\/miniflare-dispatch\.mjs$/,
  // (the runner's fetch broker, the page's side: the chunk fetch, the runner's worker and the frame that relays its
  // requests; its G1s, G4 and G10 rows on the share page, web/share/test-share-broker.mjs, run only in web-sync.2, #5928)
  /^web\/stall-fetch\.js$/, /^web\/notebook\/runner-worker\.js$/, /^web\/runner\/index\.html$/,
  // (a document's checkpoints, the client's side (BH-0b-2): sync, whose suite runs only in web-sync.1)
  /^web\/workspace\/checkpoint(?:-types)?\.ts$/,
  // (the LaTeX group's inputs and its measure: latexBudgetPaths, below)
  ...latexBudgetPaths,
];
// A changed suite runs on its own pull request (#565: web/sw.js and test-sw-read-stall.mjs, `ci: web-sync.2`, ran
// neither): its `// ci:` header names its job, read as scripts/web-tests.mjs reads it, from the checkout (or
// CI_PATHS_ROOT, for the tests).  A suite of a job only the full tier runs selects the full tier; a web-browser
// suite selects its group, and a web-runner, export or lookalike suite its job.  (a deleted suite runs nowhere)
const fullOnlyJobs = ["web-sync", "web-sync-ops", "web-runner-sync", "web-hosts", "web-artifacts", "web-artifacts-files", "web-artifacts-hosts"];
const suitePaths = [/^web\/(?:.*\/)?test-[^/]*\.mjs$/, /^scripts\/test-[^/]*\.mjs$/];
const suiteRoot = process.env.CI_PATHS_ROOT ?? ".";
// Some wheel tests also run through the CLI in checks. Derive those inputs
// from the workflow so a test-only change cannot skip its own checks run.
const changedPythonTests = files.filter((file) => /^engine\/py\/test_[^/]*\.py$/.test(file));
let checksPythonTest = false;
if (changedPythonTests.length) {
  const workflow = readFileSync(join(suiteRoot, ".github/workflows/ci.yml"), "utf8");
  const checks = workflow.split("\n  checks:\n")[1]?.split(/\n  [a-z][a-z0-9-]*:\n/)[0];
  if (checks === undefined) throw new Error("ci-paths: cannot find the checks job");
  const code = checks.split("\n").map((line) => line.split("#")[0])
    // Wrappers and continued commands still invoke their test. Prefer an extra
    // checks run to silently skipping one; exclude only explicit prose output.
    .filter((line) => !/^\s*(?:-\s+run:\s*)?(?:echo|printf)\b/.test(line)).join("\n");
  const invoked = new Set([...code.matchAll(/\bengine\/py\/test_[A-Za-z0-9_.-]+\.py\b/g)].map((m) => m[0]));
  checksPythonTest = changedPythonTests.some((file) => invoked.has(file));
}
const suiteTargets = files.filter((file) => suitePaths.some((pattern) => pattern.test(file))).flatMap((file) => {
  let text;
  try {
    text = readFileSync(join(suiteRoot, file), "utf8");
  } catch {
    return [];
  }
  return headers(file, text).filter((h) => h.kind === "run").map((h) => h.target);
});
// The Agents page with hosts: its suites (`ci: web-hosts.1`) run only in the full tier, and a train is the last run before
// master, so a train that changes the page, its link to a host, its terminal or the host's program selects the full tier.
// (web/agents whole: the page is built from all of it. A suite there selects its own job, above, and a .md none; the
// helpers of host/test are those these suites start. An ordinary pull request keeps its selection)
const trainFullPaths = [
  /^web\/agents\/(?!(?:.*\/)?test-[^/]*\.mjs$)(?!.*\.md$)/, /^web\/workspace\/hostlink\/(?!test-[^/]*\.mjs$)/,
  /^web\/notebook\/remote-terminal(?:-view)?\.[jt]s$/, /^host\/(?:src|test\/stubs)\//, /^host\/test\/(?:client|kit|relay-kit|test-kit)\.mjs$/,
];
const headRef = process.env.GITHUB_HEAD_REF ?? "";
const trainPr = event === "pull_request" && headRef.startsWith("batch/");
const suiteJobs = new Set(suiteTargets.map((target) => target.split(/[./]/)[0]));
const suiteGroups = new Set(suiteTargets.filter((target) => target.startsWith("web-browser/")).map((target) => target.slice("web-browser/".length).split(".")[0]));
const labels = (process.env.CI_PR_LABELS ?? "").split(",").map((label) => label.trim());
const fullTier = event === "pull_request" &&
  (labels.includes("full-ci") || matches(fullTierPaths) || (trainPr && matches(trainFullPaths)) || fullOnlyJobs.some((job) => suiteJobs.has(job)));
const integrationPush = event === "push" &&
  (ref === "refs/heads/master" || ref.startsWith("refs/heads/track/"));
// Queue payloads carry no PR labels: a merge group runs the full tier, including every full-ci request.
const full = event === "merge_group" || event === "workflow_dispatch" || event === "schedule" ||
  integrationPush || fullTier;
// The long tier (the test audit's option (a), decided Nov 17 2026): the second, slower passes of suites the full tier
// already runs once (the engine's full passes off master and engine-building pull requests, mpmath's Python backend,
// the share dialog's part 2, the Numbl corpus, the agents artifacts' LaTeX-off and LaTeX-test builds, the slow node
// tests, and the export's and lookalike report's controls).  The nightly schedule, and a dispatch that asks for it (its
// `long` input, as before a release); never a pull request, a label, a master push or a plain dispatch.
const long = event === "schedule" || (event === "workflow_dispatch" && process.env.CI_LONG === "true");

// Only these paths are certified as prose-only.  In particular, examples/*.md
// is executable board input and must not be treated as documentation.
const docsPaths = [
  /^design\//,
  /^README(?:\.[^/]*)?$/,
  /^CONTRIBUTING(?:\.[^/]*)?$/,
  /^SECURITY(?:\.[^/]*)?$/,
  /^LICENSE(?:[-.][^/]*)?$/,
  // (the other top-level prose (not NOTICE.md, which the notices' and imports' scripts read and the packages ship),
  // docs/'s own pages (not docs/schemas/, which lib/sagebrush/records.py and
  // test/records.test.ts read) and the friction notes: read by no code, only named in comments, as
  // test/ci-paths.test.ts checks; the CI capacity ruling, Nov 22 2026, item 2)
  /^(?:DEVELOPMENT|DOCTESTS|NUMPY|PLAN|PLOTTING|PRODUCT|SECURITY-MODEL)\.md$/,
  /^docs\/[^/]+\.md$/,
  /^notes\//,
];
const docsOnly = !full && every(docsPaths);

const workflowOrBuildPaths = [
  /^\.github\/workflows\/ci\.yml$/,
  /^scripts\/ci-paths\.mjs$/,
  /^package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^tsconfig(?:\.[^/]*)?\.json$/,
];
// The engine artifacts (wasm/pins.json names the modules) are what the runtime loads (src/runtime/
// engine.ts, the CDN module): a change to them is a runtime change, tested
// by the node, web and mode suites as well as the engine's.  Rust-only
// engine/ changes that leave them alone cannot change runtime behaviour.
const runtimePaths = [
  /^src\//, /^lib\//, /^test\//, /^target\//, /^conformance\//,
  /^catalog\//, /^scripts\/(?!ci-paths\.mjs$)/, /^wasm\//, /^cdn\//,
  // (Rill's recorded R outputs and their provenance: read by the node tests, design/rill.md §7.5)
  /^rill-tests\//,
  // (Sprig's recorded Mathics3 outputs, their provenance and the value checkers' controls: read by the node tests,
  // design/sprig-mvp.md §7.5; the corpus replay gets its own job when S1 brings it)
  /^sprig-tests\//,
];
// (the app's engine subprocess, app/engine/, is the page's worker on a pipe: its suite, web/test-app-engine.mjs, runs
// in checks; app/ is otherwise the app workflow's alone)
// (the site's articles and blog: the site's build reads them, web/build-articles.ts and web/build-blog.ts, and
// scripts/architecture-article.mjs, in checks; web's core, not the unknown-path fallback, which ran the engine's
// jobs too: the CI capacity ruling, Nov 22 2026, item 2)
const webPaths = [/^web\//, /^examples\//, /^packages\/sagebrush-board\//, /^app\/engine\//, /^articles\//, /^blog\//];
const modePaths = [
  /^sage-tests\//, /^magma-tests\//, /^matlab-tests\//,
  /^pypi-tests\//, /^bench\/mpmath\//,
];
const numericCorpusPaths = [/^numpy-tests\//, /^scipy-tests\//];
const enginePaths = [
  /^engine\//, /^wasm\//, /^Cargo(?:\.lock|\.toml)$/,
  /^scripts\/build-engine\.mjs$/, /^scripts\/build-nd\.mjs$/, /^scripts\/build-raster\.mjs$/, /^scripts\/build-mp\.mjs$/, /^scripts\/build-skltree\.mjs$/, /^scripts\/build-algos\.mjs$/, /^scripts\/packs-areas\.mjs$/,
];
// What the modules' bytes, their pins and their handling depend on (design/wasm-artifacts.md section 4): a change
// here builds the seven modules once (the wasm-modules job), and every job that reads wasm/ installs that run's
// artifact instead of fetching the published modules, whose pins this change may not have published yet.
const wasmBuildPaths = [
  ...enginePaths,
  // (the browser cloud core's module: it is built and pinned with the others, but only its own job tests it, cloud_core)
  /^cloud-core\//, /^scripts\/build-cloud-core\.mjs$/,
  /^scripts\/wasm-(?:modules|fetch|pins|artifact|publish)\.mjs$/, /^scripts\/install-engine-wasm\.mjs$/,
  /^\.github\/actions\/wasm-modules\//, /^\.github\/workflows\/ci\.yml$/,
];
// The CPython package's inputs: what its wheel builds (engine/, and a root
// Cargo manifest if one is ever added), what it ships (lib/, through
// scripts/sync-python-package.sh into engine/py/python), what the job runs
// (scripts/ci-cpus.sh) and what its tests read (engine/py/test_*.py and
// engine/modsym/examples, sage-tests/, and test_workspace_tools.py's
// web/workspace/schema.json and paths.ts), and the limits registry the
// defaults are classified in.  engine-cpython is the one job that runs the
// package's own tests, so a pull request touching these runs it (#113
// changed a default, passed pull-request CI, and failed master's).  A new
// file the job reads belongs here, with a case in test/ci-paths.test.ts.
const cpythonPaths = [
  /^engine\//, /^lib\//, /^sage-tests\//, /^Cargo(?:\.lock|\.toml)$/,
  /^scripts\/sync-python-package\.sh$/, /^scripts\/docs-index-lines\.mjs$/, /^scripts\/ci-cpus\.sh$/, /^test\/limit-sites(\.json$|\/)/, /^scripts\/clippy\//,
  /^web\/workspace\/schema\.json$/, /^web\/workspace\/paths\.ts$/,
  // (the page's own modules that test_pairing.py's remote tests run under bun: the page's proofs,
  // engine/py/remote_test_signer.mjs)
  /^web\/notebook\/remote-client\.js$/,
  /^src\/wave-policy\.ts$/,
  // (bench/core: its tests run in engine-cpython, test_expected_inputs.py against the engine wheel)
  /^bench\/core\//,
];
// The WebKit job's inputs (plan-kedlaya-webkit-ci r4: detection, the
// production refusal and Stop of Kedlaya's Frobenius matrix in Playwright's
// WebKit worker), conservatively: the compiler and runtime (src/), the whole
// Python library (lib/: _sage_padic_lseries's imports reach sage_all, which
// imports the library), the engine artifacts it loads, the worker and how it
// is built (its library chunks, shims, runner frames), the build and its
// dependency inputs, the test and its helpers, and this classifier and the
// workflow themselves.  Pull requests only: master pushes don't run it; the
// nightly schedule and a dispatch always do.  A file outside every known
// path selects it too (the fallback below).
const webkitPaths = [
  /^src\//, /^lib\//, /^wasm\//, /^cdn\//,
  /^web\/worker\.ts$/, /^web\/build\.ts$/, /^web\/lib-[^/]+$/, /^web\/shims\//, /^web\/runner\//, /^web\/replay-env\.ts$/,
  /^web\/test-kedlaya-worker\.mjs$/, /^web\/test-port\.mjs$/, /^test\/kedlaya[^/]*$/,
  /^scripts\/build-cli\.mjs$/, /^scripts\/sandbox-env\.mjs$/, /^scripts\/ci-paths\.mjs$/, /^package\.json$/, /^pnpm-lock\.yaml$/, /^tsconfig(?:\.[^/]*)?\.json$/,
  /^\.github\/workflows\/ci\.yml$/,
  // (the terminal panel's long-line pages, copied as one line in WebKit: board's B-LL-4)
  /^web\/shell\/panel\.(?:ts|css)$/, /^web\/shell\/test-panel-pages-copy\.mjs$/,
  // (which browsers run code in the sandboxed runner, and the headers that let Firefox load it: its Firefox leg,
  // web/share/test-runner-engines.mjs)
  /^web\/notebook\/runner-(?:browser|worker)\.js$/, /^web\/csp(?:-policy)?\.m?ts$/, /^web\/share\/test-runner-engines\.mjs$/,
  // (the LaTeX source pane's textarea and the lines behind it, wrapping alike in WebKit)
  /^web\/latex\/(?:editor|style|highlight|component)\.ts$/, /^web\/latex\/test-latex-webkit-wrap\.mjs$/,
];
const appPaths = [/^app\//, /^\.github\/workflows\/app\.yml$/];
// Optional packages (optional/<name>/, plan-modular-packages-r4 §7): their
// own tier, .github/workflows/optional.yml; a change to them alone runs no
// default suite (they are outside every core input: the build id, the
// worker's manifest and the CLI bundle).  The shared tooling
// (scripts/optional-packages.mjs) is a runtime path like any script.
const optionalPaths = [/^optional\//, /^\.github\/workflows\/optional\.yml$/];
const workflowOrBuild = matches(workflowOrBuildPaths);
const runtime = matches(runtimePaths);
const webChange = matches(webPaths);
// (the released agent's recorded package, which web/workspace/test-agent-release.mjs compares the page's verbs and
// permission digest with, in web-runner: that job, and none of the page's browser groups)
const releasedAgent = matches([/^engine\/py\/fixtures\/sagebrush-agent[^/]*$/]);
const modeChange = matches(modePaths);
// (the CPython package's own Python, its sources under engine/py/python/ and its tests engine/py/test_*.py, is
// built and run by engine-cpython (cpythonPaths), plus checks when named there:
// a change to only those compiles nothing the engine's Rust,
// wasm, NEON or interrupt jobs build or run, so it doesn't select them.  The files stay known paths (enginePaths),
// never the fallback; anything else under engine/ (Rust, manifests, build.rs, the pyo3 crate's engine/py/src)
// still selects them.  #862 changed only those and ran engine-rust for 624 s.)
const enginePythonOnlyPaths = [/^engine\/py\/python\//, /^engine\/py\/test_[^/]*\.py$/];
const engineChange = files.some((file) => enginePaths.some((p) => p.test(file)) && !enginePythonOnlyPaths.some((p) => p.test(file)));
const appOnly = !full && every(appPaths);
const optionalOnly = !full && every(optionalPaths);

// Unknown paths deliberately fall back to the fast suite, file by file: an
// unknown path beside known ones still triggers it.  Skips are allowed only
// for the two narrow, audited classes above.
// (the examples gallery: examples/ and its fixture corpus; which examples run is examples-lib.mjs select)
const examplesPaths = [/^examples\//, /^test\/fixtures\/examples\//];
const knownPaths = [...examplesPaths, ...docsPaths, ...workflowOrBuildPaths, ...runtimePaths, ...webPaths, ...modePaths, ...numericCorpusPaths, ...enginePaths, ...appPaths, ...optionalPaths];
const fallback = files.some((file) => !knownPaths.some((pattern) => pattern.test(file)));
// (the benchmark crates' lock files resolve the engine crates by path, so an engine manifest can make one stale:
// scripts/test-bench-lockfiles.mjs, in checks, runs on an engine manifest's change too (#6496); a change under bench/
// is the unknown-path fallback, which selects checks already)
const benchLockInputPaths = [/^engine\/(?:.*\/)?Cargo\.toml$/, /^bench\/(?:.*\/)?Cargo\.(?:toml|lock)$/];
const node = full || workflowOrBuild || runtime || webChange || matches(numericCorpusPaths) || checksPythonTest || matches(benchLockInputPaths) || fallback;
const web = full || workflowOrBuild || runtime || webChange || releasedAgent || fallback;
const modes = full || workflowOrBuild || runtime || modeChange || fallback;
const engineSmoke = full || workflowOrBuild || engineChange || fallback;
// (every run that isn't a pull request builds: a master push publishes its own build, a track/** push uses its
// same-run artifact without publishing, and a
// push whose run GitHub replaced by a newer one never ran, so a later push's own file list can miss an engine change;
// a dispatch and the schedule have no file list)
// (and a pull request into a track always builds: a track's pin lags its engine until the track's pull into master
// (scripts/pin-policy.mjs), so the published modules its pins name may not be its engine)
// (the CPython package's own Python, enginePythonOnlyPaths, is in no module: engine/py is its own crate, not one of
// the four builds (engine/web, engine/nd, engine/raster, engine/mp); the CI capacity ruling, Nov 22 2026, item 2)
// (and a pull request whose pins are pending, design/wasm-artifacts.md section 13: wasm/pins.json records another
// source than its merge's, as after an engine change merges and before master's pin commit, so the published modules
// aren't its engine.  CI_PATHS_PINS (current or pending) stands in for the checkout's state: the classifier's tests.)
const pinsPending = process.env.CI_PATHS_PINS ? process.env.CI_PATHS_PINS === "pending" : pinsStateOf(head) === "pending";
const wasmBuild = event !== "pull_request" || fallback || onTrack(runRefs(process.env)) || pinsPending ||
  files.some((file) => wasmBuildPaths.some((p) => p.test(file)) && !enginePythonOnlyPaths.some((p) => p.test(file)));
const engineCpython = full || workflowOrBuild || matches(cpythonPaths) || fallback;
const webkit = event === "merge_group" || event === "workflow_dispatch" || event === "schedule" ||
  (event === "pull_request" && (fullTier || matches(webkitPaths) || fallback));
// The limits census (test/limit_sites.py --check, also asserted by
// test/limits.test.ts) scans lib/, engine/ and src/.  Its own light job runs
// whenever they, its registry, baseline or tool change, even when the node
// suites are path-skipped: #155, an engine-only change, merged past the
// census with node-tests skipped and turned master red (fixed by #156).
// (test/ci-paths.test.ts checks that every file test/limit_sites.py scans,
// its WEB set included, selects this job, and the files the job reads)
const censusPaths = [
  /^engine\//, /^lib\//, /^src\//, /^web\/workspace\/sync-ledger\.ts$/, /^web\/notebook\/text-overlap\.ts$/, /^web\/stall-fetch\.js$/,
  /^test\/limit-sites(\.json$|\/)/, /^test\/limit-sites-baseline\.txt$/, /^test\/limit_sites\.py$/, /^test\/limits\.test\.ts$/, /^test\/limit-registry\.ts$/,
  // (the baseline sweep's files and tooling, which the census's check reads: plan-limit-sites-sweep-r3)
  /^test\/limit-sweep\//, /^test\/limit_sweep\.py$/, /^test\/limit_sweep_cases\.py$/,
  // (the unsafe boundary's check, C-2c-ii scope r4 section 1.3: every build input it scans, from the one
  // list scripts/unsafe-inventory.mjs uses too, and its inventory)
  ...BUILD_INPUT_PATHS, /^test\/unsafe-allow-inventory\.json$/,
  // (the rich-output sink census, OUT-ISO phase 1: every web source it scans, its registry, tool and suite)
  /^web\/.*\.(js|mjs|ts|mts|html)$/, /^test\/rich-sinks\.json$/, /^test\/rich_sinks\.py$/, /^scripts\/test-rich-sinks\.mjs$/,
  // (the temp-dir census: the web/ tests it scans (above), its tool and suite)
  /^scripts\/temp-dirs\.mjs$/, /^scripts\/test-temp-dirs\.mjs$/,
];
const census = full || workflowOrBuild || matches(censusPaths) || fallback;
// The unsafe boundary's compiler sweep (engine-unsafe-sweep, #234 r2): only inputs that can change what the
// engine compiles, or the sweep's own tooling and job (the hardening review: never the unknown-path fallback, never every
// script or workflow, which the cheap census covers).  Every file under engine/ (sources, manifests, the
// lockfile, build scripts and the data they may read), cargo configs and toolchain files anywhere.
const unsafeSweepPaths = [
  /^engine\//, /(^|\/)\.cargo\//, /(^|\/)rust-toolchain(\.toml)?$/,
  /^scripts\/unsafe-sweep\.sh$/, /^scripts\/unsafe-inventory\.mjs$/, /^scripts\/build-inputs\.mjs$/, /^scripts\/toml-json\.py$/, /^test\/unsafe-allow-inventory\.json$/,
  /^\.github\/workflows\/ci\.yml$/,
];
const unsafeSweep = full || matches(unsafeSweepPaths);
// The engine's full passes (node-tests and language-node on the engine built in this run, with the CLI and engine-wasm's
// smoke first; engine-modes: the mode suites again on it): every master or track/** integration push, a pull request whose changes rebuild the engine (wasm_build), and the
// long tier.  Another pull request's engine is byte-identical to the published pin its ordinary suites already ran on,
// so the pass would repeat them.  engine-wasm, which they need, still runs where it did (engine_smoke: the engine's
// changes, the full tier and a pull request touching the engine's runtime, src/runtime/); a pull request's passes only
// where it runs (the modules' fetcher sets wasm_build, but builds no engine engine-wasm would test).
const engineRuntime = full || matches([/^src\/runtime\//]);
const engineFull = event === "merge_group" || long || integrationPush || (event === "pull_request" && wasmBuild && (engineSmoke || engineRuntime));

// The web jobs by area (CI speed plan option 7): a pull request whose web changes are all inside one area's
// directories runs that area's suites, not every web job.  Anything else under web/ (web/index.html, the build, the
// worker, the shims, the runner, ...) is the core every page depends on: it runs them all, as do the full tier, a
// workflow or build change, the runtime (src/, lib/, the engine artifacts, ...) and an unknown path.  The runtime
// alone skips the export and lookalike jobs, which test the workspace's files, not what the engine computes.
// (the corpus's boards are the board page's documents (dist/board/examples/, web/examples/boards.ts); its Welcome and
// Sage notebooks are the notebook page's first visit, inlined by web/examples/welcome.ts, so they are the core)
const webAreas = {
  board: [/^web\/board\//, /^web\/graph\//, /^web\/board-[^/]+$/, /^examples\/board\//, /^packages\/sagebrush-board\//],
  shell: [/^web\/shell\//],
  workspace: [/^web\/workspace\//],
  // (a space in 3D, /space/: the viewer and its suites; its page loads nothing of the others')
  space: [/^web\/space\//],
  // (the engine and its suite: checks only, no browser group)
  "app-engine": [/^app\/engine\//, /^web\/test-app-engine\.mjs$/],
};
const webFiles = files.filter((file) => webPaths.some((pattern) => pattern.test(file)));
const inArea = (area) => webFiles.some((file) => webAreas[area].some((pattern) => pattern.test(file)));
const webCore = webFiles.some((file) => !Object.values(webAreas).some((patterns) => patterns.some((pattern) => pattern.test(file))));
const allWeb = full || workflowOrBuild || fallback || webCore;
const webRuntime = allWeb || runtime;
// (a source another area's group tests, beside its own area's: test-latex-page opens a .tex from the board's
// newLatexHere, #566)
const groupSources = { latex: [/^web\/board\/page\.ts$/] };
const testedBy = (group) => matches(groupSources[group]);
const webGroups = [
  ["notebook", webRuntime || suiteGroups.has("notebook")],
  // (the reactive notebook's suites, web/test-reactive*.mjs, about 11 min: their own group beside notebook's, selected as
  // notebook is, since Dec 25 2026: with them notebook's suites had grown from 14.5 to 23.7 min in two days)
  ["reactive", webRuntime || suiteGroups.has("reactive")],
  // (background loading's page test, about 2 min: its own group beside notebook's, selected as notebook is, so the
  // notebook group stays inside PR CI's 10 min (#862's run: notebook 632 s, 114 s of it this test))
  ["preload", webRuntime || suiteGroups.has("preload")],
  // (the LaTeX editor's page and agent tools, on a build with the editor on loopback hosts: web/latex/ is the core)
  ["latex", webRuntime || suiteGroups.has("latex") || testedBy("latex")],
  ["board-a", webRuntime || inArea("board") || suiteGroups.has("board-a")],
  ["board-b", webRuntime || inArea("board") || suiteGroups.has("board-b")],
  ["board-c", webRuntime || inArea("board") || suiteGroups.has("board-c")],
  // (board-unit also runs the export's measure and reminder units)
  ["board-unit", webRuntime || inArea("board") || inArea("workspace") || suiteGroups.has("board-unit")],
  ["terminal", webRuntime || inArea("shell") || suiteGroups.has("terminal")],
  ["remote-preview", webRuntime || suiteGroups.has("remote-preview")],
  ["space", webRuntime || inArea("space") || suiteGroups.has("space")],
].filter(([, selected]) => web && selected).map(([group]) => group);
// (the web-browser jobs: the selected groups packed into a few, the CI capacity ruling, Nov 22 2026, the org's 60
// concurrent jobs; 13 before, most of each its setup.  A job runs its groups in this order, every one even after one
// failed.  latex is alone: its build has the editor on loopback hosts.  terminal is last in its job: it rebuilds
// web/dist with the bash set.  notebook and remote-preview are apart since Nov 24 2026: notebook, remote-preview, space
// and terminal in one job took 21.5 min (10.1 + 7.6 + 0.5 + 3.3), the longest job of a merge_group run; split, notebook
// with space and remote-preview with terminal are about 11 each.  Since Dec 1 2026 six jobs (the throughput plan:
// the queue's wall time is its longest job).  Board's one job took 17.9 min of a merge_group run (median of 30; its
// groups board-a 3.2 with the bench 0.7, board-b 5.8, board-c 4.1, board-unit 1.2, preload 1.9), now two of about 8
// and 9; remote-terminal's 13.1 (remote-preview 8.7, terminal 3.7 with its two rebuilds) two of about 9 and 6, space
// before terminal; notebook, 10.0, alone, the longest.  Since Dec 25 2026 the reactive notebook's suites (11.1) are out
// of notebook's (23.7 with them, 12.6 without) and beside remote-preview, the shortest job (4.8 whole).  Every group is
// in exactly one job: test/ci-paths.test.ts)
export const WEB_BUCKETS = [
  ["board", ["board-a", "board-c"]],
  ["board-b", ["board-b", "board-unit", "preload"]],
  ["notebook", ["notebook"]],
  ["remote-preview", ["reactive", "remote-preview"]],
  ["terminal", ["space", "terminal"]],
  ["latex", ["latex"]],
];
const webMatrix = WEB_BUCKETS
  .map(([name, groups]) => ({ name, groups: groups.filter((g) => webGroups.includes(g)).join(" ") }))
  .filter((job) => job.groups);
// (web-runner: the runner, the workspace, the board frame and the notebook's merges)
const webRunner = web && (webRuntime || inArea("board") || inArea("workspace") || releasedAgent || suiteJobs.has("web-runner"));
const webWorkspace = web && (allWeb || inArea("workspace"));
const webExport = webWorkspace || (web && suiteJobs.has("web-export"));
const webLookalike = webWorkspace || (web && suiteJobs.has("web-lookalike"));
// The share dialog's browser suite (web-sync.3, about 8.5 min, in web-sync's client shard): in the full tier, but on a
// pull request only when it changes sharing (web/share/, web/share-client/, web/cloud/share/, the suites among them) or the
// account at the top right (web/workspace/account.ts, which reads the same first check as Share), or has the full-ci
// label; a master push, the schedule and a dispatch always run it (the test review's web-sync CI-time plan, Nov 9: PR CI <= 10 min)
const webShare = full && (event !== "pull_request" || labels.includes("full-ci") || matches([/^web\/share\//, /^web\/share-client\//, /^web\/cloud\/share\//, /^web\/workspace\/account\.ts$/]));

// The slow node tests (test/slow-tests.ts: skipped in place unless SAGEBRUSH_SLOW_TESTS=1; William, Nov 4, his pick
// of option B), and the GF(p) echelon admission's memory cases (test/ffmat-echelon-admission.test.ts): the long tier
// only (the test audit's option (a), decided Nov 17 2026).  Neither the full-ci label nor a change to what one of them
// tests turns them on for a pull request; their fixed pull-request samples run there.
const slowTests = long;
// (the value of SAGEBRUSH_SLOW_TESTS in node-tests: "1" every slow test; test/slow-tests.ts)
const slowScope = long ? "1" : "";

// The examples gallery: the full tier, a dispatch and a schedule run every example; a pull request the ones
// its changes select (the trigger table in scripts/examples-lib.mjs). (CI_EXAMPLES_ROOT: another corpus, for
// test/ci-paths.test.ts. fileURLToPath, not .pathname: a checkout path with a space read as an empty corpus)
const exampleCorpus = listExamples(process.env.CI_EXAMPLES_ROOT || fileURLToPath(new URL("../examples", import.meta.url)));
const exampleSelection = selectExamples(files, exampleCorpus, { all: full }).ids;
// (the sources of committed plots: a change to one keeps the notebook examples that draw a plot even under PR CI fast,
// below; a drawing changed on purpose needs its committed output refreshed, and two trains were the first to say so
// (#22932, #22877; the coordinator, Dec 23 2026))
export const PLOT_PATHS = [/^lib\/_graphics\.py$/, /^lib\/_matlab[^/]*\.py$/, /^lib\/matplotlib\//];
// (a notebook that can't be read counts as drawing one: it runs, and its run says what is wrong with it)
const drawsPlot = (e) => {
  if (e.kind !== "notebook") return false;
  try {
    return JSON.parse(readFileSync(`${e.dir}/main.ipynb`, "utf8")).cells.some((c) =>
      (c.outputs ?? []).some((o) => Object.keys(o.data ?? {}).some((k) => k.startsWith("image/"))));
  } catch { return true; }
};
const outputs = {
  full,
  docs_only: docsOnly,
  app_only: appOnly,
  optional_only: optionalOnly,
  node,
  web,
  modes,
  engine_smoke: engineSmoke || engineRuntime || engineFull,
  engine_full: engineFull,
  long,
  // (mpmath's suite: the core backend always; the Python backend, a rollback path, the long tier's)
  mpmath_backends: JSON.stringify(long ? ["sagebrush", "python"] : ["sagebrush"]),
  // (web-sync's shards: core and core-b, web-sync.1 and .6 (one shard until Dec 5 2026); lti and lti-b, the hosted LTI tool's suites, web-sync.8 and .9; my-files, its volumes on the hosted server, web-sync.15; hosted-sync, -site, -ui, -tiered
  // and -long, the hosted sync server, site and files Worker's, web-sync.10 to .14; hosted-portable, the portable
  // server's (web/cloud/ci-portable.sh); the share dialog's part 2, its
  // big listing and upload leaks, the long tier's)
  web_sync_shards: JSON.stringify(["core", "core-b", "client", "pwa", "lti", "lti-b", "my-files", "hosted-sync", "hosted-site", "hosted-ui", "hosted-tiered", "hosted-long", "hosted-portable", ...(long ? ["share-dialog-2"] : [])]),
  wasm_build: wasmBuild,
  engine_cpython: engineCpython,
  webkit,
  web_groups: JSON.stringify(webGroups),
  web_matrix: JSON.stringify(webMatrix),
  web_runner: webRunner,
  web_export: webExport,
  web_lookalike: webLookalike,
  web_share: webShare,
  census,
  unsafe_sweep: unsafeSweep,
  slow_tests: slowTests,
  slow_scope: slowScope,
  // (the size comparison's own inputs: never docs-only)
  // (a dispatch or a schedule has no file list: its gate always runs on the measurement, never docs-only)
  // (and an engine change, on master as on a track: its run builds the modules and size-totals measures that build, so
  // the engine's growth is counted by the change that makes it.  Before Dec 24 2026 a change to engine sources alone
  // skipped size-totals on master, and its train, with no totals to add up, was rebuilt each time master moved: #23336)
  size_inputs: event === "workflow_dispatch" || event === "schedule" || gateInputs(files).length > 0 || engineChange ||
    (onTrack(runRefs(process.env)) && files.some((file) => enginePaths.some((p) => p.test(file)))),
  files: files.length,
  // (the examples job: the ids it runs and its shard matrix, at most 64 examples a shard (SHARD_MAX); plan U7 section 2)
  examples_ids: JSON.stringify(exampleSelection),
  examples_matrix: JSON.stringify(Array.from({ length: shardCount(exampleSelection.length) }, (_, i) => i + 1)),
};
// A master push of the very commit the merge queue's run tested and passed (scripts/ci-queue-tested.mjs, which sets
// CI_QUEUE_TESTED in ci.yml's changes job): that run was the full tier on this exact commit, so no test runs again.
// Only what a push alone does still runs: the modules' build and their publication (wasm_build, which a push always
// sets), the size gate's docs-only record and the ci summary.  Every other selection is off, whatever it was (the CI
// capacity ruling's second cut, Nov 22 2026; test/ci-paths.test.ts checks each output).
const queueTested = event === "push" && ref === "refs/heads/master" && process.env.CI_QUEUE_TESTED === "true";
// And master's pin commit (scripts/wasm-pin-commit.mjs, design/wasm-artifacts.md section 13): a push to master whose
// only change is wasm/pins.json changes no source, so nothing is tested again either.  Its modules are still built,
// and since its pins now record its own source, the wasm-modules job fails unless the build equals them.
const pinCommitPush = event === "push" && ref === "refs/heads/master" && files.length === 1 && files[0] === "wasm/pins.json";
// And the pin's own merge queue group (scripts/wasm-pin-commit.mjs opens the pin as a pull request and queues it, so
// master moves only through the queue): a group whose whole diff from its target branch (targetFiles, renames as a
// deletion and an addition) is exactly wasm/pins.json changes no source either.  Its modules are still built and
// checked against the pins (wasm_build is on for every merge_group run), so a pin of this source with other bytes
// fails; one of another source is pending, and harmless (design/wasm-artifacts.md section 13).  Not its diff from
// base_sha alone: a pin group stacked on entries whose own groups failed would skip every suite, pass, and merge them
// all with it (a census failure reached master that way, Dec 2 2026); stacked, it runs the full tier like any group.
const pinOnly = (list) => list !== null && list.length === 1 && list[0] === "wasm/pins.json";
const pinGroup = event === "merge_group" && pinOnly(files) && pinOnly(targetFiles());
if (queueTested || pinCommitPush || pinGroup) {
  for (const key of ["full", "node", "web", "modes", "engine_smoke", "engine_full", "engine_cpython", "webkit", "web_runner", "web_export",
    "web_lookalike", "web_share", "census", "unsafe_sweep", "slow_tests", "size_inputs"]) outputs[key] = false;
  Object.assign(outputs, { web_groups: "[]", web_matrix: "[]", examples_ids: "[]", examples_matrix: "[]", slow_scope: "" });
}
outputs.queue_tested = queueTested;
outputs.pin_commit = pinCommitPush;
outputs.pin_group = pinGroup;
// The DEV deploy's gate: the cloud's deploy planner takes only a master commit whose own push run has these nine
// web-sync shards green (its REQUIRED_JOBS; the planner's test checks that the two lists agree).  So a master push runs
// them even where the rest of web-sync is off: a commit the merge queue tested, the pin commit, or one changing no web
// path.  Only these shards: every other selection stays as it was.  (A queue-tested head skipped all of web-sync, so the
// cutover's first plan found no commit to deploy, Dec 2 2026)
const DEPLOY_GATE_SHARDS = ["hosted-sync", "hosted-site", "hosted-ui", "hosted-tiered", "hosted-long", "hosted-portable", "lti", "lti-b", "my-files"];
outputs.deploy_gate = event === "push" && ref === "refs/heads/master" && !(outputs.web === true && outputs.full === true);
if (outputs.deploy_gate) outputs.web_sync_shards = JSON.stringify(DEPLOY_GATE_SHARDS);
// PR CI light (the checked-in switch .github/pr-ci-light, exactly "true", set by William while the merge queue is starved
// of runners; ci.yml's changes job passes its first line as CI_PR_LIGHT, a file so that a fork's pull request reads it
// too): a pull request runs only checks and the size gate (with its
// size-base), as an ordinary pull request does when checks runs, and the modules' build when it needs one; every other
// suite is left to its merge_group run, which is the full tier and gates the merge.  Never a queue group, a push, the
// schedule or a dispatch; and a pull request labelled full-ci still runs everything it selected.  (the coordinator's go,
// Nov 23 2026: 44 of 53 running jobs were pull requests', and the merge queue had none)
// Since batch merging (Dec 6 2026) there is no merge_group run behind a pull request, so light keeps three of its
// affected-only selections, the ones whose skips turned master red (the coordinator, Dec 7 2026): the examples its
// changes select (#5449: a src/ change broke a board example), its web-browser groups, and engine-cpython when its
// own paths changed (#5267: an engine/py/ test).  The rest stay off as before.
// And web-runner, web-export and web-lookalike, exactly as an ordinary pull request selects them (#6039, #6813): a
// suite of one of them (`ci: web-runner`, such as the Gradescope print test) runs only in that job, so a light pull
// request changing the suite, its sources or the build otherwise merged with no job running it.
// A pull request that touches a full-tier path (sync, sharing and security, the hosted service's keys and fleet, data
// loss, and the sources whose tests run only in the full tier) keeps its full tier under light, as a full-ci label
// does: those paths never merge untested, and with no merge queue behind a pull request nothing else runs them before
// master (the coordinator, Dec 7 2026, #5838's gap).  The LaTeX group's inputs are full-tier paths for its size caps,
// which light keeps in web-artifacts alone (latex_budget, #1702), so they don't count here.
const lightKeepsFull = fullTierPaths.filter((re) => !latexBudgetPaths.includes(re));
// (a train's pull request, a batch/* head, is never light: its run is the full path-selected set that gates the
// train's merge, the coordinator's decision of Dec 11 2026 below)
const prLight = event === "pull_request" && !trainPr && process.env.CI_PR_LIGHT === "true" && !labels.includes("full-ci") && !matches(lightKeepsFull);
// PR CI fast (the checked-in switch .github/pr-ci-fast, exactly "true"; ci.yml's changes job names the file in
// CI_PR_FAST_FILE, so the replays in test/ci-paths.test.ts, which don't, keep today's selection): an ordinary pull
// request runs only the gates (changes, census, records, checks, size-base and the size gate, the modules' build when
// its changes need one), some of node-tests' shards and the browser suites it changes itself (scripts/changed-suites.mjs),
// and nothing else, full-tier paths included; every change
// reaches master only inside a train (a batch/* pull request), whose run is the full path-selected set, and the hourly
// run on next is the whole suite.  A pull request labelled full-ci still runs everything it selected.  (The
// coordinator's decision, Dec 11 2026, under William's goal of 200 merges a day at under $100 a day: about 22 job-minutes
// a head instead of about 176)
const fastSwitch = switchOn(process.env.CI_PR_FAST_FILE);
// (into master only: a pull request into another base (track/r, say) merges on its own run, so it keeps today's
// selection; and a fast run reports its aggregate as ci-fast, never the required ci (ci.yml's ci job), so a fast pull
// request can't be merged into master by anything but a train: the security review's condition on #12183, Dec 11 2026)
// (what engine/py/test_audit.py checks Sage behaviour of: kept in engine-cpython even on a fast pull request)
const sageAuditPaths = [/^lib\/_sage/, /^lib\/sage_all\.py$/, /^engine\/py\/test_audit\.py$/];
// (the CPython package's own files, engine/py/: its Python, its Rust and its tests, which engine-cpython alone runs, a new
// test file's check that some list runs it included: kept on a fast pull request too, the coordinator, Dec 26 2026.  Not
// _sagelib/, the copies of lib/ that nearly every library change regenerates, and not the package's .md pages; a change
// elsewhere under engine/ meets the job in its train)
const packagePaths = [/^engine\/py\/(?!python\/sagebrush\/_sagelib\/)(?!.*\.md$)/];
const prFast = fastPull({ event, base: process.env.GITHUB_BASE_REF, headRef, labels, on: fastSwitch });
// (light and fast both keep the engine's Rust jobs when a Rust source, a crate manifest or the lock file changed, test-only
// changes included: they skip unaffected suites, they must not leave a Rust change uncompiled until its train; the
// coordinator, Dec 21 2026.  An ordinary pull request into master is light and fast at once, so it is decided once, here,
// before either clears its outputs)
const rustPaths = [/^engine\/.*\.rs$/, /^engine\/(?:.*\/)?Cargo\.toml$/, /^Cargo\.lock$/, /^engine\/Cargo\.lock$/];
const keepRust = outputs.engine_smoke === true && matches(rustPaths);
if (prLight) {
  const checksRan = outputs.node === true || outputs.web === true || outputs.size_inputs === true;
  for (const key of ["full", "node", "web", "modes", "engine_smoke", "engine_full", "engine_cpython", "webkit", "web_runner", "web_export",
    "web_lookalike", "web_share", "census", "unsafe_sweep", "slow_tests"]) outputs[key] = false;
  outputs.engine_cpython = matches(cpythonPaths);
  outputs.engine_smoke = keepRust;
  Object.assign(outputs, { web_runner: webRunner, web_export: webExport, web_lookalike: webLookalike, slow_scope: "" });
  // (checks and size-base run on size_inputs; where checks would have run, they still do, and the gate measures)
  outputs.size_inputs = checksRan;
}
if (prFast) {
  const checksRan = outputs.node === true || outputs.web === true || outputs.size_inputs === true;
  for (const key of ["full", "node", "web", "modes", "engine_smoke", "engine_full", "engine_cpython", "webkit", "web_runner", "web_export",
    "web_lookalike", "web_share", "census", "unsafe_sweep", "slow_tests"]) outputs[key] = false;
  Object.assign(outputs, { web_groups: "[]", web_matrix: "[]", examples_ids: "[]", examples_matrix: "[]", slow_scope: "" });
  // (but the notebooks that draw a plot, when a plotting source changed)
  if (matches(PLOT_PATHS)) {
    const ids = exampleCorpus.filter(drawsPlot).map((e) => e.id);
    outputs.examples_ids = JSON.stringify(ids);
    outputs.examples_matrix = JSON.stringify(Array.from({ length: shardCount(ids.length) }, (_, i) => i + 1));
  }
  // (but a Sage library change keeps engine-cpython: its test_audit.py pins Sage behaviour that only trains ran before,
  // and #6665 and #15515 each broke two trains that way; and so does a change to the package itself)
  outputs.engine_cpython = matches(sageAuditPaths) || matches(packagePaths);
  outputs.engine_smoke = keepRust;
  outputs.size_inputs = checksRan;
  // (and a pull request that changes a browser suite runs that file, of whatever job: the web-runner job does it, with
  // the changed suites in place of its own list, scripts/changed-suites.mjs.  A new suite's first run was a train's)
  outputs.web_runner = changedRuns(files, headers, suiteRoot).length > 0;
}
// (web-runner's shards: two, or one for a fast pull request's changed suites)
outputs.web_runner_shards = JSON.stringify(prFast ? ["1/1"] : ["1/2", "2/2"]);
// (the LaTeX group's caps, checked only in web-artifacts: a pull request changing the group's inputs keeps that job
// and web-artifacts-files, which has the other half of its suites since Dec 27 2026, light or not; elsewhere it follows the full tier, as before)
outputs.latex_budget = event === "pull_request" && !prFast && matches(latexBudgetPaths);
// node-tests on every pull request, whatever it changes and light or not (William, Dec 2 2026: node-tests and the former
// engine-node, now one job (#3290), were 72% of the failed merge groups in a week, each a pull request whose
// affected-only run had skipped them, e.g. #3307's deleted file another suite read; it runs on GitHub's runners, free
// for a public repository).  Elsewhere it follows node and engine_full as before.  A pull request that doesn't rebuild
// the engine runs it on the published pins, which are its engine byte for byte.
outputs.node_tests = outputs.node || outputs.engine_full || event === "pull_request";
// The Magma consistency gates (ci.yml magma-gates, the coordinator's ruling (b), Dec 20 2026): a pull request touching
// Magma's bindings or catalog runs catalog gate 2 (magma mode) and the docsearch index test, light, fast or not, so a
// missing entry fails on its own run instead of in a train (#21241, #21120, #20896).  Never a push, a group or the schedule.
export const MAGMA_GATE_PATHS = [/^lib\/_magma[^/]*\.py$/, /^src\/magma\.ts$/, /^catalog\/magma\//];
outputs.magma_gates = event === "pull_request" && files.some((f) => MAGMA_GATE_PATHS.some((re) => re.test(f)));
// The census job on every pull request too, light or not (the coordinator, Dec 3 2026): seconds, with no build, and it
// was 33 of 80 failed merge groups on Dec 2-3, each a failure its pull request could have shown (a web/ test the
// temp-dir census refused, an allowed unsafe item changed without its inventory) had light CI not skipped it.
if (event === "pull_request") outputs.census = true;
outputs.pr_light = prLight;
outputs.pr_fast = prFast;
// (node-tests' shards: all of them, or under PR CI fast FAST_SHARDS alone (unless the change touches R, below), still K of
// SHARDS by the packed weights, so a fast shard is the same files as that shard of a full run)
// A fast pull request touching R (Rill's modules, its recorded R outputs, the R conformance profile, Rill's tests and their data, src/rill.ts, the R gates or the R catalog) runs
// all of them: R's tests are spread over every shard by weight (the conf-r-001 module-hash test sat in shard 2), so a
// shard-1 run left a Rill module change green alone and red in every train it joined (#10798, #8234, Dec 13 2026).
export const RILL_SHARD_PATHS = [/^lib\/_rill\//, /^rill-tests\//, /^test\/conformance\/r\//, /^test\/(?:precompile-)?rill[^/]*$/,
  /^src\/rill\.ts$/, /^scripts\/rill-/, /^catalog\/rill\//];
const allShards = Array.from({ length: SHARDS }, (_, i) => i + 1);
outputs.node_tests_shards = JSON.stringify(prFast && !matches(RILL_SHARD_PATHS) ? FAST_SHARDS : allShards);
// (under PR CI fast without R, plus the shards holding the tests its paths can trip, test/node-test-paths.json: shard 1
// alone let #7659 and #11098 board trains untested against the shard-3 tests they broke (the queue's 17:30Z analysis,
// Dec 14 2026; the coordinator's ruling).  A mapping or weights file that can't be read selects every shard, never fewer)
// (and all of them in the run that the label reviews-complete starts: its reviews are done and a train is next)
const allReviewed = prFast && reviewed(labels, payload());
if (allReviewed) outputs.node_tests_shards = JSON.stringify(allShards);
else if (prFast && !matches(RILL_SHARD_PATHS)) {
  let extra;
  try { extra = pathShards(files); } catch { extra = allShards; }
  outputs.node_tests_shards = JSON.stringify([...new Set([...FAST_SHARDS, ...extra])].sort((a, b) => a - b));
}
// engine-clippy's own flag: engine-cpython's selection, but never under PR CI light (light keeps engine-cpython for
// its tests, #5267's lesson; clippy's lint passes stay with the master push, as before)
outputs.engine_clippy = outputs.engine_cpython === true && !prLight && !prFast;
// The browser cloud core (cloud-core/, a wasm32 crate outside engine/ and outside the pinned modules): ci.yml's
// cloud-core job runs its native tests (round trips against rustic_core), builds its .wasm and runs the interface
// checks on both cores.  A pull request changing the core, its wrapper, its interface or their tests runs it, light
// or fast too (a few minutes, and nothing else tests the real core); the full tier always; never a queue-tested head
// or a pin (sagebrush#14525).  scripts/install-engine-wasm.mjs is the build's shared helper (build-cloud-core.mjs imports
// installWasm and remappedRustflags from it), so a change to it rebuilds the core too
const cloudCorePaths = [/^cloud-core\//, /^scripts\/build-cloud-core\.mjs$/, /^scripts\/install-engine-wasm\.mjs$/,
  /^web\/workspace\/cloud-core[^/]*$/, /^web\/workspace\/test-cloud-core[^/]*$/];
outputs.cloud_core = !queueTested && !pinCommitPush && !pinGroup && (outputs.full === true || matches(cloudCorePaths));
// The desktop app's build in app.yml (its page, then Linux, macOS and Windows: about 27 job-minutes) under PR CI light:
// a light pull request builds it only when it changes the app itself (app/, the pins it bundles, app.yml); its merge
// group always builds it, on all three, and gates the merge.  Every other run builds it as before.  (CI job cuts, cut
// 4b, William Nov 24 2026: 344 of 383 job-minutes an hour of pull requests' app builds touched no app/ file)
// (and the self-test's in-page probe, web/workspace/persist-probe.ts: only the app's self-test runs it, so a change to it
//  is tested only by the app build)
const appBuildPaths = [/^app\//, /^wasm\/pins\.json$/, /^\.github\/workflows\/app\.yml$/, /^web\/workspace\/persist-probe\.ts$/];
// (and under PR CI fast too, app.yml's paths step naming the same switch file, but only where light would skip it: a pull
// request touching a full-tier path (lightKeepsFull: web/workspace/api.ts, say) keeps its desktop build under fast as it
// does under light, so its app-ci is never a green earned by skipping the build (Codex on #12183); a train's batch/* run
// and full-ci build it always)
const appSkip = prLight || (prFast && !matches(lightKeepsFull));
outputs.app_build = !appSkip || matches(appBuildPaths);
// (the gates every pull request keeps whatever it changes: the plan, the census, checks and the size gate)
// (always kept: the classifier, the gates every PR runs, and the required aggregate "ci" (Codex on #10082))
// (records and size-gate too: GitHub-run required checks by design, never skipped by a plan (the coordinator, Dec 11 2026))
export const SHADOW_ALWAYS = ["changes", "census", "records", "checks", "size-totals", "size-base", "size-gate", "ci"];
// (path -> the jobs its changes need; the first matching rule of each path counts; a path no rule matches is unmapped)
export const SHADOW_MAP = [
  { name: "matlab", re: /^lib\/_matlab/, jobs: ["language-node", "node-tests", "conformance"] },
  // (language-node too: its MATLAB tests run NumPy's and Sage's Python (Codex on #11957))
  { name: "numpy", re: /^lib\/numpy\//, jobs: ["language-node", "node-tests", "conformance"] },
  // (engine-cpython too: engine/py/test_audit.py asserts Sage behaviour of lib/_sage*.py, #6665 and #15515 broke trains)
  { name: "sage", re: /^lib\/_sage/, jobs: ["language-node", "node-tests", "conformance", "engine-cpython"] },
  // (a changed WebKit suite keeps the job that runs it (Codex on #10082))
  { name: "latex-webkit", re: /^web\/latex\/test-[^/]*webkit[^/]*$/, jobs: ["web-browser", "web-artifacts", "web-artifacts-files", "webkit"] },
  { name: "latex", re: /^(web\/latex|articles\/latex|bench\/latex)\//, jobs: ["web-browser", "web-artifacts", "web-artifacts-files"] },
];
export const SHADOW_JOBS = ["ci", "census", "records", "node-tests", "sprig", "language-node", "checks", "size-totals", "size-base", "size-gate", "web-sync", "web-export",
  "web-runner", "web-lookalike", "web-sync-ops", "web-runner-sync", "web-hosts", "web-artifacts", "web-artifacts-files", "web-artifacts-hosts", "interrupt-matrix", "webkit", "web-browser", "conformance", "modes",
  "mpmath-suite", "engine-rust", "engine-nd-neon", "cloud-core", "windows-smoke", "engine-unsafe-sweep", "wasm-modules", "engine-wasm", "engine-modes",
  "engine-native", "engine-cpython", "engine-clippy", "examples", "examples-census", "magma-gates"];
export function shadowPlan(ev, list) {
  if (ev !== "pull_request") return { mapped: false, why: `not a pull request (${ev})` };
  if (!Array.isArray(list) || list.length === 0) return { mapped: false, why: "no changed paths" };
  const run = new Set(SHADOW_ALWAYS), rules = new Set(), unmapped = [];
  for (const f of list) {
    const r = SHADOW_MAP.find((m) => m.re.test(f));
    if (!r) { unmapped.push(f); continue; }
    rules.add(r.name);
    for (const j of r.jobs) run.add(j);
  }
  // (an unmapped name is written to the step summary in a code span: anything but a path character becomes "?" (review on #10082))
  if (unmapped.length) return { mapped: false, why: "unmapped paths keep today's selection", unmapped: unmapped.slice(0, 5).map((f) => f.replace(/[^A-Za-z0-9._/@+-]/g, "?")), unmapped_count: unmapped.length, would_run: "all" };
  return { mapped: true, rules: [...rules].sort(), would_run: [...run].sort(), would_skip: SHADOW_JOBS.filter((j) => !run.has(j)) };
}

// The path-aware PR plan, in SHADOW only (William's merge-rate work order, Dec 10 2026: shadow today, live after the
// coordinator's go): for a pull request whose every changed path is mapped, the exact ci.yml jobs it would run; any
// unmapped path keeps today's selection (would_run "all"). Nothing above reads it: it is logged, and the changes job
// writes it next to what really ran, so the cost of each skip (a skipped job that failed) can be counted first.
const plan = shadowPlan(event, files);
outputs.shadow_plan = JSON.stringify(plan);
// The plan, live (path-aware CI (b), the coordinator, Dec 10 2026): with the checked-in switch .github/pr-ci-path-aware's
// first line exactly "true", a pull request whose every changed path is mapped skips the plan's would_skip jobs. Each
// job in ci.yml is "today's selection and not in plan_skip", so a plan only ever removes jobs, never adds one. Off (an
// empty plan_skip, today's selection exactly) without the switch, with the full-ci label, for any unmapped path, and
// for a pull request touching a full-tier path (those never merge untested, as under PR CI light).
// (",a,b,c,": comma-delimited with a comma at each end, so ci.yml's contains(plan_skip, ',NAME,') matches whole names only)
// (the builds other jobs consume, wasm-modules and engine-wasm, are never skipped by a plan: they run only on their own
//  selection, and a kept job may read their output, e.g. bench/latex/ selects the modules' build for web-browser)
// (nor the jobs ci-paths already selects per file, finer than any area rule: examples and examples-census (the
//  examples a change selects, examples_ids), web-browser (its groups, web_groups) and webkit (webkitPaths): each runs
//  exactly when today's selection finds a test that imports a changed file (Codex on #11957: a lib/numpy/ change's
//  53 examples and browser notebook group, a lib/_sage_padic change's WebKit worker test))
export const PLAN_NEVER_SKIP = ["wasm-modules", "engine-wasm", "examples", "examples-census", "web-browser", "webkit"];
// (a full-tier run (full=true: a full-tier path, the full-ci label, ...) gets no plan at all (Codex on #11957))
// (chosen: the jobs a fast pull request was given by what it changes or by its label: its changed suites', all the shards')
export function planSkip(ev, p, env, lbls, fullTier, chosen = []) {
  if (ev !== "pull_request" || env.CI_PATH_AWARE !== "true" || lbls.includes("full-ci") || fullTier || !p.mapped) return "";
  const skip = p.would_skip.filter((j) => !PLAN_NEVER_SKIP.includes(j) && !chosen.includes(j));
  return skip.length ? `,${skip.join(",")},` : "";
}
outputs.plan_skip = planSkip(event, plan, process.env, labels, outputs.full === true || matches(lightKeepsFull),
  [...(prFast && outputs.web_runner ? ["web-runner"] : []), ...(allReviewed ? ["node-tests"] : [])]);
// engine-native under full-ci (the coordinator's ruling (d), Dec 14 2026): a pull request labelled full-ci ran the
// native addon's whole CI (three legs, GitHub's runners only: not on the runner list, #7784/#7917) whatever it changed,
// and with 124 full-ci pull requests that crowded master's own GitHub-runner jobs out for an hour.  Native and wasm differ
// only in the engine build, so a full-ci pull request skips engine-native unless it changes the addon or anything the job
// builds from or reads.  Fail-safe: every changed path must be on NATIVE_FREE and none on NATIVE_INPUTS; an unknown
// path, an empty list or any error keeps it.  Trains (batch/*), master pushes, merge groups and every other event keep it.
// (lib/ is native-free: it runs the same on either engine, and the same full-ci run tests it on wasm in node-tests and
//  language-node; the corpora's goldens themselves are inputs.  But lib/sagebrush/ is an input: its engine_info() is the
//  backend check native-ci.sh runs before the corpora.  Codex round 1 on #15549: app/, packages/, scripts/ and
//  .github/ hold the job's own execution and build paths (the desktop addon's loader and session processes, the npm
//  launcher the gateway test runs, the wasm-modules action, wasm-artifact.mjs, the registry, ci-cpus.sh, build-id.mjs),
//  so none of them is native-free; of web/, the worker bundle the job builds (web/build.ts -> sagebrush-worker.js) is
//  an input, derived below from web/worker.ts's relative imports, never listed by hand.)
export const NATIVE_INPUTS = [
  /^engine\//, /(^|\/)\.cargo\//, /(^|\/)rust-toolchain(\.toml)?$/, /^\.node-version$/,
  /^scripts\//, /^\.github\//, /^app\//, /^packages\//, /^lib\/sagebrush\//, /^build\//,
  /^src\//, /^web\/build\.ts$/, /^web\/worker\.ts$/, /^web\/shims\//, /^package\.json$/, /^pnpm-lock\.yaml$/, /^pnpm-workspace\.yaml$/, /^tsconfig[^/]*\.json$/,
  /^(sage-tests|magma-tests|matlab-tests|conformance)\//, /^test\/(doctest|doctest-coverage|doctest-oracle|doctest-oracle-cases|local-gateway|native-select)\./,
];
export const NATIVE_FREE = [
  /^lib\//, /^web\//, /^test\//, /^design\//, /^docs?\//, /\.md$/, /^examples\//, /^numpy-tests\//, /^scipy-tests\//, /^optional\//,
  /^catalog\//, /^bench\//, /^articles\//, /^ci\//, /^site\//,
];
// (the worker bundle's inputs: the closure of web/worker.ts's relative imports, through any directory, (import/export ... from, bare import,
//  dynamic import of a literal), each resolved as written or with .ts, .tsx, .js, .mjs, or /index.*.  Any file that
//  can't be read or resolved throws, and the caller then keeps engine-native: fail-safe)
export function workerInputs(root = ROOT) {
  // (seeded with web/shims/ too: web/build.ts's node-shims plugin redirects fs, vm, path, os, crypto and unames.gen
  //  there, which no relative import shows (Codex round 2 on #15549); web/shims/ is an input wholesale above, and its own
  //  imports are followed here)
  const shimDir = join(root, "web", "shims");
  const seen = new Set(), todo = ["web/worker.ts", ...(existsSync(shimDir) ? readdirSync(shimDir).filter((f) => /\.(ts|js|mjs)$/.test(f)).map((f) => `web/shims/${f}`) : [])];
  const exts = ["", ".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.js"];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    const text = readFileSync(join(root, f), "utf8");
    for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
      const base = posix.normalize(posix.join(posix.dirname(f), m[1]));
      // (followed through src/ and the rest of the tree too: src/board-*.ts and src/latex-cli.ts import web/ files back;
      //  build/ is generated (absent on a fresh checkout, never in a diff, and an input above); outside the tree, a bug)
      if (base.startsWith("build/")) continue;
      if (base.startsWith("../") || base === "..") throw new Error(`worker import ${m[1]} in ${f} leaves the tree`);
      const hit = exts.map((e) => base + e).find((c) => existsSync(join(root, c)) && statSync(join(root, c)).isFile());
      if (!hit) throw new Error(`worker import ${m[1]} in ${f} doesn't resolve`);
      todo.push(hit);
    }
  }
  return seen;
}
export function nativeSkip(ev, lbls, train, changed) {
  if (ev !== "pull_request" || train || !lbls.includes("full-ci") || !changed.length) return false;
  const worker = changed.some((f) => f.startsWith("web/")) ? workerInputs() : new Set();
  return changed.every((f) => !NATIVE_INPUTS.some((re) => re.test(f)) && !worker.has(f) && NATIVE_FREE.some((re) => re.test(f)));
}
try {
  if (nativeSkip(event, labels, trainPr, files)) outputs.plan_skip = (outputs.plan_skip || ",") + "engine-native,";
} catch { /* (fail-safe: engine-native stays) */ }
for (const [key, value] of Object.entries(outputs)) console.log(`${key}=${value}`);
console.error(`ci paths (${event}, ${files.length} files): ${JSON.stringify(outputs)}`);
