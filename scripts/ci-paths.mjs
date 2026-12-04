#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gateInputs } from "./size-measure.mjs";
import { headers } from "./web-tests.mjs";
import { BUILD_INPUT_PATHS } from "./build-inputs.mjs";
import { listExamples, select as selectExamples, shardCount } from "./examples-lib.mjs";
import { onTrack, runRefs } from "./pin-policy.mjs";
import { ROOT, sourceOf } from "./wasm-modules.mjs";

const event = process.env.GITHUB_EVENT_NAME ?? "local";
const ref = process.env.GITHUB_REF ?? "";
const head = process.env.GITHUB_SHA || "HEAD";

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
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
    // (a stacked entry's base_sha is the entry ahead of it, not the target branch: classify from where the whole stack
    // leaves the target (its merge-base with origin/<base_ref>), so this run tests every entry it may merge.  With
    // "only merge non-failing" off, a passing later run merges the entries ahead of it, so it must have run what each
    // of them selects (Codex on #3313).  The checkout's fetch-depth: 0 brings origin/<base_ref>; without it, fail)
    const target = String(ev.merge_group.base_ref ?? "").replace(/^refs\/heads\//, "");
    if (!/^[A-Za-z0-9._/-]+$/.test(target)) throw new Error("merge_group needs its base_ref");
    const tip = git("rev-parse", "--verify", "--quiet", `refs/remotes/origin/${target}^{commit}`);
    const stackBase = git("merge-base", tip, groupHead);
    git("merge-base", "--is-ancestor", stackBase, base);
    // (and every entry's own changes, not only the stack's net diff: a later entry reverting an earlier one's runtime
    // change nets to nothing, yet the earlier entry lands with it, untested on its own (Codex on #3313))
    const net = git("diff", "--name-only", "--no-renames", stackBase, groupHead).split("\n").filter(Boolean);
    const each = git("log", "--format=", "--name-only", "--no-renames", `${stackBase}..${groupHead}`).split("\n").filter(Boolean);
    return [...new Set([...net, ...each])];
  }
  if (event === "pull_request") {
    const base = `origin/${process.env.GITHUB_BASE_REF}`;
    const mergeBase = git("merge-base", base, head);
    return git("diff", "--name-only", "--no-renames", `${mergeBase}...${head}`).split("\n").filter(Boolean);
  }
  if (event === "push") {
    const before = process.env.GITHUB_EVENT_BEFORE ?? "";
    if (/^[0]+$/.test(before) || !before) {
      return git("show", "--pretty=", "--name-only", "--no-renames", head).split("\n").filter(Boolean);
    }
    // A rebased/force-pushed branch can name an unreachable old SHA in
    // `before`.  Compare the whole branch with master rather than failing or
    // accidentally certifying a partial path set.
    if (!hasCommit(before)) {
      const mergeBase = git("merge-base", "origin/master", head);
      return git("diff", "--name-only", "--no-renames", `${mergeBase}...${head}`).split("\n").filter(Boolean);
    }
    return git("diff", "--name-only", "--no-renames", before, head).split("\n").filter(Boolean);
  }
  return git("show", "--pretty=", "--name-only", "--no-renames", head).split("\n").filter(Boolean);
}

// (tests replay a file list through the classifier: one path a line)
// The pins' state at `rev` in this checkout ("pending" when anything can't be read: then the run builds)
function pinsStateOf(rev) {
  try {
    const at = execFileSync("git", ["-C", ROOT, "show", `${rev}:wasm/pins.json`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const recorded = JSON.parse(at).source ?? null;
    const source = sourceOf(ROOT, rev);
    return recorded !== null && source !== null && recorded === source ? "current" : "pending";
  } catch {
    return "pending";
  }
}
const files = process.env.CI_PATHS_FILES
  ? readFileSync(process.env.CI_PATHS_FILES, "utf8").split("\n").filter(Boolean)
  : changedFiles();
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
  /^web\/workspace\/(?:agent-ui|agent-pair|agent-made-tex|pair-link|notebook-edit|notebook-form|agent-grant|agent-schema|verbs|verbs-page|branch-rules|git-branch|view-state|entry-url|image-store)\.ts$/, /^src\/modes\.ts$/,
  /^web\/code\/(?:langs|url)\.ts$/,
  // (and the highlighting chunk's highlighter, the notebook's)
  /^web\/notebook\/highlight\.js$/,
  // (and what makes those bundles from them, which no metafile lists: the build and its helpers and the dependencies;
  // @sagebrush's ruling, Nov 4. Not .github/workflows/ci.yml, which pins bun and node but changes in about one pull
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
  /^web\/share\//, /^web\/share-client\//, /^web\/csp(?:-policy)?\.m?ts$/, /^web\/safe-html\.ts$/,
  // (the account at the top right, which reads the share dialog's first check: the share dialog's suite, below)
  /^web\/workspace\/account\.ts$/,
  // (the hosted service's sharing, remotes, log mirror, LTI tool, support Worker, sync server, site and files Worker, fund ledger,
  // MS-RSL: their suites run only in web-sync's full-tier shards; and the mirror's format, which its Worker validates
  // uploads with)
  /^web\/cloud\/share\//, /^web\/cloud\/remote\//, /^web\/cloud\/mirror\//, /^web\/cloud\/lti\//, /^web\/cloud\/support\//,
  /^web\/cloud\/(?:sync|files|site|fund|portable|deploy|auto-dev)\//, /^web\/cloud\/ci-portable\.sh$/,
  // (the signer origin's keys Worker and the fleet's routes: the signer gate's rows, web-sync.1, run only in the full tier)
  /^web\/cloud\/(?:keys|fleet)\//,
  /^web\/workspace\/agent-chat\/mirror-format\.ts$/,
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
  // (a document's checkpoints, the client's side (BH-0b-2): sync, whose suite runs only in web-sync.1)
  /^web\/workspace\/checkpoint(?:-types)?\.ts$/,
  // (the LaTeX group's inputs and its measure: latexBudgetPaths, below)
  ...latexBudgetPaths,
];
// A changed suite runs on its own pull request (#565: web/sw.js and test-sw-read-stall.mjs, `ci: web-sync.2`, ran
// neither): its `// ci:` header names its job, read as scripts/web-tests.mjs reads it, from the checkout (or
// CI_PATHS_ROOT, for the tests).  A suite of a job only the full tier runs selects the full tier; a web-browser
// suite selects its group, and a web-runner, export or lookalike suite its job.  (a deleted suite runs nowhere)
const fullOnlyJobs = ["web-sync", "web-sync-ops", "web-runner-sync", "web-artifacts"];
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
const suiteJobs = new Set(suiteTargets.map((target) => target.split(/[./]/)[0]));
const suiteGroups = new Set(suiteTargets.filter((target) => target.startsWith("web-browser/")).map((target) => target.slice("web-browser/".length).split(".")[0]));
const labels = (process.env.CI_PR_LABELS ?? "").split(",").map((label) => label.trim());
// The merge queue runs affected-only (William's decision, Dec 1 2026): a merge_group run classifies
// its group's whole diff from the queue's base_sha (changedFiles) exactly as a pull request's changes are, so a group
// of several entries runs the union of what each selects.  Its payload carries no labels: scripts/ci-queue-labels.mjs
// reads the queued pull requests' and sets CI_QUEUE_FULL_CI, "false" only when every one was read and none has
// full-ci.  Anything else (unset, "true", a failed or partial lookup) is the full tier.  And a group changing what CI
// itself is, how the bundles are built or the runtime every page and suite loads (queueAllPaths) runs everything.
const queue = event === "merge_group";
const classified = event === "pull_request" || queue;
const queueFullCi = queue && process.env.CI_QUEUE_FULL_CI !== "false";
const queueAllPaths = [
  /^\.github\//, /^scripts\/ci-[^/]+$/, /^scripts\/build-[^/]+\.mjs$/, /^scripts\/web-tests\.mjs$/,
  /^package\.json$/, /^pnpm-lock\.yaml$/, /^tsconfig(?:\.[^/]*)?\.json$/, /^web\/build(?:-[^/]+)?\.(?:ts|mts|mjs)$/,
  /^src\/runtime\//, /^web\/worker\.ts$/, /^web\/shims\//, /^web\/runner\//, /^web\/lib-[^/]+$/,
];
// (and a job's own driver: a file under scripts/, sage-tests/, magma-tests/ or matlab-tests/ that a ci.yml step runs,
// read from the workflow, comment lines left out.  The path rules select jobs by what they test, not by the script that
// runs them, so a group changing only scripts/native-ci.sh skipped engine-native: Codex on #3313.  Spelled from the root
// or through ./, ../ (a step in engine/ reaching the root's scripts/) or the workspace variable: Codex again)
const ciDriver = (() => {
  if (!queue) return false;
  const steps = readFileSync(join(suiteRoot, ".github/workflows/ci.yml"), "utf8").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  const drivers = new Set([...steps.matchAll(/(?:^|[\s"'=(])(?:\.\.?\/|\$GITHUB_WORKSPACE\/|\$\{GITHUB_WORKSPACE\}\/|\$\{\{ *github\.workspace *\}\}\/)*((?:scripts|sage-tests|magma-tests|matlab-tests)\/[A-Za-z0-9_./-]+\.(?:sh|mjs|cjs|js|py|ts))\b/g)].map((m) => m[1]));
  return files.some((file) => drivers.has(file));
})();
// (everything, in a group: full-ci, unread labels, or a change to CI, the build, the runtime every page loads or a
// job's driver: the old merge_group set, the modules' build, the engine's full passes and the share dialog's suite
// included)
const queueEverything = queue && (queueFullCi || matches(queueAllPaths) || ciDriver);
const fullTier = classified &&
  (labels.includes("full-ci") || queueEverything || matches(fullTierPaths) || fullOnlyJobs.some((job) => suiteJobs.has(job)));
const integrationPush = event === "push" &&
  (ref === "refs/heads/master" || ref.startsWith("refs/heads/track/"));
// (a merge group: its own classification, fullTier above; the nightly schedule, a dispatch and an integration push
// stay full, and the schedule is the queue's backstop: ci.yml's nightly-report opens an issue when it fails)
const full = event === "workflow_dispatch" || event === "schedule" || integrationPush || fullTier;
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
  /^scripts\/build-engine\.mjs$/, /^scripts\/build-nd\.mjs$/, /^scripts\/build-raster\.mjs$/, /^scripts\/build-mp\.mjs$/, /^scripts\/build-skltree\.mjs$/,
];
// What the modules' bytes, their pins and their handling depend on (design/wasm-artifacts.md section 4): a change
// here builds the five modules once (the wasm-modules job), and every job that reads wasm/ installs that run's
// artifact instead of fetching the published modules, whose pins this change may not have published yet.
const wasmBuildPaths = [
  ...enginePaths,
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
  // (the page's own modules that test_pairing.py's remote tests run under bun: the page tunnel's end-to-end case
  // (web/notebook/test-pair-runner.mjs) and the terminal page (engine/py/remote_terminal_page.mjs), and what they import)
  /^web\/notebook\/(?:pair-tunnel|remote-client|remote-kernel|remote-terminal)\.js$/, /^web\/notebook\/test-pair-runner\.mjs$/,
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
const node = full || workflowOrBuild || runtime || webChange || matches(numericCorpusPaths) || checksPythonTest || fallback;
const web = full || workflowOrBuild || runtime || webChange || fallback;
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
// (the pin's own merge queue group, pinGroup below, still builds: its check is that build against the pins)
const pinGroupFiles = queue && files.length === 1 && files[0] === "wasm/pins.json";
// (a queue group with full-ci, or whose labels weren't read, runs everything as every group did before: the modules'
// build and the engine's full passes too, queueFullCi)
const wasmBuild = !classified || queueEverything || pinGroupFiles || fallback || onTrack(runRefs(process.env)) || pinsPending ||
  files.some((file) => wasmBuildPaths.some((p) => p.test(file)) && !enginePythonOnlyPaths.some((p) => p.test(file)));
const engineCpython = full || workflowOrBuild || matches(cpythonPaths) || fallback;
const webkit = event === "workflow_dispatch" || event === "schedule" ||
  (classified && (fullTier || matches(webkitPaths) || fallback));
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
// engine compiles, or the sweep's own tooling and job (daybreak2: never the unknown-path fallback, never every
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
const engineFull = long || integrationPush || queueEverything || (classified && wasmBuild && (engineSmoke || engineRuntime));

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
// before terminal; notebook, 10.0, alone, the longest.  Every group is in exactly one job: test/ci-paths.test.ts)
export const WEB_BUCKETS = [
  ["board", ["board-a", "board-c"]],
  ["board-b", ["board-b", "board-unit", "preload"]],
  ["notebook", ["notebook"]],
  ["remote-preview", ["remote-preview"]],
  ["terminal", ["space", "terminal"]],
  ["latex", ["latex"]],
];
const webMatrix = WEB_BUCKETS
  .map(([name, groups]) => ({ name, groups: groups.filter((g) => webGroups.includes(g)).join(" ") }))
  .filter((job) => job.groups);
// (web-runner: the runner, the workspace, the board frame and the notebook's merges)
const webRunner = web && (webRuntime || inArea("board") || inArea("workspace") || suiteJobs.has("web-runner"));
const webWorkspace = web && (allWeb || inArea("workspace"));
const webExport = webWorkspace || (web && suiteJobs.has("web-export"));
const webLookalike = webWorkspace || (web && suiteJobs.has("web-lookalike"));
// The share dialog's browser suite (web-sync.3, about 8.5 min, in web-sync's client shard): in the full tier, but on a
// pull request only when it changes sharing (web/share/, web/share-client/, web/cloud/share/, the suites among them) or the
// account at the top right (web/workspace/account.ts, which reads the same first check as Share), or has the full-ci
// label; a master push, the schedule and a dispatch always run it (grader's web-sync CI-time plan, Nov 9: PR CI <= 10 min)
const webShare = full && (!classified || labels.includes("full-ci") || queueEverything || matches([/^web\/share\//, /^web\/share-client\//, /^web\/cloud\/share\//, /^web\/workspace\/account\.ts$/]));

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
const exampleSelection = selectExamples(files, listExamples(process.env.CI_EXAMPLES_ROOT || fileURLToPath(new URL("../examples", import.meta.url))), { all: full }).ids;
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
  // (web-sync's shards: lti and lti-b, the hosted LTI tool's suites, web-sync.8 and .9; hosted-sync, -site, -ui and
  // -tiered, the hosted sync server, site and files Worker's, web-sync.10 to .13; hosted-portable, the portable
  // server's (web/cloud/ci-portable.sh); the share dialog's part 2, its
  // big listing and upload leaks, the long tier's)
  web_sync_shards: JSON.stringify(["core", "client", "pwa", "lti", "lti-b", "hosted-sync", "hosted-site", "hosted-ui", "hosted-tiered", "hosted-portable", ...(long ? ["share-dialog-2"] : [])]),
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
  // (on a track the engine ships as built, not as pinned (scripts/pin-policy.mjs), so an engine source moves the
  // measured bytes there and is a gate input too)
  size_inputs: event === "workflow_dispatch" || event === "schedule" || gateInputs(files).length > 0 ||
    (onTrack(runRefs(process.env)) && files.some((file) => enginePaths.some((p) => p.test(file)))),
  files: files.length,
  // (the examples job: the ids it runs and its shard matrix, at most 64 examples a shard (SHARD_MAX); plan U7 section 2)
  examples_ids: JSON.stringify(exampleSelection),
  examples_matrix: JSON.stringify(Array.from({ length: shardCount(exampleSelection.length) }, (_, i) => i + 1)),
};
// A master push of the very commit the merge queue's run tested and passed (scripts/ci-queue-tested.mjs, which sets
// CI_QUEUE_TESTED in ci.yml's changes job): that run tested this exact commit, every suite its group's changes select
// (affected-only since Dec 1 2026; the nightly schedule runs everything), so no test runs again.
// Only what a push alone does still runs: the modules' build and their publication (wasm_build, which a push always
// sets), the size gate's docs-only record and the ci summary.  Every other selection is off, whatever it was (the CI
// capacity ruling's second cut, Nov 22 2026; test/ci-paths.test.ts checks each output).
const queueTested = event === "push" && ref === "refs/heads/master" && process.env.CI_QUEUE_TESTED === "true";
// And master's pin commit (scripts/wasm-pin-commit.mjs, design/wasm-artifacts.md section 13): a push to master whose
// only change is wasm/pins.json changes no source, so nothing is tested again either.  Its modules are still built,
// and since its pins now record its own source, the wasm-modules job fails unless the build equals them.
const pinCommitPush = event === "push" && ref === "refs/heads/master" && files.length === 1 && files[0] === "wasm/pins.json";
// And the pin's own merge queue group (scripts/wasm-pin-commit.mjs opens the pin as a pull request and queues it, so
// master moves only through the queue): a group whose whole diff from the queue's own base_sha (changedFiles, renames
// as a deletion and an addition) is exactly wasm/pins.json changes no source either.  Its modules are still built and
// checked against the pins (wasm_build stays on for this group, pinGroupFiles), so a pin of this source with other bytes
// fails; one of another source is pending, and harmless (design/wasm-artifacts.md section 13).
const pinGroup = pinGroupFiles;
if (queueTested || pinCommitPush || pinGroup) {
  for (const key of ["full", "node", "web", "modes", "engine_smoke", "engine_full", "engine_cpython", "webkit", "web_runner", "web_export",
    "web_lookalike", "web_share", "census", "unsafe_sweep", "slow_tests", "size_inputs"]) outputs[key] = false;
  Object.assign(outputs, { web_groups: "[]", web_matrix: "[]", examples_ids: "[]", examples_matrix: "[]", slow_scope: "" });
}
outputs.queue_tested = queueTested;
outputs.pin_commit = pinCommitPush;
outputs.pin_group = pinGroup;
// The DEV deploy's gate: the cloud's deploy planner takes only a master commit whose own push run has these seven
// web-sync shards green (its REQUIRED_JOBS; the planner's test checks that the two lists agree).  So a master push runs
// them even where the rest of web-sync is off: a commit the merge queue tested, the pin commit, or one changing no web
// path.  Only these shards: every other selection stays as it was.  (A queue-tested head skipped all of web-sync, so the
// cutover's first plan found no commit to deploy, Dec 2 2026)
const DEPLOY_GATE_SHARDS = ["hosted-sync", "hosted-site", "hosted-ui", "hosted-tiered", "hosted-portable", "lti", "lti-b"];
outputs.deploy_gate = event === "push" && ref === "refs/heads/master" && !(outputs.web === true && outputs.full === true);
if (outputs.deploy_gate) outputs.web_sync_shards = JSON.stringify(DEPLOY_GATE_SHARDS);
// PR CI light (the checked-in switch .github/pr-ci-light, exactly "true", set by William while the merge queue is starved
// of runners; ci.yml's changes job passes its first line as CI_PR_LIGHT, a file so that a fork's pull request reads it
// too): a pull request runs only checks and the size gate (with its
// size-base), as an ordinary pull request does when checks runs, and the modules' build when it needs one; every other
// suite is left to its merge_group run, which is the full tier and gates the merge.  Never a queue group, a push, the
// schedule or a dispatch; and a pull request labelled full-ci still runs everything it selected.  (@sagebrush's go,
// Nov 23 2026: 44 of 53 running jobs were pull requests', and the merge queue had none)
const prLight = event === "pull_request" && process.env.CI_PR_LIGHT === "true" && !labels.includes("full-ci");
if (prLight) {
  const checksRan = outputs.node === true || outputs.web === true || outputs.size_inputs === true;
  for (const key of ["full", "node", "web", "modes", "engine_smoke", "engine_full", "engine_cpython", "webkit", "web_runner", "web_export",
    "web_lookalike", "web_share", "census", "unsafe_sweep", "slow_tests"]) outputs[key] = false;
  Object.assign(outputs, { web_groups: "[]", web_matrix: "[]", examples_ids: "[]", examples_matrix: "[]", slow_scope: "" });
  // (checks and size-base run on size_inputs; where checks would have run, they still do, and the gate measures)
  outputs.size_inputs = checksRan;
}
// (the LaTeX group's caps, checked only in web-artifacts: a pull request changing the group's inputs keeps that job,
// light or not; elsewhere it follows the full tier, as before)
outputs.latex_budget = classified && matches(latexBudgetPaths);
// node-tests on every pull request, whatever it changes and light or not (William, Dec 2 2026: node-tests and the former
// engine-node, now one job (#3290), were 72% of the failed merge groups in a week, each a pull request whose
// affected-only run had skipped them, e.g. #3307's deleted file another suite read; it runs on GitHub's runners, free
// for a public repository).  Elsewhere it follows node and engine_full as before.  A pull request that doesn't rebuild
// the engine runs it on the published pins, which are its engine byte for byte.  A merge queue group runs it too, as it
// runs whatever its pull requests ran, but the pin's own group, which follows node and engine_full as before.
outputs.node_tests = outputs.node || outputs.engine_full || event === "pull_request" || (queue && !pinGroup);
outputs.pr_light = prLight;
// The desktop app's build in app.yml (its page, then Linux, macOS and Windows: about 27 job-minutes) under PR CI light:
// a light pull request builds it only when it changes the app itself (app/, the pins it bundles, app.yml); its merge
// group always builds it, on all three, and gates the merge.  Every other run builds it as before.  (CI job cuts, cut
// 4b, William Nov 24 2026: 344 of 383 job-minutes an hour of pull requests' app builds touched no app/ file)
// (and the self-test's in-page probe, web/workspace/persist-probe.ts: only the app's self-test runs it, so a change to it
//  is tested only by the app build)
const appBuildPaths = [/^app\//, /^wasm\/pins\.json$/, /^\.github\/workflows\/app\.yml$/, /^web\/workspace\/persist-probe\.ts$/];
outputs.app_build = !prLight || matches(appBuildPaths);
for (const [key, value] of Object.entries(outputs)) console.log(`${key}=${value}`);
console.error(`ci paths (${event}, ${files.length} files): ${JSON.stringify(outputs)}`);
