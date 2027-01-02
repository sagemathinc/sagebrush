import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { prSample, SLOW, sampleSkip, slowSkip } from "./slow-tests";

// scripts/ci-paths.mjs, replayed on file lists (CI_PATHS_FILES): which suites
// a pull request's changes select.
const script = join(__dirname, "..", "..", "scripts", "ci-paths.mjs");
// (the refs of the run these tests are in never reach the script: a pull request into a track/* branch would make
// every replay build the modules, scripts/pin-policy.mjs)
for (const name of ["GITHUB_BASE_REF", "GITHUB_HEAD_REF", "GITHUB_REF_NAME"]) delete process.env[name];
const dir = mkdtempSync(join(tmpdir(), "ci-paths-"));

function classify(files: string[], labels = "", env: Record<string, string> = {}): Record<string, string> {
  const list = join(dir, "files.txt");
  writeFileSync(list, files.join("\n") + "\n");
  const r = spawnSync(process.execPath, [script], {
    encoding: "utf8",
    env: { ...process.env, CI_PATHS_FILES: list, GITHUB_EVENT_NAME: "pull_request", GITHUB_REF: "refs/pull/1/merge", CI_PR_LABELS: labels, CI_PATHS_PINS: "current", ...env },
  });
  assert.equal(r.status, 0, r.stderr);
  return Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("=") as [string, string]));
}

const suites = (o: Record<string, string>) => ({ node: o.node, web: o.web, modes: o.modes, engine_smoke: o.engine_smoke, docs_only: o.docs_only });
// (the DEV deploy's gate: the web-sync shards the cloud's deploy planner requires green on a master push, its REQUIRED_JOBS)
const DEPLOY_GATE_SHARDS = ["hosted-sync", "hosted-site", "hosted-ui", "hosted-tiered", "hosted-long", "hosted-portable", "lti", "lti-b", "my-files"];

// PR #46 (92fed5d2...1cdb39ce): Rust, the rebuilt engine artifacts and two
// fixture directories; before this change it ran no node or web suite
const pr46 = [
  "cdn/sagebrush-engine.mjs",
  "engine/classgroup/src/api.rs",
  "engine/galois/src/lib.rs",
  "engine/hmf/src/defnew.rs",
  "engine/hmf/src/fpoly.rs",
  "engine/hmf/src/gpoly.rs",
  "engine/hmf/src/newspace.rs",
  "engine/hmf/tests/factor_refusal.rs",
  "engine/modsym/src/orbits.rs",
  "engine/mpoly/src/factor.rs",
  "engine/poly/Cargo.toml",
  "engine/poly/src/budget.rs",
  "engine/poly/src/lib.rs",
  "engine/poly/src/lll.rs",
  "engine/poly/src/nf.rs",
  "engine/poly/src/tests.rs",
  "engine/poly/src/vanhoeij.rs",
  "engine/poly/tests/interrupt.rs",
  "engine/sym/src/qpoly.rs",
  "engine/sym/src/ratint.rs",
  "engine/sym/src/rewrite.rs",
  "engine/web/src/lib.rs",
  "magma-tests/test_factor_lattice.m",
  "magma-tests/test_factor_lattice.out",
  "sage-tests/test_factor_lattice.out",
  "sage-tests/test_factor_lattice.sage",
  "wasm/sagebrush-engine.wasm"
];

test("committed engine artifacts select the runtime suites", () => {
  assert.deepEqual(suites(classify(["wasm/sagebrush-engine.wasm"])), { node: "true", web: "true", modes: "true", engine_smoke: "true", docs_only: "false" });
  assert.deepEqual(suites(classify(["cdn/sagebrush-engine.mjs"])), { node: "true", web: "true", modes: "true", engine_smoke: "false", docs_only: "false" });
  assert.deepEqual(suites(classify(["lib/_sage_ffmat.py", "wasm/sagebrush-engine.wasm"])), { node: "true", web: "true", modes: "true", engine_smoke: "true", docs_only: "false" });
  assert.equal(pr46.length, 27);
  assert.deepEqual(suites(classify(pr46)), { node: "true", web: "true", modes: "true", engine_smoke: "true", docs_only: "false" });
});

test("Rust-only engine changes and prose stay narrow", () => {
  assert.deepEqual(suites(classify(["engine/poly/src/lib.rs"])), { node: "false", web: "false", modes: "false", engine_smoke: "true", docs_only: "false" });
  assert.deepEqual(suites(classify(["design/notes.md", "README.md"])), { node: "false", web: "false", modes: "false", engine_smoke: "false", docs_only: "true" });
});

// (the CI capacity ruling, Nov 22 2026, item 2: prose no code reads is docs-only, and the site's articles and blog are
// web's, not the unknown-path fallback that ran the engine's jobs too)
const prose = ["DEVELOPMENT.md", "DOCTESTS.md", "NUMPY.md", "PLAN.md", "PLOTTING.md", "PRODUCT.md", "SECURITY-MODEL.md"];
test("prose no code reads is docs-only: the other top-level pages, docs/'s pages, the friction notes", () => {
  const docs = { node: "false", web: "false", modes: "false", engine_smoke: "false", docs_only: "true" };
  for (const f of [...prose, "docs/agent-readable-code.md", "notes/friction/2026-11-19-cli-markov.md", "notes/friction/x/evidence.json", "notes/friction/x/a.tar.gz"])
    assert.deepEqual(suites(classify([f])), docs, f);
  assert.deepEqual(suites(classify(["SECURITY-MODEL.md", "notes/friction/x/REPORT.md", "design/a.md"])), docs);
  assert.equal(classify(["notes/friction/x.md"]).wasm_build, "false");
  // (unless the pins are pending: they record another source than the merge's, so the published modules aren't its
  // engine, and the run builds them: design/wasm-artifacts.md section 13)
  assert.equal(classify(["notes/friction/x.md"], "", { CI_PATHS_PINS: "pending" }).wasm_build, "true");
  // (and what code reads is not: NOTICE.md (the notices' and imports' scripts, the packages), docs/schemas/
  // (lib/sagebrush/records.py, test/records.test.ts), a file under docs/ that isn't a page, a new top-level page)
  for (const f of ["NOTICE.md", "docs/schemas/record.json", "docs/schemas/a.md", "docs/x.json", "NEW.md"])
    assert.equal(classify([f]).docs_only, "false", f);
  assert.equal(classify(["docs/schemas/record.json"]).node, "true");
  // (prose beside code is code's)
  assert.equal(classify(["PLAN.md", "src/emit.ts"]).docs_only, "false");
  assert.equal(classify(["PLAN.md", "src/emit.ts"]).node, "true");
});

test("prose classified docs-only is read by no code: no tracked file names one as a path", () => {
  const root = join(__dirname, "..", "..");
  // The public-text baseline lists prose paths as hygiene debt, not as build or runtime inputs.
  const grep = (pattern: string) => {
    const r = spawnSync("git", ["grep", "-nIE", pattern, "--", ":!design/", ":!notes/", ":!docs/*.md", ":!*.md", ":!test/ci-paths.test.ts", ":!scripts/public-text-allowlist.json"], { cwd: root, encoding: "utf8" });
    assert.ok(r.status === 0 || r.status === 1, r.stderr);
    return r.stdout.trim();
  };
  // (a page's name as a string, as reading it would need: `join(root, "PLAN.md")`, `"../NUMPY.md"`)
  const names = prose.map((f) => f.replace(".", "\\.")).join("|");
  assert.equal(grep(`["'\`/](${names})["'\`]`), "", "a top-level page named as a path");
  // (docs/'s pages by name; the folder itself only as web/docs/, the site's, whose build reads its own)
  const pages = spawnSync("git", ["ls-files", "docs/*.md"], { cwd: root, encoding: "utf8" }).stdout.split("\n").filter((f) => /^docs\/[^/]+\.md$/.test(f));
  assert.ok(pages.length > 0);
  assert.equal(grep(`(${pages.map((f) => f.replace(/[.]/g, "\\.")).join("|")})`), "", "a docs/ page named as a path");
  // (the notes: by their folder, or the repository's notes/ joined)
  assert.equal(grep(`["'\`](\\.\\./)*notes/friction|join\\((root|ROOT|repo|repoRoot)[^)]*["'\`]notes["'\`]`), "", "the notes named as a path");
  // (the control: NOTICE.md, which scripts read, is found)
  assert.notEqual(grep(`["'\`/]NOTICE\\.md["'\`]`), "");
});

test("the site's articles and blog are web's core: the web jobs and checks, not the engine's", () => {
  for (const f of ["articles/architecture/index.md", "articles/groebner/a.board.json", "blog/sagebrush.md", "blog/sagebrush.png"]) {
    const o = classify([f]);
    assert.deepEqual(suites(o), { node: "true", web: "true", modes: "false", engine_smoke: "false", docs_only: "false" }, f);
    assert.deepEqual([o.wasm_build, o.engine_full, o.engine_cpython, o.unsafe_sweep], ["false", "false", "false", "false"], f);
    assert.deepEqual(JSON.parse(o.web_groups).length, 11, f);
  }
});

test("an unknown path triggers the fast suite even beside known ones", () => {
  assert.deepEqual(suites(classify(["engine/poly/src/lib.rs", "somewhere/new.txt"])), { node: "true", web: "true", modes: "true", engine_smoke: "true", docs_only: "false" });
  assert.deepEqual(suites(classify(["design/notes.md", "somewhere/new.txt"])), { node: "true", web: "true", modes: "true", engine_smoke: "true", docs_only: "false" });
});

test("optional packages alone select no default suite; with a core change they do", () => {
  const none = { node: "false", web: "false", modes: "false", engine_smoke: "false", docs_only: "false" };
  assert.deepEqual(suites(classify(["optional/hello/py/hello/__init__.py", "optional/hello/sagebrush.json"])), none);
  assert.equal(classify(["optional/pandas/py/pandas/frame.py"]).optional_only, "true");
  assert.deepEqual(suites(classify([".github/workflows/optional.yml"])), none);
  // (the shared tooling is a script like any other, and a core change beside a package's runs the suites)
  assert.equal(suites(classify(["scripts/optional-packages.mjs"])).node, "true");
  assert.equal(suites(classify(["optional/hello/sagebrush.json", "src/pkgset.ts"])).node, "true");
});

test("NumPy and SciPy corpus changes select the Node conformance suite", () => {
  for (const f of ["numpy-tests/expected-pass.json", "scipy-tests/test_special.py"]) {
    assert.deepEqual(suites(classify([f])), { node: "true", web: "false", modes: "false", engine_smoke: "false", docs_only: "false" });
  }
});

test("the size comparison's own inputs are never docs-only", () => {
  for (const f of [".github/workflows/optional.yml", "scripts/size-measure.mjs", "heap-budget.json", "core-api-surface.json", "pnpm-lock.yaml"]) {
    assert.equal(classify([f]).size_inputs, "true", f);
  }
  assert.equal(classify(["design/board.md", "README.md"]).size_inputs, "false");
  // (a change to optional.yml alone selects no suite, but the checks job runs for it)
  assert.equal(classify([".github/workflows/optional.yml"]).node, "false");
});

test("the CPython package's own Python selects engine-cpython, not the engine's Rust jobs (#862's 624 s engine-rust)", () => {
  const o = (files: string[]) => { const r = classify(files); return { engine_smoke: r.engine_smoke, engine_cpython: r.engine_cpython, node: r.node }; };
  // (its sources and its tests: engine-cpython only, and no fallback)
  for (const f of ["engine/py/python/sagebrush/cli.py", "engine/py/python/sagebrush/remote/fd.py", "engine/py/test_remote_fd.py"])
    assert.deepEqual(o([f]), { engine_smoke: "false", engine_cpython: "true", node: "false" }, f);
  // (those beside web notebook files, as in #862)
  const pr862 = ["engine/py/python/sagebrush/remote/fd.py", "engine/py/python/sagebrush/cli.py", "engine/py/test_remote_fd.py",
    "web/notebook/remote-terminal-view.ts", "web/notebook/test-host-terminal-view.mjs", "web/test-remote-host-page.mjs"];
  assert.equal(classify(pr862).engine_smoke, "false");
  assert.equal(classify(pr862).engine_cpython, "true");
  // (anything the engine compiles still selects them, alone or beside the package's Python)
  for (const f of ["engine/py/src/lib.rs", "engine/py/Cargo.toml", "engine/hmf/src/definite.rs", "engine/hmf/build.rs", "Cargo.lock", "Cargo.toml"])
    assert.equal(classify([f]).engine_smoke, "true", f);
  assert.equal(classify(["engine/py/python/sagebrush/cli.py", "engine/py/src/lib.rs"]).engine_smoke, "true");
  // (a Python file elsewhere under engine/ is not the package's: still the engine's)
  assert.equal(classify(["engine/modsym/examples/gen.py"]).engine_smoke, "true");
  // (and the full tier still runs everything)
  assert.equal(classify(["engine/py/python/sagebrush/cli.py"], "full-ci").engine_smoke, "true");
  // (no module is built from it, and the CLI the examples run doesn't run it: no modules' build, no examples; the CI
  // capacity ruling, Nov 22 2026, item 2.  Its pyo3 crate's Rust, engine/py/src/, still builds them)
  for (const f of ["engine/py/python/sagebrush/mcp_server.py", "engine/py/test_mcp.py"]) {
    const r = classify([f]);
    assert.deepEqual([r.wasm_build, r.examples_matrix], ["false", "[]"], f);
  }
  assert.equal(classify(["engine/py/src/lib.rs"]).wasm_build, "true");
  assert.notEqual(classify(["engine/py/src/lib.rs"]).examples_matrix, "[]");
  assert.equal(classify(["engine/py/python/sagebrush/cli.py"], "full-ci").examples_matrix === "[]", false);
});

test("Python tests invoked by checks select node, derived from this checkout's workflow", () => {
  const root = mkdtempSync(join(dir, "python-checks-"));
  mkdirSync(join(root, ".github", "workflows"), { recursive: true });
  const workflow = join(root, ".github", "workflows", "ci.yml");
  writeFileSync(workflow, `jobs:
  checks:
    steps:
      - run: |
          node dist/src/cli.js engine/py/test_matrix_checks.py
          python3 engine/py/test_other_checks.py
          timeout 600 node dist/src/cli.js engine/py/test_a.py
          uv run python engine/py/test_b.py
          node dist/src/cli.js \\
            engine/py/test_continued.py
          # node dist/src/cli.js engine/py/test_commented.py
          echo engine/py/test_mentioned.py
          printf '%s' engine/py/test_printed.py
  engine-cpython:
    steps:
      - run: python3 engine/py/test_remote_fd.py
`);
  const env = { CI_PATHS_ROOT: root };
  for (const path of ["engine/py/test_matrix_checks.py", "engine/py/test_other_checks.py", "engine/py/test_a.py", "engine/py/test_b.py", "engine/py/test_continued.py"]) {
    const result = classify([path], "", env);
    assert.equal(result.node, "true", path);
    assert.equal(result.engine_cpython, "true", path);
    assert.equal(result.engine_smoke, "false", path);
    assert.equal(result.web, "false", path);
  }
  for (const path of ["engine/py/test_remote_fd.py", "engine/py/test_commented.py", "engine/py/test_mentioned.py", "engine/py/test_printed.py", "engine/py/test_matrix_checks.py.bak"])
    assert.equal(classify([path], "", env).node, "false", path);
  // A new command needs no matching classifier edit or hard-coded filename.
  writeFileSync(workflow, `jobs:\n  checks:\n    steps:\n      - run: node dist/src/cli.js engine/py/test_future.py\n  other:\n    steps: []\n`);
  assert.equal(classify(["engine/py/test_future.py"], "", env).node, "true");
  assert.equal(classify(["engine/py/test_matrix_checks.py"], "", env).node, "false");
});

test("an engine crate's manifest selects checks, where scripts/test-bench-lockfiles.mjs resolves the benchmark locks (#6496)", () => {
  // (the benchmark crates depend on engine crates by path: a new dependency in engine/arith/Cargo.toml makes
  // bench/core/native/Cargo.lock stale, and checks runs on node, web or size_inputs; light keeps it where node is on)
  for (const f of ["engine/arith/Cargo.toml", "engine/py/Cargo.toml", "engine/Cargo.toml", "bench/core/native/Cargo.toml", "bench/bigint/Cargo.lock", "bench/Cargo.lock"]) {
    assert.equal(classify([f]).node, "true", f);
    assert.equal(classify([f], "", { CI_PR_LIGHT: "true" }).size_inputs, "true", `${f} (light)`);
  }
  // (an engine source or the engine's own lock changes no benchmark lock: as before)
  for (const f of ["engine/arith/src/lib.rs", "engine/Cargo.lock", "engine/arith/Cargo.toml.orig"]) assert.equal(classify([f]).node, "false", f);
});

test("engine-cpython runs on pull requests that touch the CPython package's inputs (#113 -> #132)", () => {
  const cp = (files: string[]) => classify(files).engine_cpython;
  for (const f of ["lib/_sage_nf.py", "engine/py/test_audit.py", "engine/classgroup/src/proof.rs", "engine/py/python/sagebrush/nf.py", "sage-tests/test_numberfield.sage", "test/limit-sites/lib/_sage_nf.py.json", "test/limit-sites.json", "scripts/sync-python-package.sh", "scripts/docs-index-lines.mjs", "engine/Cargo.lock", ".github/workflows/ci.yml", "somewhere/new.txt"])
    assert.equal(cp([f]), "true", f);
  // every other file the job runs or its tests read, each of which is a
  // known path that would otherwise select false (#133's review: the correctness review
  // CORR-PR133-1, the hardening review CI-PATH-PR133-1, TEST-PR133-1): the job's setup
  // script, test_workspace_tools.py's schema and normPath, test_audit.py's
  // modsym fixture, and a root Cargo manifest (none today; the rule is
  // tested here, since engine/Cargo.lock is engine/'s)
  // the page's modules the remote tests run under bun (remote_test_signer.mjs's
  // reference)
  for (const f of ["web/notebook/remote-client.js", "src/wave-policy.ts"])
    assert.equal(cp([f]), "true", f);
  // bench/core's tests (test_expected_inputs.py against the engine wheel, test_runner.py) run in this job
  for (const f of ["bench/core/run.py", "bench/core/expected_inputs.py", "bench/core/drivers/sagebrush_case.py", "bench/core/items.json"])
    assert.equal(cp([f]), "true", f);
  for (const f of ["scripts/ci-cpus.sh", "scripts/clippy/clippy-summary.py", "scripts/clippy/fixtures/expected.tsv", "web/workspace/schema.json", "web/workspace/paths.ts", "engine/modsym/examples/sage/eisenstein_new_dims.jsonl", "Cargo.lock", "Cargo.toml"])
    assert.equal(cp([f]), "true", f);
  for (const f of ["web/board/test-merge.mjs", "web/workspace/browser.ts", "scripts/build-cli.mjs", "design/notes.md", "README.md", "app/src/main.ts", "src/runtime/progress.ts", "test/progress.test.ts", "wasm/sagebrush-engine.wasm", "cdn/sagebrush-engine.mjs"])
    assert.equal(cp([f]), "false", f);
  // the full tier always runs it
  const list = join(dir, "files.txt");
  writeFileSync(list, "README.md\n");
  const r = spawnSync(process.execPath, [script], { encoding: "utf8", env: { ...process.env, CI_PATHS_FILES: list, GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/x" } });
  assert.match(r.stdout, /^engine_cpython=true$/m);
});

// The released agent's recorded package is read by web/workspace/test-agent-release.mjs, in web-runner: a change to only
// it runs that job, with no browser group; the other fixtures there don't.
test("the released agent's package selects web-runner and no browser group", () => {
  for (const f of ["engine/py/fixtures/sagebrush-agent.json", "engine/py/fixtures/sagebrush-agent-0.9.0.tgz"]) {
    const r = classify([f]);
    assert.deepEqual([r.full, r.web, r.web_runner, r.web_matrix], ["false", "true", "true", "[]"], f);
  }
  const other = classify(["engine/py/fixtures/sage_colors.json"]);
  assert.deepEqual([other.web, other.web_runner], ["false", "false"]);
});

// (plan-size-gate-dispatch-range r2): a dispatch or a schedule has no file list, yet its growth gate always
// runs on the measurement: size_inputs is true, so the gate can never take its docs-only exit there
test("a dispatch and a schedule always select the growth gate's inputs (size_inputs)", () => {
  const dir = mkdtempSync(join(tmpdir(), "ci-paths-size-"));
  const list = join(dir, "files.txt");
  writeFileSync(list, "README.md\n");
  for (const event of ["workflow_dispatch", "schedule"]) {
    const r = spawnSync(process.execPath, [script], { encoding: "utf8", env: { ...process.env, CI_PATHS_FILES: list, GITHUB_EVENT_NAME: event, GITHUB_REF: "refs/heads/x" } });
    assert.match(r.stdout, /^size_inputs=true$/m, event);
  }
  assert.equal(classify(["README.md"]).size_inputs, "false");
});

// (the repositories the tests below build are git's defaults whatever the user's own ~/.gitconfig or /etc/gitconfig
// says: core.quotePath=false changed diff's line output, and commit.gpgsign=true or a global hooks path can fail a
// commit, #5945.  Every inherited GIT_* variable goes too: the command-scoped settings of a `git -c ...` alias or of
// GIT_CONFIG_COUNT/KEY_n/VALUE_n, a hook's GIT_DIR or GIT_INDEX_FILE, a template directory.  Only the setup's git runs
// without them; the script under test keeps the caller's configuration, below)
const fixtureGitEnv = (base: NodeJS.ProcessEnv) => ({
  ...Object.fromEntries(Object.entries(base).filter(([k]) => !k.startsWith("GIT_"))),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
});
const gitEnv = fixtureGitEnv(process.env);
// (the script under test, run in a fixture repository, keeps the caller's configuration but not the variables that
// name another repository: a shell alias or hook run in a worktree exports GIT_DIR, and the script then read that one)
const repoLocal = new Set(["GIT_DIR", "GIT_WORK_TREE", "GIT_IMPLICIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_GRAFT_FILE", "GIT_NO_REPLACE_OBJECTS", "GIT_REPLACE_REF_BASE", "GIT_PREFIX", "GIT_SHALLOW_FILE"]);
const scriptEnvOf = (base: NodeJS.ProcessEnv) => Object.fromEntries(Object.entries(base).filter(([k]) => !repoLocal.has(k)));
const scriptEnv = scriptEnvOf(process.env);

test("the fixtures' git ignores the caller's git configuration: file, command-scoped (-c) and GIT_CONFIG_COUNT", () => {
  const dir = mkdtempSync(join(tmpdir(), "ci-paths-gitenv-"));
  const global = join(dir, "global.gitconfig");
  writeFileSync(global, "[core]\n\tquotePath = false\n[commit]\n\tgpgsign = true\n[gpg]\n\tprogram = /nonexistent-gpg\n");
  const repo = join(dir, "repo");
  mkdirSync(repo);
  const hostile = {
    ...process.env, GIT_CONFIG_GLOBAL: global,
    GIT_CONFIG_PARAMETERS: "'commit.gpgsign'='true' 'gpg.program'='/nonexistent-gpg'",
    GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "core.quotePath", GIT_CONFIG_VALUE_0: "false",
    GIT_CONFIG_KEY_1: "commit.gpgsign", GIT_CONFIG_VALUE_1: "true",
  };
  const g = (env: NodeJS.ProcessEnv, ...args: string[]) =>
    spawnSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8", env });
  assert.equal(g(fixtureGitEnv(hostile), "init", "-q").status, 0);
  writeFileSync(join(repo, "caf\u00e9.txt"), "a\n");
  assert.equal(g(fixtureGitEnv(hostile), "add", "-A").status, 0);
  // (the hostile environment itself can't commit: the check below is not vacuous.  The probe runs no hooks, from an
  // empty hooks directory: a caller's pre-commit hook could stage a file of its own before the signer fails)
  const noHooks = join(dir, "no-hooks");
  mkdirSync(noHooks);
  assert.notEqual(g(hostile, "-c", `core.hooksPath=${noHooks}`, "commit", "-q", "-m", "one").status, 0);
  const r = g(fixtureGitEnv(hostile), "commit", "-q", "-m", "one");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(g(fixtureGitEnv(hostile), "ls-files").stdout.trim(), '"caf\\303\\251.txt"');
  // (the script's own runs keep that configuration, but not a GIT_DIR or index naming another repository)
  const kept = scriptEnvOf({ ...hostile, GIT_DIR: join(dir, "elsewhere"), GIT_INDEX_FILE: join(dir, "index"), GIT_PREFIX: "" });
  assert.deepEqual(["GIT_DIR", "GIT_INDEX_FILE", "GIT_PREFIX"].filter((k) => k in kept), []);
  assert.deepEqual([kept.GIT_CONFIG_GLOBAL, kept.GIT_CONFIG_PARAMETERS, kept.GIT_CONFIG_KEY_1], [global, hostile.GIT_CONFIG_PARAMETERS, "commit.gpgsign"]);
});

// CORR-PR133-2 (the correctness review): with git's rename detection, diff --name-only names
// only a rename's destination, so a file moved out of a selecting path
// selected nothing.  A real repository: engine/py/needed.py moved to
// web/needed.py, classified from git itself (a push event).
test("a rename is classified by both of its names, from a real git history", () => {
  const repo = mkdtempSync(join(tmpdir(), "ci-paths-git-"));
  const git = (...a: string[]) => {
    const r = spawnSync("git", a, { cwd: repo, encoding: "utf8", env: { ...gitEnv, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  git("init", "-q");
  mkdirSync(join(repo, "engine", "py"), { recursive: true });
  mkdirSync(join(repo, "web"));
  writeFileSync(join(repo, "engine", "py", "needed.py"), "x = 1\n".repeat(50));
  writeFileSync(join(repo, "web", "page.ts"), "export const a = 1;\n".repeat(50));
  git("add", "-A");
  git("commit", "-q", "-m", "one");
  const before = git("rev-parse", "HEAD");
  const classifyGit = () => {
    const r = spawnSync(process.execPath, [script], { cwd: repo, encoding: "utf8", env: { ...scriptEnv, CI_PATHS_FILES: "", GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/x", GITHUB_SHA: git("rev-parse", "HEAD"), GITHUB_EVENT_BEFORE: before } });
    assert.equal(r.status, 0, r.stderr);
    return Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("=") as [string, string]));
  };
  git("mv", "engine/py/needed.py", "web/needed.py");
  git("commit", "-q", "-m", "two");
  // (git itself sees a rename here)
  assert.match(git("diff", "--name-status", "-M", before, "HEAD"), /^R\d+\s+engine\/py\/needed\.py\s+web\/needed\.py$/m);
  let o = classifyGit();
  assert.equal(o.files, "2");
  assert.equal(o.engine_cpython, "true");
  // a rename within web/ selects no CPython run (both names are web's)
  git("reset", "-q", "--hard", before);
  git("mv", "web/page.ts", "web/page2.ts");
  git("commit", "-q", "-m", "three");
  o = classifyGit();
  assert.equal(o.files, "2");
  assert.equal(o.engine_cpython, "false");
});


// The WebKit job (plan-kedlaya-webkit-ci r4): its conservative inputs on a
// pull request (the correctness review's classes: the compiler, capacity and limits, an
// arithmetic dependency and anything Kedlaya imports, the build and its
// dependency inputs, the test and its helpers, the classifier and the
// workflow), a path outside every known one (the fallback), never a master
// push, and always the nightly schedule and a dispatch, which have no file list.
test("the WebKit job: its inputs on pull requests, never master pushes, always nightly and dispatch", () => {
  const wk = (files: string[]) => classify(files).webkit;
  for (const f of ["src/compile.ts", "web/latex/editor.ts", "web/latex/style.ts", "web/latex/test-latex-webkit-wrap.mjs", "src/runtime/object.ts", "src/runtime/js-engine.ts", "lib/_sage_padic_lseries.py", "lib/_capacity.py", "lib/_limits.py", "lib/fractions.py", "lib/sage_all.py", "lib/sagebrush/progress.py", "lib/json/__init__.py", "wasm/sagebrush-engine.wasm", "web/worker.ts", "web/build.ts", "web/lib-lazy.ts", "web/lib-chunks.mts", "web/runner/index.html", "web/test-kedlaya-worker.mjs", "web/test-port.mjs", "test/kedlaya.test.ts", "scripts/build-cli.mjs", "scripts/sandbox-env.mjs", "scripts/ci-paths.mjs", "package.json", "pnpm-lock.yaml", "tsconfig.json", ".github/workflows/ci.yml", "web/shell/panel.ts", "web/shell/panel.css", "web/shell/test-panel-pages-copy.mjs", "an/unknown/path.txt"])
    assert.equal(wk([f]), "true", f);
  for (const f of ["README.md", "web/latex/test-latex-page.mjs", "design/runner.md", "web/board/test-merge.mjs", "web/shell/panel-render.ts", "web/shell/test-panel-page.mjs", "engine/classgroup/src/api.rs", "app/src/main.ts", "sage-tests/test_numberfield.sage", ".github/workflows/optional.yml"])
    assert.equal(wk([f]), "false", f);
  const run = (event: string, ref: string, files: string) => {
    const list = join(dir, "files.txt");
    writeFileSync(list, files);
    const r = spawnSync(process.execPath, [script], { encoding: "utf8", env: { ...process.env, CI_PATHS_FILES: list, GITHUB_EVENT_NAME: event, GITHUB_REF: ref, CI_PATHS_PINS: "current" } });
    assert.equal(r.status, 0, r.stderr);
    return /^webkit=(\w+)$/m.exec(r.stdout)?.[1];
  };
  assert.equal(run("push", "refs/heads/master", "lib/_sage_padic_lseries.py\n"), "false");
  assert.equal(run("schedule", "refs/heads/master", ""), "true");
  assert.equal(run("workflow_dispatch", "refs/heads/master", ""), "true");
});

test("the engine's full passes: master and track pushes, a pull request that rebuilds the engine, and the long tier; not another pull request, a label or a plain dispatch", () => {
  // (a pull request whose changes rebuild the engine (wasm_build): its fresh engine may differ from the published pin)
  for (const f of ["engine/poly/src/lib.rs", "wasm/pins.json", "Cargo.lock", "scripts/build-mp.mjs", ".github/actions/wasm-modules/action.yml", ".github/workflows/ci.yml"]) {
    const o = classify([f]);
    assert.equal(o.wasm_build, "true", f);
    assert.equal(o.engine_full, "true", f);
    assert.equal(o.engine_smoke, "true", f);
  }
  // (the engine's runtime: engine-wasm's smoke test still, but its fresh engine is the pin's bytes: no full pass)
  for (const f of ["src/runtime/ops.ts", "src/runtime/object.ts"]) {
    const o = classify([f]);
    assert.equal(o.engine_full, "false", f);
    assert.equal(o.engine_smoke, "true", f);
  }
  for (const f of ["src/compile.ts", "web/x.ts", "lib/fractions.py", "README.md", "web/sync/doc.ts"])
    assert.equal(classify([f]).engine_full, "false", f);
  // (wasm_build without engine-wasm, which the passes need: the modules' fetcher)
  for (const f of ["scripts/wasm-fetch.mjs"]) {
    const o = classify([f]);
    assert.deepEqual([o.wasm_build, o.engine_smoke, o.engine_full], ["true", "false", "false"], f);
  }
  // (and neither: the CPython package's own Python, in no module (the CI capacity ruling, Nov 22 2026, item 2))
  for (const f of ["engine/py/python/sagebrush/cli.py", "engine/py/test_mcp.py"]) {
    const o = classify([f]);
    assert.deepEqual([o.wasm_build, o.engine_smoke, o.engine_full], ["false", "false", "false"], f);
  }
  // (the full-ci label: the full tier, not the engine's passes)
  const labelled = classify(["lib/_matlab.py"], "full-ci");
  assert.equal(labelled.full, "true");
  assert.equal(labelled.engine_full, "false");
  const run = (event: string, ref: string, files: string, env: Record<string, string> = {}) => {
    const list = join(dir, "files.txt");
    writeFileSync(list, files);
    const r = spawnSync(process.execPath, [script], { encoding: "utf8", env: { ...process.env, CI_PATHS_FILES: list, GITHUB_EVENT_NAME: event, GITHUB_REF: ref, CI_LONG: "", ...env } });
    assert.equal(r.status, 0, r.stderr);
    return Object.fromEntries(r.stdout.trim().split("\n").map((line) => line.split("=") as [string, string]));
  };
  assert.equal(run("push", "refs/heads/master", "README.md\n").engine_full, "true");
  const trackEngine = run("push", "refs/heads/track/math", "engine/poly/src/lib.rs\n");
  assert.equal(trackEngine.full, "true");
  assert.equal(trackEngine.engine_full, "true");
  assert.equal(run("schedule", "refs/heads/master", "").engine_full, "true");
  assert.equal(run("workflow_dispatch", "refs/heads/master", "", { CI_LONG: "true" }).engine_full, "true");
  assert.equal(run("workflow_dispatch", "refs/heads/master", "").engine_full, "false");
  assert.equal(run("workflow_dispatch", "refs/heads/master", "", { CI_LONG: "false" }).engine_full, "false");
});

test("track pushes have master integration parity, including after a superseded engine push", () => {
  const run = (ref: string, files: string) => {
    const list = join(dir, "files.txt");
    writeFileSync(list, files);
    const r = spawnSync(process.execPath, [script], { encoding: "utf8", env: {
      ...process.env, CI_PATHS_FILES: list, GITHUB_EVENT_NAME: "push", GITHUB_REF: ref, CI_LONG: "",
    } });
    assert.equal(r.status, 0, r.stderr);
    return Object.fromEntries(r.stdout.trim().split("\n").map((line) => line.split("=") as [string, string]));
  };
  for (const files of ["engine/poly/src/lib.rs\n", "README.md\n", "src/runtime/ops.ts\n"]) {
    const master = run("refs/heads/master", files);
    const track = run("refs/heads/track/math", files);
    for (const key of ["full", "engine_full", "web_runner", "wasm_build", "docs_only", "long"])
      assert.equal(track[key], master[key], `${files.trim()}: ${key}`);
    // (an engine source moves the measured bytes on both)
    assert.equal(master.size_inputs, String(files.startsWith("engine/")), `${files.trim()}: size_inputs`);
    assert.equal(track.size_inputs, master.size_inputs, `${files.trim()}: size_inputs`);
    assert.equal(track.full, "true", files.trim());
    assert.equal(track.engine_full, "true", files.trim());
    assert.equal(track.long, "false", files.trim());
  }
  // Replay only the current, docs-only follow-up after an engine push whose queued run was superseded. It must not
  // need the earlier path list: all non-PR runs build wasm, and track integration remains master-like and full.
  const followup = run("refs/heads/track/math", "design/tracks.md\n");
  assert.equal(followup.full, "true");
  assert.equal(followup.engine_full, "true");
  assert.equal(followup.size_inputs, "false");
  assert.equal(followup.web_runner, "true");
  assert.equal(followup.wasm_build, "true");
  assert.equal(followup.docs_only, "false");
  assert.equal(followup.long, "false");
});

test("the long tier: the nightly schedule and a dispatch with long set; never a pull request (any label or path), a master push or a plain dispatch", () => {
  const run = (event: string, ref: string, files: string, env: Record<string, string> = {}) => {
    const list = join(dir, "files.txt");
    writeFileSync(list, files);
    const r = spawnSync(process.execPath, [script], { encoding: "utf8", env: { ...process.env, CI_PATHS_FILES: list, GITHUB_EVENT_NAME: event, GITHUB_REF: ref, CI_PR_LABELS: "", CI_LONG: "", ...env } });
    assert.equal(r.status, 0, r.stderr);
    return Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("=") as [string, string]));
  };
  const longRuns = [run("schedule", "refs/heads/master", ""), run("workflow_dispatch", "refs/heads/master", "", { CI_LONG: "true" })];
  const notLong = [
    run("workflow_dispatch", "refs/heads/master", ""),
    run("workflow_dispatch", "refs/heads/master", "", { CI_LONG: "false" }),
    run("push", "refs/heads/master", "README.md\n"),
    run("pull_request", "refs/pull/1/merge", "web/sync/doc.ts\n", { CI_PR_LABELS: "full-ci" }),
    // (a pull request touching what a slow test or a long job tests: still not long)
    run("pull_request", "refs/pull/1/merge", "test/kedlaya.test.ts\nbench/mpmath/suite.py\nscripts/test-numbl-corpus.mjs\nweb/share/test-share-dialog.mjs\n", { CI_LONG: "true" }),
  ];
  for (const o of longRuns) {
    assert.equal(o.long, "true");
    assert.deepEqual(JSON.parse(o.mpmath_backends), ["sagebrush", "python"]);
    assert.deepEqual(JSON.parse(o.web_sync_shards), ["core", "core-b", "client", "pwa", "lti", "lti-b", "my-files", "hosted-sync", "hosted-site", "hosted-ui", "hosted-tiered", "hosted-long", "hosted-portable", "share-dialog-2"]);
    assert.equal(o.slow_tests, "true");
    assert.equal(o.slow_scope, "1");
  }
  for (const o of notLong) {
    assert.equal(o.long, "false", JSON.stringify(o));
    assert.deepEqual(JSON.parse(o.mpmath_backends), ["sagebrush"]);
    assert.deepEqual(JSON.parse(o.web_sync_shards), ["core", "core-b", "client", "pwa", "lti", "lti-b", "my-files", "hosted-sync", "hosted-site", "hosted-ui", "hosted-tiered", "hosted-long", "hosted-portable"]);
    assert.equal(o.slow_tests, "false");
    assert.equal(o.slow_scope, "");
  }
});

test("ci.yml: the long tier's jobs and steps run only where the changes job says long", () => {
  const yml = readFileSync(join(__dirname, "..", "..", ".github", "workflows", "ci.yml"), "utf8");
  // (the dispatch's input, and the changes job reading it)
  assert.match(yml, /^ {2}workflow_dispatch:\n {4}inputs:\n {6}long:\n(?: {8}.*\n)*? {8}type: boolean\n {8}default: false$/m);
  assert.match(yml, /^ {10}CI_LONG: \$\{\{ inputs\.long \}\}$/m);
  for (const o of ["long", "mpmath_backends", "web_sync_shards", "web_runner_shards"])
    assert.match(yml, new RegExp(`^ {6}${o}: \\$\\{\\{ steps\\.paths\\.outputs\\.${o} \\}\\}$`, "m"), o);
  // (the matrices read from the changes job)
  assert.match(yml, /^ {8}backend: \$\{\{ fromJSON\(needs\.changes\.outputs\.mpmath_backends\) \}\}$/m);
  assert.match(yml, /^ {8}shard: \$\{\{ fromJSON\(needs\.changes\.outputs\.web_sync_shards\) \}\}$/m);
  assert.match(yml, /^ {8}shard: \$\{\{ fromJSON\(needs\.changes\.outputs\.web_runner_shards\) \}\}$/m);
  // (the long steps: the Numbl corpus, and the artifacts' LaTeX-off and LaTeX-test builds)
  const step = (name: string) => {
    const at = yml.indexOf(`- name: ${name}\n`);
    assert.ok(at > 0, name);
    // (to the next step, or the comment before it)
    const ends = ["\n      - ", "\n      # "].map((x) => yml.indexOf(x, at + 1)).filter((x) => x > 0);
    return yml.slice(at, ends.length ? Math.min(...ends) : undefined);
  };
  const numbl = step("the Numbl corpus");
  assert.match(numbl, /if: needs\.changes\.outputs\.long == 'true'/);
  assert.match(numbl, /web-tests\.mjs run web-runner-sync\.2/);
  // (web-artifacts' two builds of the long tier: one in each of its parts, with its own setting and suites, and not the other's)
  const parts = [["the agents chat's artifacts, without LaTeX", 1, "0", 3], ["the agents chat's artifacts, with LaTeX's test build", 2, "test", 2]] as const;
  for (const [name, part, setting, suites] of parts) {
    const art = step(name);
    assert.match(art, new RegExp(`\\n\\s+if: needs\\.changes\\.outputs\\.long == 'true' && matrix\\.part == '${part}'\\n`), name);
    assert.match(art, new RegExp(`SAGEBRUSH_AGENTS=1 SAGEBRUSH_LATEX_PREVIEW=${setting} bun web/build\\.ts\\n\\s+node scripts/web-tests\\.mjs run web-artifacts\\.${suites}(?![0-9])`), name);
    assert.deepEqual([[...art.matchAll(/SAGEBRUSH_LATEX_PREVIEW=/g)].length, [...art.matchAll(/web-tests\.mjs run /g)].length], [1, 1], name);
  }
  // (the ordinary artifacts step: the default build and .1 only, in both parts)
  const plain = step("the agents chat's artifacts");
  assert.doesNotMatch(plain, /web-artifacts\.[23]|SAGEBRUSH_LATEX_PREVIEW|\bif:/);
  assert.match(plain, /web-tests\.mjs run web-artifacts\.1 --shard \$\{\{ matrix\.part \}\}\/2$/);
  assert.match(step("the documents' sync"), /web-tests\.mjs run web-runner-sync\.1(?![0-9])/);
  assert.doesNotMatch(step("the documents' sync"), /web-runner-sync\.2|web-tests\.mjs run web-runner-sync(?![.])/);
  // (the controls: long-only jobs the final gate waits for; nightly.yml is gone, so they never run twice)
  for (const job of ["export-controls", "lookalike-controls"]) {
    const at = yml.indexOf(`\n  ${job}:\n`);
    assert.ok(at > 0, job);
    const head = yml.slice(at, yml.indexOf("steps:", at));
    assert.match(head, /needs\.changes\.outputs\.long == 'true'/, job);
    assert.match(yml, new RegExp(`\\$\\{\\{ needs\\.${job}\\.result \\}\\}`), job);
  }
  assert.equal(existsSync(join(__dirname, "..", "..", ".github", "workflows", "nightly.yml")), false);
});

test("the limits census runs on engine-only, lib and src changes even when the node suites are skipped (#155 -> #156)", () => {
  // #155's files: an engine-only change, whose node suites (which hold
  // test/limits.test.ts) were path-skipped; it merged and turned master red
  const pr155 = ["engine/hmf/Cargo.toml", "engine/hmf/src/eigen.rs", "engine/hmf/tests/eigen_stop.rs"];
  assert.equal(classify(pr155).census, "true");
  // (its manifest now selects node for the benchmark locks' check (#6496); its sources alone still skip node)
  const o = classify(pr155.slice(1));
  assert.equal(o.node, "false");
  assert.equal(o.census, "true");
  for (const f of ["lib/_magma.py", "src/runtime/ops.ts", "web/workspace/sync-ledger.ts", "test/limit-sites/lib/_magma.py.json", "test/limit-sites.json", "test/limit-registry.ts", "test/limit-sites-baseline.txt", "test/limit_sites.py", "test/limits.test.ts",
    "test/limit-sweep/manifest.json", "test/limit-sweep/done/B1.json", "test/limit_sweep.py", "test/limit_sweep_cases.py"])
    assert.equal(classify([f]).census, "true", f);
  // the unsafe boundary's inputs select it too (scripts/unsafe-inventory.mjs runs in the census job)
  for (const f of ["scripts/unsafe-inventory.mjs", "test/unsafe-allow-inventory.json", ".cargo/config.toml", "engine/.cargo/config.toml", ".github/workflows/pypi.yml", "web/package.json"])
    assert.equal(classify([f]).census, "true", f);
  // the temp-dir census's tool and suite too (scripts/test-temp-dirs.mjs runs in the census job)
  for (const f of ["scripts/temp-dirs.mjs", "scripts/test-temp-dirs.mjs"]) assert.equal(classify([f]).census, "true", f);
  // and not for files the census does not read
  // (on a push to a branch: a pull request runs the census whatever it changes, the coordinator, Dec 3 2026)
  for (const f of ["design/plan.md", "app/src/main.ts", "optional/x/README.md"])
    assert.equal(classify([f], "", { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/feature", GITHUB_EVENT_BEFORE: "" }).census, "false", f);
});

test("the app's engine subprocess (app/engine/) selects the checks job, where its suite runs, and no browser group", () => {
  for (const f of ["app/engine/serve.mjs", "app/engine/frames.mjs", "web/test-app-engine.mjs"]) {
    const o = classify([f]);
    assert.equal(o.web, "true", f);
    assert.equal(o.web_groups ?? "[]", "[]", f);
  }
  // (the rest of app/ is still the app workflow's alone)
  assert.equal(classify(["app/src-tauri/src/lib.rs"]).web, "false");
});

test("every file the limits census scans selects the census job (scripts/ci-paths.mjs's censusPaths and test/limit_sites.py agree)", () => {
  // the census's own file list (limit_sites.tracked(): lib/*.py, engine/**/*.rs,
  // src/**/*.ts and its WEB set), so a file added to the scanner cannot be
  // skipped by a pull request's path filter (the correctness review and the hardening review, #160)
  const root = join(__dirname, "..", "..");
  const r = spawnSync("python3", ["-c", "import sys; sys.path.insert(0, 'test'); import limit_sites as L; print(chr(10).join(L.tracked())); print('WEB=' + ','.join(sorted(L.WEB)))"], { cwd: root, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  const web = lines.pop()!.slice(4).split(",").filter(Boolean);
  const scanned = lines.filter(Boolean);
  assert.ok(scanned.length > 100, `${scanned.length} scanned files`);
  // each kind of scanned file by one representative, and every file outside the three
  // directory rules (the WEB set, and anything a future rule adds) one by one
  const kinds = new Map<string, string>();
  const others: string[] = [];
  for (const f of scanned) {
    const k = /^lib\/[^/]+\.py$/.test(f) ? "lib" : f.startsWith("engine/") && f.endsWith(".rs") ? "engine" : f.startsWith("src/") && f.endsWith(".ts") ? "src" : null;
    if (k) {
      if (!kinds.has(k)) kinds.set(k, f);
    } else others.push(f);
  }
  assert.deepEqual([...kinds.keys()].sort(), ["engine", "lib", "src"]);
  for (const f of [...kinds.values(), ...others, ...web]) assert.equal(classify([f]).census, "true", f);
  assert.ok(web.includes("web/workspace/sync-ledger.ts"), web.join(","));
});

test("the unsafe boundary's routes: every build input the scanner reads selects census (one shared list), and only compiler-affecting inputs select the sweep (#234 r2 U3)", () => {
  // the known-path representatives both reviews named, outside engine/ and scripts/
  const buildInputs = ["app/src-tauri/Cargo.toml", "app/strip-appimage.sh", "conformance/diff1.sh", "cdn/publish.sh", "web/run-tests.sh",
    "test/helper.sh", "web/rust-toolchain.toml", "web/helper.rs", "bench/bigint/src/main.rs", ".cargo/config.toml", "x/.cargo/config"];
  for (const f of buildInputs) assert.equal(classify([f]).census, "true", f);
  // a rename lists both names (--no-renames), so a build input renamed out of a selecting path still selects
  assert.equal(classify(["engine/a/build.rs", "docs/build.rs.txt"]).census, "true");
  // a brand-new path of a build-input kind selects census by its kind, not by a known directory
  for (const f of ["newtool/run.sh", "newcrate/Cargo.toml", "newdir/lib.rs"]) assert.equal(classify([f]).census, "true", f);
  // the compiler sweep: engine/ (sources, manifests, the lockfile, build scripts and their inputs), cargo
  // configs and toolchain files anywhere, its own tooling and job; never a plain script or workflow edit,
  // never the unknown-path fallback
  for (const f of ["engine/modsym/src/lib.rs", "engine/Cargo.lock", "engine/flint/build.rs", "engine/x/data/t.txt", ".cargo/config.toml",
    "web/rust-toolchain.toml", "scripts/unsafe-sweep.sh", "scripts/unsafe-inventory.mjs", "scripts/build-inputs.mjs", "test/unsafe-allow-inventory.json", ".github/workflows/ci.yml"])
    assert.equal(classify([f]).unsafe_sweep, "true", f);
  for (const f of ["scripts/build-cli.mjs", "web/run-tests.sh", ".github/workflows/pypi.yml", "app/src-tauri/Cargo.toml", "newdir/unknown.xyz", "design/plan.md"])
    assert.equal(classify([f]).unsafe_sweep, "false", f);
});

test("the full tier on a pull request: the full-ci label, or a sync, sharing, security or data-loss path (CI speed plan option 2)", () => {
  // one path of each class selects the full tier, and with it every suite, the WebKit job included
  for (const f of [
    "web/sync/doc.ts", "web/sync-protocol/doc-protocol.ts", "web/journal/store.js", "web/workspace/sync-outbox.ts",
    "web/workspace/doc-sync.ts", "web/notebook/sync-rows.js", "web/notebook/db-merge3.ts", "web/board/syncdb.ts",
    "web/share/files.ts", "web/share-client/upload.ts", "web/csp.ts", "web/csp-policy.mts", "web/safe-html.ts",
    "web/cloud/share/server.ts", "web/cloud/share/migrations/0009_remotes.sql", "web/cloud/remote/relay.ts",
    "web/cloud/lti/launch.ts", "web/cloud/support/support.ts", "web/cloud/sync/server.ts", "web/cloud/site/src/index.ts", "web/cloud/files/src/prod.ts", "web/cloud/fund/ledger.ts", "web/cloud/portable/cli.ts", "web/cloud/deploy/gates.mjs", "web/cloud/auto-dev/plan.mjs", "web/cloud/ci-portable.sh",
    "web/cloud/keys/allow.ts", "web/cloud/fleet/person.ts", "web/cocalc/store.js",
    "web/cocalc-entry-worker/worker.mjs", "web/cocalc-entry.mts", "web/test-cocalc-entry-page.mjs", "web/test-cocalc-blobs.mjs",
    "web/workspace/export/run.ts", "web/workspace/db.ts", "web/workspace/api.ts", "web/workspace/migrate.ts", "web/board/export.ts",
    "web/latex/save.ts", "scripts/check-export-size.mjs",
    // (the LaTeX group's inputs: its ceiling is checked only in the full tier's web-artifacts)
    "web/latex/page.ts", "web/latex/engine/render.mjs", "web/latex/core/machine.mjs", "web/workspace/paths.ts", "scripts/latex-group.mjs",
    // (the lazy chunks' inputs outside web/latex: the agent pairing's modules)
    "web/workspace/agent-ui.ts", "web/workspace/agent-pair.ts", "web/workspace/verbs.ts", "web/workspace/notebook-edit.ts",
    "web/workspace/pair-link.ts", "web/workspace/agent-grant.ts", "web/workspace/agent-schema.ts", "src/modes.ts",
    // (what makes those bundles: the build and its helpers, and the dependencies)
    "web/build.ts", "web/build-articles.ts", "web/build-package-dir.mjs", "package.json", "pnpm-lock.yaml",
    // (the Miniflare dispatch helper: its consumers run only in web-sync.1 and web-sync.2)
    "web/miniflare-dispatch.mjs",
    // (the runner's fetch broker, the page's side: its G4 and G10 rows run only in web-sync.2, #5928)
    "web/stall-fetch.js", "web/notebook/runner-worker.js", "web/runner/index.html",
    // (a document's checkpoints, the client's side: its suite runs only in web-sync.1)
    "web/workspace/checkpoint.ts", "web/workspace/checkpoint-types.ts",
  ]) {
    const o = classify([f]);
    assert.equal(o.full, "true", f);
    assert.deepEqual([o.node, o.web, o.modes, o.webkit], ["true", "true", "true", "true"], f);
    // (the engine's full passes: a pull request's only when it rebuilds the engine, never for the full tier alone)
    assert.equal(o.engine_full, o.wasm_build, f);
  }
  // the label alone, beside other labels, even on a prose-only change
  const labelled = classify(["README.md"], "documentation,full-ci");
  assert.equal(labelled.full, "true");
  assert.equal(labelled.docs_only, "false");
  // the fast tier: other web code, other labels, and the one big page (its author labels a save or Trash change)
  for (const f of ["web/index.html", "web/workspace/browser.ts", "web/notebook/test-start-all.mjs", "web/board/frame.ts", "web/latex/test-latex-page.mjs", "web/latex/README.md", ".github/workflows/ci.yml", "web/miniflare-dispatch.md", "web/workspace/checkpoints.ts"]) {
    assert.equal(classify([f]).full, "false", f);
  }
  assert.equal(classify(["web/index.html"], "bug,full-ci-later").full, "false");
});

test("a train that changes the Agents page, its link to a host, its terminal or the host's program runs the suites with hosts (web-hosts and web-artifacts-hosts, the full tier); an ordinary pull request keeps its selection", () => {
  const sw = join(dir, "pr-ci-fast-hosts");
  writeFileSync(sw, "true\n");
  const FAST = { CI_PR_FAST_FILE: sw, GITHUB_BASE_REF: "master", CI_PR_LIGHT: "true", CI_PATH_AWARE: "true" };
  const TRAIN = { ...FAST, GITHUB_HEAD_REF: "batch/train-9" };
  // (what ci.yml's web-hosts and web-artifacts-hosts jobs ask for)
  const runs = (o: Record<string, string>) => o.web === "true" && o.full === "true" && [",web-hosts,", ",web-artifacts-hosts,"].every((j) => !(o.plan_skip ?? "").includes(j));
  for (const f of [
    "web/agents/page/host-term.ts", "web/agents/page/host-may.ts", "web/agents/page/host-accounts.ts", "host/src/main.ts",
    "host/src/term/terms.ts", "web/agents/page.ts", "web/agents/index.html", "web/agents/window/window.ts", "web/agents/board/view.ts",
    "web/workspace/hostlink/hidden.ts", "web/workspace/hostlink/test-hostlink-page-entry.ts", "web/notebook/remote-terminal-view.ts",
    "host/test/stubs/claude", "host/test/kit.mjs",
  ]) {
    assert.ok(existsSync(join(__dirname, "..", "..", f)), `${f} is in the checkout`);
    assert.ok(runs(classify([f], "", TRAIN)), `a train of ${f} alone`);
    // (among other changes too)
    assert.ok(runs(classify(["README.md", f], "", TRAIN)), `a train with ${f}`);
    // an ordinary pull request: fast into master, and the fast tier elsewhere, with only the full-ci label for more
    const fast = classify([f], "", { ...FAST, GITHUB_HEAD_REF: "lane/x-batch/y" });
    assert.deepEqual([fast.pr_fast, fast.full, fast.web, fast.web_runner], ["true", "false", "false", "false"], f);
    assert.equal(classify([f]).full, "false", f);
    assert.ok(runs(classify([f], "full-ci", FAST)), `${f} with the label`);
  }
  // (a train of anything else keeps its selection: words, the host's other files, and a suite, which selects its own job)
  for (const f of ["web/agents/connect.md", "host/docs/terminal.md", "web/board/frame.ts", "web/notebook/x.ts", "web/agents/test-gone.mjs"])
    assert.equal(classify([f], "", TRAIN).full, "false", f);
});

test("the web jobs by area (CI speed plan option 7): a change inside one area runs that area's suites", () => {
  const ALL = ["notebook", "reactive", "preload", "latex", "board-a", "board-b", "board-c", "board-unit", "terminal", "remote-preview", "space"];
  const pick = (files: string[]) => {
    const o = classify(files);
    return { groups: JSON.parse(o.web_groups), runner: o.web_runner, export: o.web_export, lookalike: o.web_lookalike };
  };
  // the board: its browser groups and web-runner (the board frame); no export, lookalike, terminal or notebook
  for (const f of ["web/board/frame.ts", "web/graph/spring.ts", "examples/board/hello/gallery-hello.board.json", "packages/sagebrush-board/test.mjs"]) {
    assert.deepEqual(pick([f]), { groups: ["board-a", "board-b", "board-c", "board-unit"], runner: "true", export: "false", lookalike: "false" }, f);
  }
  // (the corpus's notebooks and LaTeX documents are in the notebook page and the LaTeX editor: every web group)
  for (const f of ["examples/notebook/welcome/main.ipynb", "examples/latex/article/article.tex"]) assert.deepEqual(pick([f]).groups, ALL, f);
  // the terminal panel: its group alone
  assert.deepEqual(pick(["web/shell/panel.ts"]), { groups: ["terminal"], runner: "false", export: "false", lookalike: "false" });
  // a space in 3D (web/space): its group alone (its page loads nothing of the others')
  for (const f of ["web/space/src/main.js", "web/space/test-walk.mjs", "web/space/examples/intro.space.json"]) {
    assert.deepEqual(pick([f]), { groups: ["space"], runner: "false", export: "false", lookalike: "false" }, f);
  }
  // the workspace: web-runner, the export and lookalike jobs, and board-unit (the export's measure and reminder units)
  assert.deepEqual(pick(["web/workspace/browser.ts"]), { groups: ["board-unit"], runner: "true", export: "true", lookalike: "true" });
  // two areas: their union
  assert.deepEqual(pick(["web/shell/panel.ts", "web/workspace/browser.ts"]).groups, ["board-unit", "terminal"]);
  // the core page and any other web file: everything
  for (const f of ["web/index.html", "web/build.ts", "web/worker.ts", "web/notebook/kernel.ts", "web/board/frame.ts\nweb/index.html"]) {
    assert.deepEqual(pick(f.split("\n")), { groups: ALL, runner: "true", export: "true", lookalike: "true" }, f);
  }
  // the runtime (a library module): every browser group and web-runner, but not the workspace's export and lookalike
  assert.deepEqual(pick(["lib/scipy/special.py"]), { groups: ALL, runner: "true", export: "false", lookalike: "false" });
  // the full tier: everything; prose: nothing
  assert.deepEqual(pick(["web/shell/panel.ts"].concat(["web/sync/doc.ts"])), { groups: ALL, runner: "true", export: "true", lookalike: "true" });
  assert.deepEqual(pick(["README.md"]), { groups: [], runner: "false", export: "false", lookalike: "false" });
});

// The examples job (plan U7 section 2): its ids and shard matrix, here on the fixture corpus
test("examples: a change selects its examples; the engines select notebooks, boards and executable latex; the full tier all", () => {
  const root = join(__dirname, "..", "..", "test", "fixtures", "examples");
  const run = (files: string[], labels = "") => {
    const list = join(dir, "examples-files.txt");
    writeFileSync(list, files.join("\n") + "\n");
    const r = spawnSync(process.execPath, [script], {
      encoding: "utf8",
      env: { ...process.env, CI_PATHS_FILES: list, CI_EXAMPLES_ROOT: root, GITHUB_EVENT_NAME: "pull_request", GITHUB_REF: "refs/pull/1/merge", CI_PR_LABELS: labels },
    });
    assert.equal(r.status, 0, r.stderr);
    const o = Object.fromEntries(r.stdout.trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
    return { ids: JSON.parse(o.examples_ids), matrix: JSON.parse(o.examples_matrix), tiers: [o.modes, o.engine_smoke, o.full] };
  };
  assert.deepEqual(run(["README.md"]), { ids: [], matrix: [], tiers: ["false", "false", "false"] });
  // (the fixture corpus is a known path too: none of the corpus's examples, and not the fallback's engine smoke and census)
  assert.deepEqual(run(["test/fixtures/examples/notebook/hello-python/main.ipynb"]), { ids: [], matrix: [], tiers: ["true", "false", "false"] }, "the fixtures are not the corpus's paths");
  assert.deepEqual(run(["examples/latex/article/main.tex"]), { ids: ["latex/article"], matrix: [1], tiers: ["false", "false", "false"] });
  // (an examples-only change is a known path: that example alone, and not the unknown-path fallback's every job, which
  // would turn on modes, the engine smoke and the census; examples/ is a web path on master, so node and web run)
  assert.deepEqual(run(["examples/notebook/hello-python/main.ipynb"]), { ids: ["notebook/hello-python"], matrix: [1], tiers: ["false", "false", "false"] });
  assert.deepEqual(run(["src/compile.ts"]).ids, ["board/hello", "notebook/hello-python", "notebook/sage-basics"]);
  // (a LaTeX suite selects the latex examples; a web/latex source is a full-tier change on master, so every example)
  assert.deepEqual(run(["web/latex/test-latex-page.mjs"]).ids, ["latex/article"]);
  assert.deepEqual(run(["web/latex/engine/expand.ts"]).ids, ["board/hello", "latex/article", "notebook/hello-python", "notebook/sage-basics"]);
  assert.deepEqual(run(["README.md"], "full-ci").ids, ["board/hello", "latex/article", "notebook/hello-python", "notebook/sage-basics"]);
});

// (under PR CI fast a changed plotting source still runs the notebooks whose committed outputs hold a picture, and no
// other example: #22932 and #22877 each passed alone and turned a train red on one)
test("examples: under PR CI fast a plotting source's change runs the notebooks that draw a plot, no others", () => {
  const f = join(dir, "pr-ci-fast-plots");
  writeFileSync(f, "true\n");
  const FAST = { CI_PR_FAST_FILE: f, GITHUB_BASE_REF: "master" };
  const notebooks = join(__dirname, "..", "..", "examples", "notebook");
  const draws = readdirSync(notebooks).filter((d) => /^ *"image\/(svg\+xml|png)":/m.test(readFileSync(join(notebooks, d, "main.ipynb"), "utf8"))).map((d) => `notebook/${d}`).sort();
  assert.ok(draws.includes("notebook/matlab-volumes") && draws.includes("notebook/matlab-sparse-matrices") && draws.includes("notebook/matplotlib"));
  assert.ok(!draws.includes("notebook/matlab-text-and-functions") && !draws.includes("notebook/number-theory"));
  for (const env of [FAST, { ...FAST, CI_PR_LIGHT: "true" }])
    for (const p of ["lib/_graphics.py", "lib/_matlab.py", "lib/_matlab_plot.py", "lib/matplotlib/pyplot.py"]) {
      const o = classify(["design/x.md", p], "", env);
      assert.deepEqual([o.pr_fast, JSON.parse(o.examples_ids), o.examples_matrix], ["true", draws, "[1]"], p);
    }
  for (const p of ["lib/_graphicsx.py", "lib/_matlabx/a.py", "lib/numpy/__init__.py", "lib/matplotlib.py", "engine/py/python/sagebrush/_sagelib/_graphics.py", "src/compile.ts"])
    assert.deepEqual([classify([p], "", FAST).examples_ids, classify([p], "", FAST).examples_matrix], ["[]", "[]"], p);
  // (a train and a full-ci label keep the whole selection)
  for (const [labels, env] of [["full-ci", FAST], ["", { ...FAST, GITHUB_HEAD_REF: "batch/train-9" }]] as const) {
    const ids = JSON.parse(classify(["lib/_graphics.py"], labels, env).examples_ids);
    assert.ok(ids.includes("notebook/number-theory") && ids.some((id: string) => id.startsWith("board/")), labels);
  }
});

// (the corpus is found by its real path: a checkout whose path has a space, read as a URL's percent-encoded
// pathname, found no corpus and skipped both examples jobs; the test review B1)
test("examples: ci-paths finds the corpus beside it in a checkout whose path has a space", () => {
  const top = mkdtempSync(join(tmpdir(), "ci paths "));
  mkdirSync(join(top, "scripts"));
  // (ci-paths.mjs's imports and theirs: size-measure.mjs imports latex-group.mjs; ci-paths.mjs imports node-test-shards.mjs)
  for (const f of ["ci-paths.mjs", "examples-lib.mjs", "size-measure.mjs", "latex-group.mjs", "build-inputs.mjs", "web-tests.mjs", "changed-suites.mjs", "quarantine.mjs", "check-no-server-imports.mjs", "node-test-shards.mjs", "pin-policy.mjs", "wasm-modules.mjs"]) cpSync(join(__dirname, "..", "..", "scripts", f), join(top, "scripts", f));
  cpSync(join(__dirname, "..", "..", "test", "fixtures", "examples"), join(top, "examples"), { recursive: true });
  const list = join(top, "files.txt");
  writeFileSync(list, "examples/latex/article/main.tex\n");
  const env: NodeJS.ProcessEnv = { ...process.env, CI_PATHS_FILES: list, GITHUB_EVENT_NAME: "pull_request", GITHUB_REF: "refs/pull/1/merge", CI_PR_LABELS: "", CI_PATHS_PINS: "current" };
  delete env.CI_EXAMPLES_ROOT;
  const r = spawnSync(process.execPath, [join(top, "scripts", "ci-paths.mjs")], { encoding: "utf8", env });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^examples_ids=\["latex\/article"\]$/m);
  assert.match(r.stdout, /^examples_matrix=\[1\]$/m);
});


// (a job reading an output the changes job doesn't export gets '': the examples jobs once ran on it, one dying on
// fromJSON('') and the census passing with nothing run; the test review, #538)
test("ci.yml: every needs.changes.outputs.X a job reads is among the changes job's outputs", () => {
  const yml = readFileSync(join(__dirname, "..", "..", ".github", "workflows", "ci.yml"), "utf8");
  const job = yml.slice(yml.indexOf("\n  changes:\n"));
  const block = job.slice(job.indexOf("\n    outputs:\n"), job.indexOf("\n    steps:\n"));
  const exported = new Set([...block.matchAll(/^      ([a-z_]+): /gm)].map((m) => m[1]));
  // (the examples jobs and their two outputs come with William's patch, a review evidence folder:
  // agents never push workflow files; until then no job reads them, and this holds either way)
  const read = new Set([...yml.matchAll(/needs\.changes\.outputs\.([a-z_]+)/g)].map((m) => m[1]));
  assert.deepEqual([...read].filter((k) => !exported.has(k)), []);
});

// (the check master requires is `ci`, a summary of its needs: a new job left out of its needs or its results could fail,
// or never run, without anyone noticing)
test("ci.yml: every job is in ci's needs and results, but for those that run outside it", () => {
  const yml = readFileSync(join(__dirname, "..", "..", ".github", "workflows", "ci.yml"), "utf8");
  const jobs = yml.slice(yml.indexOf("\njobs:\n"));
  const names = [...jobs.matchAll(/^  ([a-z0-9-]+):$/gm)].map((m) => m[1]);
  const ci = jobs.slice(jobs.indexOf("\n  ci:\n") + 1).split(/\n  [a-z0-9-]+:\n/)[0];
  const needs = [...ci.matchAll(/^      - ([a-z0-9-]+)$/gm)].map((m) => m[1]);
  const results = [...ci.matchAll(/\$\{\{ needs\.([a-z0-9-]+)\.result \}\}/g)].map((m) => m[1]);
  // (the summary itself, the nightly report, master's stamps and pins, and the two that nightly-red watches beside ci)
  const outside = ["ci", "nightly-red", "size-base", "windows-smoke", "newest-publish", "newest-pins", "newest-stamp", "wasm-pins", "core-api-surface", "core-api-stamp"];
  assert.deepEqual(names.filter((n) => !needs.includes(n)).sort(), [...outside].sort());
  assert.deepEqual([...new Set(results)].sort(), [...needs].sort());
});

test("a changed suite runs on its own pull request: its `// ci:` job, and the full tier for a full-tier-only job (#565)", () => {
  // #565's pair: the service worker and a new web-sync.2 suite (the suite is not on master: a checkout of its own)
  const root = mkdtempSync(join(dir, "root-"));
  mkdirSync(join(root, "web", "shell"), { recursive: true });
  writeFileSync(join(root, "web", "test-sw-read-stall.mjs"), "// ci: web-sync.2 order=70 chrome\n// (the stalled read)\n");
  writeFileSync(join(root, "web", "shell", "test-cross.mjs"), "// ci: web-browser/notebook order=10 chrome\n");
  const at = { CI_PATHS_ROOT: root };
  for (const files of [["web/sw.js", "web/test-sw-read-stall.mjs"], ["web/test-sw-read-stall.mjs"], ["web/sw.js"]]) {
    const o = classify(files, "", at);
    assert.deepEqual([o.full, o.web], ["true", "true"], files.join(" "));
  }
  // each full-tier-only job, by a suite of it from this checkout
  for (const f of ["web/test-pwa.mjs", "web/workspace/test-workspace-sync-ops.mjs", "web/workspace/test-doc-sync.mjs", "web/agents/test-agents-layout.mjs"]) {
    assert.equal(classify([f]).full, "true", f);
  }
  // a fast-tier suite stays fast and selects its own group, beside its area's (a terminal-area file in notebook's group)
  const o = classify(["web/shell/test-cross.mjs"], "", at);
  assert.equal(o.full, "false");
  assert.deepEqual(JSON.parse(o.web_groups), ["notebook", "terminal"]);
  assert.equal(classify(["web/board/test-ink.mjs"]).full, "false");
  // a source another area's suite tests: the board's page selects latex (test-latex-page's newLatexHere, #566)
  assert.deepEqual(JSON.parse(classify(["web/board/page.ts"]).web_groups), ["latex", "board-a", "board-b", "board-c", "board-unit"]);
  assert.deepEqual(JSON.parse(classify(["web/board/frame.ts"]).web_groups), ["board-a", "board-b", "board-c", "board-unit"]);
  // (the web-browser jobs: every selected group in exactly one of six jobs (the CI capacity ruling, Nov 22 2026; board
  // and remote-terminal each in two since Dec 1 2026); latex alone, on its own build; notebook alone; the reactive
  // notebook with remote-preview, the shortest job, since Dec 25 2026; terminal last in its job, since it rebuilds web/dist)
  const matrix = JSON.parse(classify(["web/index.html"]).web_matrix);
  assert.deepEqual(matrix, [
    { name: "board", groups: "board-a board-c" },
    { name: "board-b", groups: "board-b board-unit preload" },
    { name: "notebook", groups: "notebook" },
    { name: "remote-preview", groups: "reactive remote-preview" },
    { name: "terminal", groups: "space terminal" },
    { name: "latex", groups: "latex" },
  ]);
  const all = JSON.parse(classify(["web/index.html"]).web_groups);
  assert.deepEqual(matrix.flatMap((x: { groups: string }) => x.groups.split(" ")).sort(), [...all].sort(), "every selected group in exactly one job");
  // (a change that selects some groups runs only the jobs that hold them, each with only those)
  assert.deepEqual(JSON.parse(classify(["web/board/frame.ts"]).web_matrix), [{ name: "board", groups: "board-a board-c" }, { name: "board-b", groups: "board-b board-unit" }]);
  assert.deepEqual(JSON.parse(classify(["web/shell/test-cross.mjs"], "", at).web_matrix), [{ name: "notebook", groups: "notebook" }, { name: "terminal", groups: "terminal" }]);
  assert.deepEqual(JSON.parse(classify(["web/board/page.ts"]).web_matrix).map((x: { name: string }) => x.name), ["board", "board-b", "latex"]);
  // (ci.yml runs each job's groups in a loop that keeps going after a failure, and fails the step if any failed)
  const yml = readFileSync(join(__dirname, "..", "..", ".github", "workflows", "ci.yml"), "utf8");
  const browser = yml.slice(yml.indexOf("\n  web-browser:\n"), yml.indexOf("\n  conformance:\n"));
  assert.ok(browser.includes("for GROUP in $WEB_GROUPS; do") && !/^ +GROUPS:/m.test(browser) && browser.includes('[ -z "$failed" ] || { echo "::error::failed groups:$failed"; exit 1; }'));
  assert.ok(!/--shard "\$\{\{ matrix\.shard \}\}/.test(browser), "no group is sharded any more");
  // a deleted suite (not in the checkout) runs nowhere
  assert.equal(classify(["web/gone/test-gone.mjs"], "", at).full, "false");
});

test("the full-tier-only jobs ci-paths promotes for are the jobs ci.yml gates on the full tier", () => {
  const source = readFileSync(script, "utf8");
  const listed = JSON.parse(/const fullOnlyJobs = (\[[^\]]*\]);/.exec(source)![1]);
  const workflow = readFileSync(join(__dirname, "..", "..", ".github", "workflows", "ci.yml"), "utf8");
  const gated: string[] = [];
  let job = "";
  for (const line of workflow.split("\n")) {
    const m = /^  ([a-z0-9-]+):$/.exec(line);
    if (m) job = m[1];
    else if (/^    if:.*needs\.changes\.outputs\.full == 'true'/.test(line)) gated.push(job);
  }
  assert.deepEqual([...listed].sort(), gated.sort());
});

test("web_share: the share dialog's shard runs on a pull request that changes sharing or has the full-ci label, and always on master, the schedule and a dispatch", () => {
  for (const f of ["web/share/files.ts", "web/share/test-share-dialog.mjs", "web/share-client/upload.ts", "web/cloud/share/server.ts", "web/cloud/share/test-share-dialog.mjs", "web/workspace/account.ts"]) assert.equal(classify([f]).web_share, "true", f);
  // (the hosted remotes: the full tier, but no share dialog)
  assert.equal(classify(["web/cloud/remote/relay.ts"]).full, "true");
  assert.equal(classify(["web/cloud/remote/relay.ts"]).web_share, "false");
  assert.equal(classify(["web/cloud/support/test-support.mjs"]).full, "true");
  assert.equal(classify(["web/cloud/support/test-support.mjs"]).web_share, "false");
  // (the licence files alone: neither)
  assert.equal(classify(["web/cloud/README.md"]).web_share, "false");
  // (the full tier for another reason: no share dialog on the pull request)
  for (const f of ["web/sync/doc.ts", "web/build.ts", "web/workspace/agent-ui.ts"]) {
    assert.equal(classify([f]).full, "true", f);
    assert.equal(classify([f]).web_share, "false", f);
  }
  assert.equal(classify(["web/sync/doc.ts"], "full-ci").web_share, "true");
  // (the fast tier: never)
  assert.equal(classify(["web/index.html"]).web_share, "false");
  for (const [event, ref] of [["push", "refs/heads/master"], ["schedule", "refs/heads/master"], ["workflow_dispatch", "refs/heads/x"]]) {
    const list = join(mkdtempSync(join(tmpdir(), "ci-paths-")), "files");
    writeFileSync(list, "README.md\n");
    const r = spawnSync(process.execPath, [script], { encoding: "utf8", env: { ...process.env, CI_PATHS_FILES: list, GITHUB_EVENT_NAME: event, GITHUB_REF: ref, CI_PATHS_PINS: "current" } });
    assert.match(r.stdout, /^web_share=true$/m, event);
  }
});

test("slow_tests and slow_scope: the slow node tests (test/slow-tests.ts) run in the long tier only; no pull request (label or paths) and no master push turns them on", () => {
  for (const f of ["tsconfig.json", "package.json", "test/kedlaya.test.ts", "test/local-gateway.test.ts", "wasm/sagebrush-engine.wasm",
    "lib/_zoneinfo.py", "test/magma-examples.test.ts", "catalog/magma/integers.json", "test/ff-limits.test.ts", "test/limits.test.ts",
    "test/slow-tests.ts", "scripts/arraybuffer-sites.mjs", "test/arraybuffer-sites.json", "test/arraybuffer-sites-parity.test.ts",
    "test/ffmat-echelon-admission.test.ts", "lib/_matlab.py"]) {
    const o = classify([f]);
    assert.equal(o.slow_tests, "false", f);
    assert.equal(o.slow_scope, "", f);
  }
  assert.equal(classify(["test/kedlaya.test.ts"], "full-ci").slow_tests, "false");
  const push = classify(["lib/_sage_padic_lseries.py"], "", { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" });
  assert.equal(push.full, "true");
  assert.equal(push.slow_tests, "false");
  assert.equal(classify([], "", { GITHUB_EVENT_NAME: "workflow_dispatch", CI_LONG: "" }).slow_tests, "false");
  assert.equal(classify([], "", { GITHUB_EVENT_NAME: "workflow_dispatch", CI_LONG: "true" }).slow_scope, "1");
  assert.equal(classify([], "", { GITHUB_EVENT_NAME: "schedule", CI_LONG: "" }).slow_scope, "1");
});

test("ci.yml: node-tests sets SAGEBRUSH_SLOW_TESTS to the changes job's slow_scope", () => {
  const yml = readFileSync(join(__dirname, "..", "..", ".github", "workflows", "ci.yml"), "utf8");
  assert.match(yml, /^ {6}slow_scope: \$\{\{ steps\.paths\.outputs\.slow_scope \}\}$/m);
  assert.match(yml, /^ {10}SAGEBRUSH_SLOW_TESTS: \$\{\{ needs\.changes\.outputs\.slow_scope \}\}$/m);
});

test("Rill's recorded outputs select the node suite, which checks their provenance (design/rill.md §7.5)", () => {
  // (runtime paths, not an unknown path: the engine's smoke test isn't selected)
  assert.deepEqual(suites(classify(["rill-tests/arith/test_1.out.json", "rill-tests/PROVENANCE.json"])), { node: "true", web: "true", modes: "true", engine_smoke: "false", docs_only: "false" });

test("Sprig's recorded outputs and checker controls select the node suite, which checks them (design/sprig-mvp.md §7.5)", () => {
  assert.deepEqual(suites(classify(["sprig-tests/calc/test_1.out.json", "sprig-tests/PROVENANCE.json", "sprig-tests/checker-controls.json"])), { node: "true", web: "true", modes: "true", engine_smoke: "false", docs_only: "false" });
});
});

// test/slow-tests.ts, whose skips and sample decide what a pull request runs of the slow suites (#924)
test("prSample: n distinct items spread over the list in its order, the first included; the whole list when it has n or fewer", () => {
  const xs = Array.from({ length: 10 }, (_, i) => i);
  assert.deepEqual(prSample(xs, 3), [0, 3, 6]);
  assert.deepEqual(prSample(xs, 4), [0, 2, 5, 7]);
  assert.deepEqual(prSample(xs, 10), xs);
  assert.deepEqual(prSample(xs, 12), xs);
  assert.deepEqual(prSample([], 3), []);
  // (as the Magma examples use it: 158 sorted names, a sample of 12)
  const names = Array.from({ length: 158 }, (_, i) => `ex${String(i).padStart(3, "0")}`);
  const s = prSample(names, 12);
  assert.equal(s.length, 12);
  assert.equal(new Set(s).size, 12);
  assert.deepEqual(s, [...s].sort());
  assert.equal(s[0], names[0]);
  assert.deepEqual(s.map((x) => names.indexOf(x)), [0, 13, 26, 39, 52, 65, 79, 92, 105, 118, 131, 144]);
  assert.deepEqual(prSample(names, 12), s, "the same sample on every call");
});

test("slowSkip and sampleSkip: in every mode exactly one of a slow set and its sample runs", () => {
  // (this process's mode)
  assert.equal(slowSkip === false, SLOW);
  assert.equal(sampleSkip === false, !SLOW);
  // (each mode, in a fresh process: the module reads the environment once)
  const mod = join(__dirname, "slow-tests.js");
  const modes: [Record<string, string>, boolean][] = [
    [{}, false],
    [{ GITHUB_EVENT_NAME: "pull_request" }, false],
    [{ SAGEBRUSH_SLOW_TESTS: "0" }, false],
    [{ SAGEBRUSH_SLOW_TESTS: "1" }, true],
    // (the event alone turns nothing on: CI's long tier sets SAGEBRUSH_SLOW_TESTS=1, and a plain dispatch isn't long)
    [{ GITHUB_EVENT_NAME: "schedule" }, false],
    [{ GITHUB_EVENT_NAME: "workflow_dispatch" }, false],
    [{ GITHUB_EVENT_NAME: "schedule", SAGEBRUSH_SLOW_TESTS: "1" }, true],
    // (a group alone: not "slow tests on", so every other slow set is skipped and its sample runs)
    [{ SAGEBRUSH_SLOW_TESTS: "arraybuffer" }, false],
  ];
  for (const [extra, slow] of modes) {
    const env: Record<string, string | undefined> = { ...process.env, SAGEBRUSH_SLOW_TESTS: undefined, GITHUB_EVENT_NAME: undefined, ...extra };
    for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
    const r = spawnSync(process.execPath, ["-e", `const s = require(${JSON.stringify(mod)}); console.log(JSON.stringify([s.SLOW, s.slowSkip === false, s.sampleSkip === false, typeof s.slowSkip, typeof s.sampleSkip]))`], { env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), [slow, slow, !slow, slow ? "boolean" : "string", slow ? "string" : "boolean"], JSON.stringify(extra));
  }
});

test("slowSkipFor: a group's slow tests run where every slow test does, and where its group alone is named", () => {
  const mod = join(__dirname, "slow-tests.js");
  const modes: [Record<string, string>, boolean][] = [
    [{}, false],
    [{ SAGEBRUSH_SLOW_TESTS: "0" }, false],
    [{ SAGEBRUSH_SLOW_TESTS: "kedlaya" }, false],
    [{ SAGEBRUSH_SLOW_TESTS: "arraybuffer" }, true],
    [{ SAGEBRUSH_SLOW_TESTS: "1" }, true],
    [{ GITHUB_EVENT_NAME: "schedule" }, false],
    [{ GITHUB_EVENT_NAME: "workflow_dispatch" }, false],
  ];
  for (const [extra, runs] of modes) {
    const env: Record<string, string | undefined> = { ...process.env, SAGEBRUSH_SLOW_TESTS: undefined, GITHUB_EVENT_NAME: undefined, ...extra };
    for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
    const r = spawnSync(process.execPath, ["-e", `const s = require(${JSON.stringify(mod)}); const k = s.slowSkipFor("arraybuffer"); console.log(JSON.stringify([k === false, typeof k]))`], { env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), [runs, runs ? "boolean" : "string"], JSON.stringify(extra));
  }
});

test("the GF(p) echelon admission's memory cases follow the slow tests (the long tier), not a master push or the full tier", () => {
  const src = readFileSync(join(__dirname, "..", "..", "test", "ffmat-echelon-admission.test.ts"), "utf8");
  assert.match(src, /^import \{ SLOW \} from "\.\/slow-tests";$/m);
  assert.match(src, /^const FULL = SLOW \|\| process\.env\.SAGEBRUSH_FULL === "1";$/m);
  assert.doesNotMatch(src, /GITHUB_REF|GITHUB_EVENT_NAME/);
});

test("wasm_build: a pull request into a track always builds the modules; a track's pull into master builds only for its inputs", () => {
  // (a track's pin lags its engine until its pull into master, scripts/pin-policy.mjs)
  for (const files of [["README.md"], ["lib/sagebrush/linalg.py"], ["bench/core/run.py"]])
    assert.equal(classify(files, "", { GITHUB_BASE_REF: "track/math", GITHUB_HEAD_REF: "r6" }).wasm_build, "true", files.join());
  assert.equal(classify(["README.md"], "", { GITHUB_BASE_REF: "master", GITHUB_HEAD_REF: "track/math" }).wasm_build, "false");
  assert.equal(classify(["README.md"], "", { GITHUB_BASE_REF: "trackmath", GITHUB_HEAD_REF: "x" }).wasm_build, "false");
});

test("size_inputs: an engine source is a gate input, on a track and on master", () => {
  // (a track's pull request with only an engine change was once measured as docs-only: no base record, an empty gate)
  const size = (files: string[], env: Record<string, string>) => classify(files, "", env).size_inputs;
  const intoTrack = { GITHUB_BASE_REF: "track/math", GITHUB_HEAD_REF: "r6" };
  for (const f of ["engine/arith/src/zmat.rs", "engine/poly/src/modp.rs", "wasm/pins.json", "Cargo.lock", "scripts/build-engine.mjs"])
    assert.equal(size([f], intoTrack), "true", f);
  assert.equal(size(["engine/arith/src/zmat.rs"], { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/track/math" }), "true");
  for (const f of ["README.md", "bench/core/run.py", "lib/sagebrush/linalg.py"]) assert.equal(size([f], intoTrack), "false", f);
  // (on master too, for a pull request, a train and a track's pull: size-totals measures the modules the run built.  A
  // train of one engine file skipped it and was rebuilt 19 times for want of its totals: #23336, Dec 24 2026)
  for (const head of ["x", "batch/x", "track/math"]) for (const light of ["", "true"])
    for (const f of ["engine/bigint/src/dashu_impl.rs", "wasm/pins.json", "engine/Cargo.lock", "scripts/build-engine.mjs"])
      assert.equal(size([f], { GITHUB_BASE_REF: "master", GITHUB_HEAD_REF: head, CI_PR_LIGHT: light, CI_PR_FAST_FILE: ".github/pr-ci-fast" }), "true", `${f} ${head} ${light}`);
  // (the CPython package's own Python is in no module)
  for (const f of ["engine/py/python/sagebrush/_x.py", "engine/py/test_audit.py"])
    assert.equal(size([f], { GITHUB_BASE_REF: "master", GITHUB_HEAD_REF: "x" }), "false", f);
});

test("wasm_build: what the modules are built from or handled by builds them on a pull request; every other event builds", () => {
  const build = (files: string[], env: Record<string, string> = {}) => classify(files, "", env).wasm_build;
  for (const f of ["engine/poly/src/lib.rs", "wasm/pins.json", "Cargo.lock", "scripts/build-mp.mjs", "scripts/build-raster.mjs", "scripts/build-skltree.mjs", "scripts/build-algos.mjs",
    "scripts/wasm-fetch.mjs", "scripts/wasm-artifact.mjs", "scripts/wasm-publish.mjs", ".github/actions/wasm-modules/action.yml",
    ".github/workflows/ci.yml"]) {
    assert.equal(build([f]), "true", f);
  }
  for (const f of ["lib/_sage_ffmat.py", "web/notebook/index.ts", "design/notes.md", "src/runtime/engine.ts"]) assert.equal(build([f]), "false", f);
  // (a master or track push publishes its own build, and a push whose run was replaced can hide an engine change
  // from the next)
  assert.equal(build(["lib/_sage_ffmat.py"], { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" }), "true");
  assert.equal(build(["lib/_sage_ffmat.py"], { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/track/math" }), "true");
  assert.equal(build([], { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/master" }), "true");
  assert.equal(build([], { GITHUB_EVENT_NAME: "schedule", GITHUB_REF: "refs/heads/master" }), "true");
});

test("a master push the merge queue already tested (CI_QUEUE_TESTED): every test selection is off but the DEV deploy's gate; the modules' build stays", () => {
  const push = { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" };
  for (const files of [["src/compile.ts"], ["web/notebook/x.ts", "engine/poly/src/lib.rs", "magma-tests/x.m"]]) {
    const o = classify(files, "", { ...push, CI_QUEUE_TESTED: "true" });
    assert.equal(o.queue_tested, "true");
    // (the matrices' contents, read only by jobs now off, and the counts aren't selections; app_build is app.yml's,
    // which a queue-tested push doesn't change; deploy_gate, below)
    const kept = new Set(["shadow_plan", "node_tests_shards", "wasm_build", "queue_tested", "mpmath_backends", "web_sync_shards", "web_runner_shards", "files", "app_build", "pin_commit", "deploy_gate"]);
    for (const [k, v] of Object.entries(o)) if (!kept.has(k)) assert.ok(v === "false" || v === "[]" || v === "", `${files.join()}: ${k}=${v}`);
    assert.equal(o.wasm_build, "true");
    // (the DEV deploy's gate: web-sync's eight hosted and LTI shards, and only those)
    assert.equal(o.deploy_gate, "true");
    assert.deepEqual(JSON.parse(o.web_sync_shards), DEPLOY_GATE_SHARDS);
    // (without it, or not "true", the same push runs the full tier)
    for (const t of [undefined, "false", "1", "TRUE"]) {
      const f = classify(files, "", t === undefined ? push : { ...push, CI_QUEUE_TESTED: t });
      assert.deepEqual([f.queue_tested, f.full, f.node, f.engine_full], ["false", "true", "true", "true"], String(t));
    }
  }
  // (only a master push: a track push, the queue's own run, a pull request ignore it)
  assert.equal(classify(["src/x.ts"], "", { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/track/math", CI_QUEUE_TESTED: "true" }).full, "true");
  assert.equal(classify(["src/x.ts"], "", { CI_QUEUE_TESTED: "true" }).queue_tested, "false");
});

test("the DEV deploy's gate: only a master push whose web-sync is otherwise off; never a full-tier master push, a track push, a pull request, a queue group, the schedule or a dispatch", () => {
  const push = { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" };
  // (a master push in the full tier already runs every shard, the gate's among them)
  for (const files of [["web/sync/doc.ts"], ["README.md"], ["src/compile.ts"]]) {
    const o = classify(files, "", push);
    assert.deepEqual([o.full, o.web, o.deploy_gate], ["true", "true", "false"], files.join());
    for (const s of DEPLOY_GATE_SHARDS) assert.ok(JSON.parse(o.web_sync_shards).includes(s), `${files.join()}: ${s}`);
  }
  const others: Record<string, string>[] = [{ GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/track/math", CI_QUEUE_TESTED: "true" }, { GITHUB_EVENT_NAME: "pull_request", GITHUB_REF: "refs/pull/1/merge" },
    { GITHUB_EVENT_NAME: "merge_group" }, { GITHUB_EVENT_NAME: "schedule", GITHUB_REF: "refs/heads/master" }, { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/master" }];
  for (const env of others)
    for (const files of [["src/compile.ts"], ["wasm/pins.json"]]) assert.equal(classify(files, "", env).deploy_gate, "false", `${files.join()} ${JSON.stringify(env)}`);
  // (ci.yml: the changes job passes it on, and web-sync runs on it as well as on the full tier)
  const yml = readFileSync(join(__dirname, "..", "..", ".github", "workflows", "ci.yml"), "utf8");
  assert.match(yml, /^ {6}deploy_gate: \$\{\{ steps\.paths\.outputs\.deploy_gate \}\}$/m);
  const webSync = yml.slice(yml.indexOf("\n  web-sync:\n"), yml.indexOf("\n  web-sync-ops:\n"));
  assert.match(webSync, /\(\(needs\.changes\.outputs\.web == 'true' && needs\.changes\.outputs\.full == 'true'\) \|\| needs\.changes\.outputs\.deploy_gate == 'true'\)/);
  // (and no other job: the rest of the full tier stays off on a gated push)
  assert.equal(yml.split("needs.changes.outputs.deploy_gate").length - 1, 1);
});

test("master's pin commit (a push to master changing only wasm/pins.json): no test runs again; the modules' build stays", () => {
  const push = { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" };
  const o = classify(["wasm/pins.json"], "", push);
  assert.equal(o.pin_commit, "true");
  const kept = new Set(["shadow_plan", "node_tests_shards", "wasm_build", "pin_commit", "mpmath_backends", "web_sync_shards", "web_runner_shards", "files", "app_build", "queue_tested", "deploy_gate"]);
  for (const [k, v] of Object.entries(o)) if (!kept.has(k)) assert.ok(v === "false" || v === "[]" || v === "", `${k}=${v}`);
  assert.deepEqual([o.wasm_build, o.queue_tested], ["true", "false"]);
  // (a master commit too: the DEV deploy's gate runs)
  assert.equal(o.deploy_gate, "true");
  assert.deepEqual(JSON.parse(o.web_sync_shards), DEPLOY_GATE_SHARDS);
  // (anything besides the pins, a track push, a pull request: the usual selection)
  for (const [files, env] of [[["wasm/pins.json", "src/x.ts"], push], [["wasm/pins.json"], { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/track/math" }], [["wasm/pins.json"], {}]] as const) {
    const f = classify([...files], "", { ...env });
    assert.equal(f.pin_commit, "false", `${files.join()} ${JSON.stringify(env)}`);
    assert.equal(f.engine_smoke, "true", `${files.join()} ${JSON.stringify(env)}`);
  }
});

test("the pin's own merge queue group (its whole diff is wasm/pins.json): no test runs again; the modules' build and check stay", () => {
  const group = { GITHUB_EVENT_NAME: "merge_group" };
  const o = classify(["wasm/pins.json"], "", group);
  assert.equal(o.pin_group, "true");
  const kept = new Set(["shadow_plan", "node_tests_shards", "wasm_build", "pin_commit", "pin_group", "mpmath_backends", "web_sync_shards", "web_runner_shards", "files", "app_build", "queue_tested"]);
  for (const [k, v] of Object.entries(o)) if (!kept.has(k)) assert.ok(v === "false" || v === "[]" || v === "", `${k}=${v}`);
  assert.deepEqual([o.wasm_build, o.pin_commit], ["true", "false"]);
  // (the pins and one other file, a group that deletes or renames them, a pull request or push of the pins: the usual
  // selection, a merge group's full tier included)
  for (const [files, env, full] of [
    [["wasm/pins.json", "src/x.ts"], group, "true"],
    [["wasm/pins.json", "README.md"], group, "true"],
    [["wasm/pins.json", "wasm/pins.old.json"], group, "true"],
    [["wasm/pins.json"], {}, undefined],
    [["wasm/pins.json"], { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" }, undefined],
  ] as const) {
    const f = classify([...files], "", { ...env });
    assert.equal(f.pin_group, "false", `${files.join()} ${JSON.stringify(env)}`);
    if (full) assert.equal(f.full, full, `${files.join()} ${JSON.stringify(env)}`);
  }
  // (stacked: the pin's own diff from base_sha is wasm/pins.json, but the entries below it change source, so its whole
  // diff from master doesn't: the full tier and the census run, since a green head merges every entry under it)
  const target = join(dir, "target.txt");
  writeFileSync(target, "engine/poly/src/lib.rs\nwasm/pins.json\n");
  const stacked = classify(["wasm/pins.json"], "", { ...group, CI_PATHS_TARGET_FILES: target });
  assert.deepEqual([stacked.pin_group, stacked.full, stacked.census, stacked.engine_full], ["false", "true", "true", "true"]);
});

// (Codex on #5927: git quotes a name with a UTF-8 byte in its line output, "web/cocalc/caf\303\251.ipynb" in quotes, so an
// anchored full-tier rule missed it and a light pull request stayed light.  Read NUL-separated, from a real repository:
// a pull request and a push, the push's first commit (no before) too)
test("a changed path with a UTF-8 name is classified by its own name, from a real git history", () => {
  const repo = mkdtempSync(join(tmpdir(), "ci-paths-utf8-"));
  const g = (...args: string[]) => {
    const r = spawnSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.quotePath=true", ...args], { encoding: "utf8", env: gitEnv });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  g("init", "-q");
  writeFileSync(join(repo, "README.md"), "a\n");
  g("add", "-A"); g("commit", "-q", "-m", "one");
  const before = g("rev-parse", "HEAD");
  g("update-ref", "refs/remotes/origin/master", before);
  mkdirSync(join(repo, "web", "cocalc", "fixtures"), { recursive: true });
  writeFileSync(join(repo, "web", "cocalc", "fixtures", "caf\u00e9.ipynb"), "{}\n");
  g("add", "-A"); g("commit", "-q", "-m", "two");
  const sha = g("rev-parse", "HEAD");
  // (git's own line output quotes it: the form the rules never matched)
  assert.match(g("-c", "core.quotePath=true", "diff", "--name-only", before, sha), /^"web\/cocalc\/fixtures\/caf\\303\\251\.ipynb"$/);
  const run = (env: Record<string, string>) => {
    const r = spawnSync(process.execPath, [script], { cwd: repo, encoding: "utf8",
      env: { ...scriptEnv, CI_PATHS_FILES: "", CI_PATHS_TARGET_FILES: "", CI_PR_LABELS: "", CI_PATHS_PINS: "current", GITHUB_SHA: sha, ...env } });
    assert.equal(r.status, 0, r.stderr);
    return Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("=") as [string, string]));
  };
  const pr = run({ GITHUB_EVENT_NAME: "pull_request", GITHUB_BASE_REF: "master", CI_PR_LIGHT: "true" });
  assert.deepEqual([pr.files, pr.full, pr.pr_light], ["1", "true", "false"]);
  // (a push classifies it too: a fixture alone runs no engine smoke, mode or census job; read as the quoted name, an
  // unknown path, it ran them all.  Each push branch: a before, the first push (all-zero before), an unreachable before)
  for (const b of [before, "0000000000000000000000000000000000000000", "1".repeat(40)]) {
    const push = run({ GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/x", GITHUB_EVENT_BEFORE: b });
    assert.deepEqual([push.files, push.engine_smoke, push.modes, push.census, push.engine_cpython], ["1", "false", "false", "false", "false"], b);
  }
});

// (Codex on #10364: with its one change in the tip commit, the unreachable-before row can't tell the branch's diff from
// master's merge-base from the tip commit alone.  Here an earlier commit on the branch changes an engine source with a
// UTF-8 name and the tip only a fixture: the fallback must see both, the reachable before and the first push only the tip)
test("a push with an unreachable before classifies the whole branch since master's merge-base, not just its last commit", () => {
  const repo = mkdtempSync(join(tmpdir(), "ci-paths-unreachable-"));
  const g = (...args: string[]) => {
    const r = spawnSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.quotePath=true", ...args], { encoding: "utf8", env: gitEnv });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  g("init", "-q");
  writeFileSync(join(repo, "README.md"), "a\n");
  g("add", "-A"); g("commit", "-q", "-m", "one");
  g("update-ref", "refs/remotes/origin/master", g("rev-parse", "HEAD"));
  mkdirSync(join(repo, "engine", "poly", "src"), { recursive: true });
  writeFileSync(join(repo, "engine", "poly", "src", "na\u00efve.rs"), "\n");
  g("add", "-A"); g("commit", "-q", "-m", "two");
  const mid = g("rev-parse", "HEAD");
  mkdirSync(join(repo, "web", "cocalc", "fixtures"), { recursive: true });
  writeFileSync(join(repo, "web", "cocalc", "fixtures", "a.ipynb"), "{}\n");
  g("add", "-A"); g("commit", "-q", "-m", "three");
  const sha = g("rev-parse", "HEAD");
  const run = (before: string) => {
    const r = spawnSync(process.execPath, [script], { cwd: repo, encoding: "utf8",
      env: { ...scriptEnv, CI_PATHS_FILES: "", CI_PATHS_TARGET_FILES: "", CI_PR_LABELS: "", CI_PATHS_PINS: "current", GITHUB_SHA: sha,
        GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/track/x", GITHUB_EVENT_BEFORE: before } });
    assert.equal(r.status, 0, r.stderr);
    return Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("=") as [string, string]));
  };
  const unreachable = run("1".repeat(40));
  assert.deepEqual([unreachable.files, unreachable.size_inputs], ["2", "true"]);
  for (const b of [mid, "0".repeat(40)]) {
    const tip = run(b);
    assert.deepEqual([tip.files, tip.size_inputs], ["1", "false"], b);
  }
});

test("the pin group in a real repository: its diff from master's merge-base decides, not its diff from base_sha", () => {
  const repo = mkdtempSync(join(tmpdir(), "ci-paths-repo-"));
  const g = (...args: string[]) => {
    const r = spawnSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8", env: gitEnv });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const commit = (path: string, text: string) => {
    mkdirSync(join(repo, path, ".."), { recursive: true });
    writeFileSync(join(repo, path), text);
    g("add", path);
    g("commit", "-q", "-m", `add ${JSON.stringify(path)}`);
    return g("rev-parse", "HEAD");
  };
  g("init", "-q");
  const master = commit("README.md", "a\n");
  const below = commit("engine/poly/src/lib.rs", "// a queued entry's source change\n");
  const pins = commit("wasm/pins.json", "{}\n");
  const run = (masterTip: string | null, baseRef: string | null = "refs/heads/master") => {
    if (masterTip) g("update-ref", "refs/remotes/origin/master", masterTip);
    else g("update-ref", "-d", "refs/remotes/origin/master");
    const event = join(dirname(repo), `${basename(repo)}-event.json`);
    const group: Record<string, string> = { base_sha: below, head_sha: pins };
    if (baseRef) group.base_ref = baseRef;
    writeFileSync(event, JSON.stringify({ merge_group: group }));
    const r = spawnSync(process.execPath, [script], {
      cwd: repo, encoding: "utf8",
      env: { ...scriptEnv, CI_PATHS_FILES: "", CI_PATHS_TARGET_FILES: "", GITHUB_EVENT_NAME: "merge_group", GITHUB_EVENT_PATH: event,
        GITHUB_SHA: pins, GITHUB_REF: "refs/heads/gh-readonly-queue/master/pr-2-x", CI_PR_LABELS: "", CI_PATHS_PINS: "current" },
    });
    assert.equal(r.status, 0, r.stderr);
    return Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("=") as [string, string]));
  };
  // (stacked on an entry that master doesn't have yet: the whole tier)
  const stacked = run(master);
  assert.deepEqual([stacked.pin_group, stacked.full, stacked.census], ["false", "true", "true"]);
  // (the entry below landed, so master is the group's base: the pins alone, the fast path)
  const alone = run(below);
  assert.deepEqual([alone.pin_group, alone.census], ["true", "false"]);
  // (a queued entry below that adds only a file named one space: its name is read whole, so the group is stacked)
  const spaced = (() => {
    g("checkout", "-q", "-b", "spaced", master);
    const spaceEntry = commit(" ", "x\n");
    const spacePins = commit("wasm/pins.json", "{}\n");
    g("checkout", "-q", "-");
    return { spaceEntry, spacePins };
  })();
  {
    g("update-ref", "refs/remotes/origin/master", master);
    const event = join(dirname(repo), `${basename(repo)}-space-event.json`);
    writeFileSync(event, JSON.stringify({ merge_group: { base_sha: spaced.spaceEntry, head_sha: spaced.spacePins, base_ref: "refs/heads/master" } }));
    g("checkout", "-q", spaced.spacePins);
    const r = spawnSync(process.execPath, [script], {
      cwd: repo, encoding: "utf8",
      env: { ...scriptEnv, CI_PATHS_FILES: "", CI_PATHS_TARGET_FILES: "", GITHUB_EVENT_NAME: "merge_group", GITHUB_EVENT_PATH: event,
        GITHUB_SHA: spaced.spacePins, GITHUB_REF: "refs/heads/gh-readonly-queue/master/pr-3-x", CI_PR_LABELS: "", CI_PATHS_PINS: "current" },
    });
    g("checkout", "-q", pins);
    assert.equal(r.status, 0, r.stderr);
    const o = Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("=") as [string, string]));
    assert.deepEqual([o.pin_group, o.full, o.census], ["false", "true", "true"], "a whitespace-only name below the pins");
  }
  // (a tag named like the target can't stand in for it: a tag origin/master at the queued entry, master below it)
  g("tag", "origin/master", below);
  const shadowed = run(master);
  g("tag", "-d", "origin/master");
  assert.deepEqual([shadowed.pin_group, shadowed.full, shadowed.census], ["false", "true", "true"], "a tag named origin/master");
  // (nor can a tag spelled like the full ref, refs/tags/refs/remotes/origin/master, when the target ref is missing:
  // only the exact ref counts, so there is no fast path)
  g("update-ref", "-d", "refs/remotes/origin/master");
  g("tag", "refs/remotes/origin/master", below);
  {
    const event = join(dirname(repo), `${basename(repo)}-tag-event.json`);
    writeFileSync(event, JSON.stringify({ merge_group: { base_sha: below, head_sha: pins, base_ref: "refs/heads/master" } }));
    const r = spawnSync(process.execPath, [script], {
      cwd: repo, encoding: "utf8",
      env: { ...scriptEnv, CI_PATHS_FILES: "", CI_PATHS_TARGET_FILES: "", GITHUB_EVENT_NAME: "merge_group", GITHUB_EVENT_PATH: event,
        GITHUB_SHA: pins, GITHUB_REF: "refs/heads/gh-readonly-queue/master/pr-4-x", CI_PR_LABELS: "", CI_PATHS_PINS: "current" },
    });
    assert.equal(r.status, 0, r.stderr);
    const o = Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("=") as [string, string]));
    assert.deepEqual([o.pin_group, o.full, o.census], ["false", "true", "true"], "a tag spelled refs/remotes/origin/master");
  }
  g("tag", "-d", "refs/remotes/origin/master");
  // (fails closed: with no origin/master to take a merge-base from, or no base_ref in the event, no fast path, even
  // where the group's own diff from base_sha is the pins alone)
  for (const [tip, baseRef] of [[null, "refs/heads/master"], [below, null]] as const) {
    const unread = run(tip, baseRef);
    assert.deepEqual([unread.pin_group, unread.full, unread.census], ["false", "true", "true"], `${tip} ${baseRef}`);
  }
});

test("latex_budget: a pull request changing the LaTeX group's inputs keeps web-artifacts, light or not; nothing else does", () => {
  for (const files of [["web/latex/split.ts"], ["scripts/latex-group.mjs"], ["web/workspace/paths.ts"], ["web/build.ts"]]) {
    assert.equal(classify(files).latex_budget, "true", files.join());
    assert.equal(classify(files, "", { CI_PR_LIGHT: "true" }).latex_budget, "true", files.join());
  }
  for (const files of [["web/latex/test-latex-units.mjs"], ["web/board/x.ts"], ["design/x.md"]]) assert.equal(classify(files).latex_budget, "false", files.join());
  assert.equal(classify(["web/latex/split.ts"], "", { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" }).latex_budget, "false");
});

test("PR CI light (CI_PR_LIGHT exactly \"true\"): a pull request keeps checks' and the size gate's inputs, the modules' build, its examples, web-browser groups, web-runner, web-export, web-lookalike and engine-cpython", () => {
  const files = ["src/compile.ts", "web/notebook/x.ts", "engine/poly/src/lib.rs", "magma-tests/x.m"];
  const off = classify(files);
  const on = classify(files, "", { CI_PR_LIGHT: "true" });
  assert.equal(on.pr_light, "true");
  assert.equal(off.pr_light, "false");
  // (on: every selection off but the size inputs, which run checks, size-base and the measured gate, and the build)
  // (node_tests: every pull request, light or not; William, Dec 2 2026)
  // (since batch merging, Dec 7 2026: no merge_group run follows, so the affected-only examples, web-browser groups and
  // engine-cpython stay, exactly as an ordinary pull request selects them)
  // (and web-runner, web-export and web-lookalike, each the only job of its `ci:` suites, #6039)
  const affected = ["examples_ids", "examples_matrix", "web_groups", "web_matrix", "web_runner", "web_export", "web_lookalike", "engine_cpython", "engine_smoke"];
  const kept = new Set(["shadow_plan", "size_inputs", "wasm_build", "pr_light", "node_tests", "census", "queue_tested", "mpmath_backends", "web_sync_shards", "web_runner_shards", "files", "docs_only", "app_only", "optional_only", "long", "node_tests_shards", ...affected]);
  for (const [k, v] of Object.entries(on)) if (!kept.has(k)) assert.ok(v === "false" || v === "[]" || v === "", `${k}=${v}`);
  assert.deepEqual([on.size_inputs, on.wasm_build], ["true", off.wasm_build]);
  for (const k of affected) assert.equal(on[k], off[k], k);
  assert.notEqual(on.examples_ids, "[]");
  assert.notEqual(on.web_groups, "[]");
  // (a Rust change keeps the engine's Rust jobs under light, test-only ones included; nothing else does)
  assert.equal(on.engine_smoke, "true");
  for (const f of ["engine/ap/tests/stop.rs", "engine/ap/src/lib.rs", "engine/ap/Cargo.toml", "Cargo.lock", "engine/Cargo.lock"]) {
    const o = classify([f], "", { CI_PR_LIGHT: "true" });
    assert.deepEqual([o.pr_light, o.engine_smoke, o.engine_full], ["true", classify([f]).engine_smoke, "false"], f);
    assert.equal(o.engine_smoke, "true", f);
  }
  for (const f of ["engine/py/test_remote_fd.py", "engine/py/python/sagebrush/x.py", "design/x.md", "src/compile.ts"])
    assert.equal(classify([f], "", { CI_PR_LIGHT: "true" }).engine_smoke, "false", f);
  // (#5267's case: an engine/py/ test alone keeps engine-cpython; #5449's: a src/ change alone keeps its examples)
  assert.equal(classify(["engine/py/test_remote_fd.py"], "", { CI_PR_LIGHT: "true" }).engine_cpython, "true");
  // (engine-clippy has its own flag: engine-cpython's selection off light, never under light)
  assert.equal(classify(["engine/py/test_remote_fd.py"], "", { CI_PR_LIGHT: "true" }).engine_clippy, "false");
  assert.equal(classify(["engine/py/test_remote_fd.py"]).engine_clippy, classify(["engine/py/test_remote_fd.py"]).engine_cpython);
  assert.equal(classify(["engine/py/test_remote_fd.py"]).engine_clippy, "true");
  assert.notEqual(classify(["src/rename.ts"], "", { CI_PR_LIGHT: "true" }).examples_ids, "[]");
  assert.equal(classify(["design/x.md"], "", { CI_PR_LIGHT: "true" }).engine_cpython, "false");
  // (#6039's case: the Gradescope print test, a web-runner suite, its sources or the build, each alone or together, keep
  // web-runner under light, as without; a change selecting no web-runner suite still doesn't)
  const gradescope = ["web/build.ts", "web/notebook/gradescope/test-gradescope-print.mjs", "web/notebook/gradescope/ui.ts"];
  for (const f of [gradescope, ...gradescope.map((g) => [g])]) {
    const o = classify(f, "", { CI_PR_LIGHT: "true" });
    assert.deepEqual([o.pr_light, o.full, o.web_runner], ["true", "false", "true"], f.join());
    assert.equal(classify(f).web_runner, "true", f.join());
  }
  for (const f of ["design/x.md", "engine/py/test_remote_fd.py", "examples/x.md"])
    assert.equal(classify([f], "", { CI_PR_LIGHT: "true" }).web_runner, classify([f]).web_runner, f);
  assert.equal(classify(["engine/py/test_remote_fd.py"], "", { CI_PR_LIGHT: "true" }).web_runner, "false");
  // (the same for the workspace's export and lookalike jobs: the lookalike report's suite, or a workspace source, alone)
  for (const f of ["web/workspace/test-workspace-lookalike.mjs", "web/workspace/agent-tags.ts"]) {
    const o = classify([f], "", { CI_PR_LIGHT: "true" });
    assert.deepEqual([o.pr_light, o.full, o.web_runner, o.web_export, o.web_lookalike], ["true", "false", "true", "true", "true"], f);
  }
  assert.deepEqual(["web_export", "web_lookalike"].map((k) => classify(["web/board/x.ts"], "", { CI_PR_LIGHT: "true" })[k]), ["false", "false"]);
  // (off: unset, "false", "1" or "TRUE" are no switch)
  for (const v of ["false", "1", "TRUE", ""]) assert.deepEqual(classify(files, "", { CI_PR_LIGHT: v }), off, String(v));
  // (a full-ci label, a queue group or a push ignores it)
  assert.equal(classify(files, "full-ci", { CI_PR_LIGHT: "true" }).full, "true");
  // (a full-tier path keeps the full tier under light, as the label does: one row per path family, Dec 7 2026, #5838)
  for (const f of ["web/sync/sync-client.ts", "web/journal/journal.ts", "web/notebook/merge3.ts", "web/share/dialog.ts", "web/csp.ts", "web/safe-html.ts",
    "web/cloud/share/worker.ts", "web/cloud/lti/tool.ts", "web/cloud/sync/server.ts", "web/cloud/keys/worker.ts", "web/cloud/fleet/attest-keys.ts", "web/cocalc/drafts.js", "web/cocalc-entry-worker/wrangler.jsonc",
    "web/workspace/trash.ts", "web/workspace/export/zip.ts", "web/workspace/db.ts", "web/workspace/api.ts", "web/latex/save.ts",
    "web/stall-fetch.js", "web/notebook/runner-worker.js", "web/runner/index.html"]) {
    const o = classify([f], "", { CI_PR_LIGHT: "true" });
    assert.deepEqual([o.pr_light, o.full], ["false", "true"], f);
    assert.deepEqual(o, classify([f]), `${f}: as without light`);
  }
  // (and beside other files too; a path outside every family stays light)
  assert.equal(classify(["src/compile.ts", "web/cloud/fleet/attest-keys.ts"], "", { CI_PR_LIGHT: "true" }).full, "true");
  assert.equal(classify(["web/cloud/fleetwood.ts"], "", { CI_PR_LIGHT: "true" }).pr_light, "true");
  // (#5928's pull request: the fetch broker's sources and their two retry tests select web-sync, light or not)
  for (const env of [{ CI_PR_LIGHT: "true" }, { CI_PR_LIGHT: "false" }]) {
    const o = classify(["web/notebook/runner-worker.js", "web/stall-fetch.js", "web/test-stall-fetch-retry.mjs", "web/test-runner-chunk-retry.mjs"], "", env);
    assert.deepEqual([o.full, o.web], ["true", "true"], JSON.stringify(env));
  }
  // (the broker's other files stay light: the interpreter's side has suites of its own outside the full tier)
  for (const f of ["web/broker-fetch.ts", "web/stall-fetch.md", "web/notebook/runner-worker.test.js"])
    assert.equal(classify([f], "", { CI_PR_LIGHT: "true" }).pr_light, "true", f);
  for (const f of ["web/cocalc-notes.ts", "web/cocalc-entry.ts", "web/cocalc-entry-workers/a.mjs", "web/test-cocalc.mjs"])
    assert.equal(classify([f], "", { CI_PR_LIGHT: "true" }).pr_light, "true", f);
  // (the LaTeX group's inputs are full-tier paths for its size caps only: light keeps web-artifacts for them, #1702)
  assert.deepEqual([classify(["web/latex/split.ts"], "", { CI_PR_LIGHT: "true" }).pr_light, classify(["web/latex/split.ts"], "", { CI_PR_LIGHT: "true" }).latex_budget], ["true", "true"]);
  assert.equal(classify(files, "", { CI_PR_LIGHT: "true", GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" }).full, "true");
  // (a docs-only change runs no checks either way)
  assert.equal(classify(["design/x.md"], "", { CI_PR_LIGHT: "true" }).size_inputs, classify(["design/x.md"]).size_inputs);
});

test("PR CI fast (.github/pr-ci-fast exactly \"true\", named by CI_PR_FAST_FILE): an ordinary pull request runs the gates and node-tests shards 1 and 2 of 8; a train's batch/* pull request, a full-ci label and every other event keep their selection", () => {
  const sw = (v: string) => { const f = join(dir, `pr-ci-fast-${Buffer.from(v).toString("hex")}`); writeFileSync(f, v); return f; };
  const FAST = { CI_PR_FAST_FILE: sw("true\n"), GITHUB_BASE_REF: "master" };
  const files = ["src/compile.ts", "web/notebook/x.ts", "engine/poly/src/lib.rs", "engine/py/test_remote_fd.py", "web/latex/split.ts", "web/sync/sync-client.ts"];
  const off = classify(files, "", { GITHUB_BASE_REF: "master" });
  const on = classify(files, "", FAST);
  assert.deepEqual([on.pr_fast, off.pr_fast], ["true", "false"]);
  // (on: the gates only: census, checks' and the size gate's inputs, the modules' build, node-tests' first shard)
  const kept = new Set(["shadow_plan", "size_inputs", "wasm_build", "pr_fast", "node_tests", "node_tests_shards", "census", "queue_tested", "mpmath_backends", "web_sync_shards", "web_runner_shards", "files", "docs_only", "app_only", "optional_only", "long", "app_build"]);
  // (and engine_smoke: files has a Rust source; and engine_cpython: files has one of the package's tests)
  for (const [k, v] of Object.entries(on)) if (!kept.has(k) && k !== "engine_smoke" && k !== "engine_cpython") assert.ok(v === "false" || v === "[]" || v === "", `${k}=${v}`);
  assert.deepEqual([on.size_inputs, on.wasm_build, on.node_tests, on.census, on.engine_smoke], ["true", off.wasm_build, "true", "true", "true"]);
  // (a Rust change keeps the engine's Rust jobs under fast, and under light and fast together, as an ordinary pull request
  // into master runs; test-only changes included; nothing else does)
  for (const env of [FAST, { ...FAST, CI_PR_LIGHT: "true" }]) {
    for (const f of ["engine/ap/tests/stop.rs", "engine/ap/src/lib.rs", "engine/ap/Cargo.toml", "engine/Cargo.lock"]) {
      const o = classify([f], "", env);
      assert.deepEqual([o.pr_fast, o.engine_smoke, o.engine_full], ["true", "true", "false"], f);
    }
    for (const f of ["engine/py/test_remote_fd.py", "engine/py/python/sagebrush/x.py", "design/x.md", "src/compile.ts"])
      assert.deepEqual([classify([f], "", env).pr_fast, classify([f], "", env).engine_smoke], ["true", "false"], f);
  }
  // (shards 1 and 2, plus the shards test/node-test-paths.json maps these paths to: src/ and web/ sources select the scoped census
  //  parity check's shard, #18511; the exact shards per mapped path are pinned in node-test-shards.test.ts)
  const onShards = JSON.parse(on.node_tests_shards);
  assert.ok(onShards.includes(1) && onShards.includes(2) && onShards.length < 8, on.node_tests_shards);
  assert.equal(off.node_tests_shards, "[1,2,3,4,5,6,7,8]");
  // (a change touching R runs every shard: R's tests, the conf-r-001 module-hash test among them, are spread over all
  // of them, and a shard-1 run let a Rill module change pass alone and fail in each train: #10798, #8234)
  for (const f of ["lib/_rill/frames.py", "lib/_rill/sub/x.py", "rill-tests/access/test_1.R", "test/conformance/r/conf-r-001/runtime-profile.json", "test/rill-conformance-001.test.ts", "test/rill.test.ts", "test/rill-corpus-run.ts", "test/precompile-rill-docstrings.test.ts", "src/rill.ts", "scripts/rill-gates.mjs", "scripts/rill-gates.json", "catalog/rill/base.json"]) {
    for (const set of [[f], ["src/compile.ts", f]]) {
      const o = classify(set, "", FAST);
      assert.deepEqual([o.pr_fast, o.node_tests, o.node_tests_shards], ["true", "true", "[1,2,3,4,5,6,7,8]"], set.join());
    }
  }
  for (const f of ["lib/_rillx.py", "lib/_matlab.py", "test/conformance/python/x.json", "test/rill/x.ts", "web/rill-tests/x.ts", "src/rillx.ts", "src/rill.tsx", "scripts/rillgates.mjs", "catalog/rillx/a.json"])
    assert.notEqual(classify([f], "", FAST).node_tests_shards, "[1,2,3,4,5,6,7,8]", f);
  // (full-tier paths, the LaTeX caps' and the examples' selections all wait for the train)
  assert.equal(off.full, "true");
  for (const k of ["engine_clippy", "latex_budget"]) assert.equal(on[k], "false", k);
  // (app_build under fast: off only where light would turn it off; a full-tier path keeps the desktop build, as under
  // light: Codex's case on #12183, web/workspace/api.ts, whose later full-ci label reruns ci.yml but not app.yml)
  assert.equal(on.app_build, "true", "files with a full-tier path");
  for (const f of ["web/workspace/api.ts", "web/sync/sync-client.ts", "web/cloud/keys/worker.ts"]) {
    assert.deepEqual([classify([f], "", FAST).pr_fast, classify([f], "", FAST).app_build], ["true", "true"], f);
    assert.equal(classify([f], "", FAST).app_build, classify([f], "", { GITHUB_BASE_REF: "master", CI_PR_LIGHT: "true" }).app_build, f);
  }
  for (const f of ["web/index.html", "src/compile.ts", "lib/_sage_matrix.py", "design/x.md"]) assert.equal(classify([f], "", FAST).app_build, "false", f);
  // (app_build: a fast pull request changing the app itself still builds it; full-ci and a train always do)
  assert.equal(classify(["app/src-tauri/src/lib.rs"], "", FAST).app_build, "true");
  assert.equal(classify(files, "full-ci", FAST).app_build, "true");
  assert.equal(classify(files, "", { ...FAST, GITHUB_HEAD_REF: "batch/train-9" }).app_build, "true");
  for (const k of ["examples_ids", "web_groups"]) assert.equal(on[k], "[]", k);
  // (a train's pull request (a batch/* head) is never fast and never light: its run is the full selection; on files an
  // ordinary pull request runs light and fast, so both skips would bite)
  const lightFiles = ["src/compile.ts", "web/notebook/x.ts", "engine/poly/src/lib.rs"];
  const lightOff = classify(lightFiles, "", { GITHUB_BASE_REF: "master" });
  assert.equal(classify(lightFiles, "", { GITHUB_BASE_REF: "master", CI_PR_LIGHT: "true" }).pr_light, "true");
  assert.equal(classify(lightFiles, "", FAST).pr_fast, "true");
  for (const env of [FAST, { ...FAST, CI_PR_LIGHT: "true" }, { GITHUB_BASE_REF: "master", CI_PR_LIGHT: "true" }]) {
    const t = classify(lightFiles, "", { ...env, GITHUB_HEAD_REF: "batch/train-9" });
    assert.deepEqual([t.pr_fast, t.pr_light], ["false", "false"], JSON.stringify(env));
    assert.deepEqual(t, lightOff, JSON.stringify(env));
  }
  assert.equal(classify(files, "", { ...FAST, GITHUB_HEAD_REF: "batch/train-9" }).full, "true");
  // (into master only: a pull request into track/r, or with no base named, keeps today's selection, never fast)
  for (const base of ["track/r", "track/master", "", "Master"]) {
    const o = classify(files, "", { ...FAST, GITHUB_BASE_REF: base });
    assert.equal(o.pr_fast, "false", base);
    assert.deepEqual(o, classify(files, "", { GITHUB_BASE_REF: base }), base);
  }
  // (any other head is fast; the full-ci label still runs everything it selected)
  assert.equal(classify(files, "", { ...FAST, GITHUB_HEAD_REF: "lane/x-batch/y" }).pr_fast, "true");
  assert.deepEqual(classify(files, "full-ci", FAST), classify(files, "full-ci", { GITHUB_BASE_REF: "master" }));
  // (off: no file named, a missing file, or a first line other than exactly "true")
  const offMaster = classify(files, "", { GITHUB_BASE_REF: "master" });
  for (const env of [{} as Record<string, string>, { CI_PR_FAST_FILE: join(dir, "no-such-switch") }, { CI_PR_FAST_FILE: sw("false\n") }, { CI_PR_FAST_FILE: sw("TRUE\n") }, { CI_PR_FAST_FILE: sw("\ntrue\n") }])
    assert.deepEqual(classify(files, "", { ...env, GITHUB_BASE_REF: "master" }), offMaster, JSON.stringify(env));
  for (const v of [" true\n", "true \n", "t rue\n", "\ttrue\n"]) assert.equal(classify(files, "", { CI_PR_FAST_FILE: sw(v), GITHUB_BASE_REF: "master" }).pr_fast, "false", JSON.stringify(v));
  for (const v of ["true", "true\r\nx", "true\nfalse\n"]) assert.equal(classify(files, "", { CI_PR_FAST_FILE: sw(v), GITHUB_BASE_REF: "master" }).pr_fast, "true", JSON.stringify(v));
  // (a push, a dispatch and the schedule ignore it)
  for (const [event, ref] of [["push", "refs/heads/master"], ["workflow_dispatch", "refs/heads/master"], ["schedule", "refs/heads/master"]]) {
    const o = classify(files, "", { ...FAST, GITHUB_EVENT_NAME: event, GITHUB_REF: ref });
    assert.deepEqual(o, classify(files, "", { GITHUB_EVENT_NAME: event, GITHUB_REF: ref }), event);
    assert.equal(o.node_tests_shards, "[1,2,3,4,5,6,7,8]", event);
  }
  // (the checked-in switch is well formed, and ci.yml names it)
  const root = join(__dirname, "..", "..");
  assert.match(readFileSync(join(root, ".github", "pr-ci-fast"), "utf8").split("\n")[0].replace(/[ \t\r]/g, ""), /^(?:true|false)$/);
  const yml = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8");
  assert.match(yml, /\n          CI_PR_FAST_FILE: \.github\/pr-ci-fast\n/);
  assert.match(yml, /\n        shard: \$\{\{ fromJSON\(needs\.changes\.outputs\.node_tests_shards\) \}\}\n/);
  assert.match(yml, /quarantine\.mjs run --shard \$\{\{ matrix\.shard \}\}\/8 -- /);
  // (the aggregate reports ci-fast under fast, ci otherwise: a fast run never satisfies master's required ci)
  assert.match(yml, /\n      pr_fast: \$\{\{ steps\.paths\.outputs\.pr_fast \}\}\n/);
  const ciJob = yml.split("\n  ci:\n")[1].split(/\n  [a-z][a-z0-9-]*:\n/)[0];
  assert.match(ciJob, /^(    #.*\n)*    name: \$\{\{ needs\.changes\.outputs\.pr_fast == 'true' && 'ci-fast' \|\| 'ci' \}\}\n    if: always\(\)/);
  assert.match(ciJob, /\n      - changes\n/);
});

test("app_build: a light pull request builds the desktop app only when it changes app/, the pins or app.yml; everything else always", () => {
  assert.equal(classify(["web/index.html"], "", { CI_PR_LIGHT: "true" }).app_build, "false");
  assert.equal(classify(["app/src-tauri/src/lib.rs"], "", { CI_PR_LIGHT: "true" }).app_build, "true");
  assert.equal(classify(["web/index.html"]).app_build, "true");
  assert.equal(classify(["web/index.html"], "full-ci", { CI_PR_LIGHT: "true" }).app_build, "true");
  assert.equal(classify(["web/index.html"], "", { CI_PR_LIGHT: "true", GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" }).app_build, "true");
});

test("node-tests (with the former engine-node) runs on every pull request (William, Dec 2 2026), light or not, docs-only too; elsewhere it follows node and engine_full", () => {
  const run = (event: string, ref: string, files: string, env: Record<string, string> = {}) => {
    const list = join(dir, "files.txt");
    writeFileSync(list, files);
    const r = spawnSync(process.execPath, [script], { encoding: "utf8", env: { ...process.env, CI_PATHS_FILES: list, GITHUB_EVENT_NAME: event, GITHUB_REF: ref, CI_PR_LABELS: "", CI_LONG: "", CI_PR_LIGHT: "", CI_QUEUE_TESTED: "", CI_PATHS_PINS: "current", ...env } });
    assert.equal(r.status, 0, r.stderr);
    return Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("=") as [string, string]));
  };
  for (const [files, env] of [
    ["README.md\ndesign/notes.md\n", {}],
    ["engine/poly/src/lib.rs\n", {}],
    ["web/board/board.ts\n", {}],
    ["lib/_sage_ffmat.py\n", { CI_PR_LIGHT: "true" }],
  ] as const) {
    const o = run("pull_request", "refs/pull/1/merge", files, env);
    assert.equal(o.node_tests, "true", files);
  }
  // (the census job too, on every pull request, light or not, docs-only included; the coordinator, Dec 3 2026)
  for (const [files, env] of [["README.md\n", {}], ["web/workspace/test-x.mjs\n", { CI_PR_LIGHT: "true" }], ["engine/arith/tests/x_alloc.rs\n", { CI_PR_LIGHT: "true" }]] as const)
    assert.equal(run("pull_request", "refs/pull/1/merge", files, env).census, "true", files);
  // (elsewhere it follows its paths: a docs-only push to a branch doesn't run it)
  assert.equal(run("push", "refs/heads/feature", "README.md\n", { GITHUB_EVENT_BEFORE: "" }).census, "false");
  // (a docs-only pull request still selects no other suite)
  const docs = run("pull_request", "refs/pull/1/merge", "README.md\n");
  assert.equal(docs.node, "false");
  assert.equal(docs.engine_full, "false");
  // (a master push of the queue-tested commit, and the pin's own group: neither, as node and engine_full)
  for (const o of [
    run("push", "refs/heads/master", "lib/_sage_ffmat.py\n", { CI_QUEUE_TESTED: "true" }),
    run("merge_group", "refs/heads/gh-readonly-queue/master/pr-1-x", "wasm/pins.json\n"),
  ]) {
    assert.equal(o.node_tests, String(o.node === "true" || o.engine_full === "true"));
  }
  // (a plain master push follows node and engine_full)
  const push = run("push", "refs/heads/master", "README.md\n");
  assert.equal(push.node_tests, String(push.node === "true" || push.engine_full === "true"));
  // (a merge group with an engine change: engine_full alone selects it, as the former engine-node)
  const engine = run("merge_group", "refs/heads/gh-readonly-queue/master/pr-1-x", "engine/poly/src/lib.rs\n");
  assert.equal(engine.engine_full, "true");
  assert.equal(engine.node_tests, "true");
});

test("node-tests passes the full-tier selection to the scipy long ratchet", () => {
  const workflow = readFileSync(join(__dirname, "../..", ".github/workflows/ci.yml"), "utf8");
  const job = workflow.split("\n  node-tests:\n")[1]?.split(/\n  [a-z][a-z0-9-]*:\n/)[0];
  assert.ok(job, "node-tests job exists");
  const step = job.split("- name: Node tests,")[1]?.split(/\n      - /)[0];
  assert.match(step ?? "", /^          SAGEBRUSH_FULL_TIER: \$\{\{ needs\.changes\.outputs\.full \}\}$/m);
});

// The path-aware plan, shadow only (Dec 10 2026): a pull request whose every path is mapped gets its exact jobs; one
// unmapped path keeps today's selection; nothing else in the outputs changes with it.
test("shadow plan: mapped paths give their jobs plus the gates; an unmapped path keeps today's selection", () => {
  const plan = (files: string[], env: Record<string, string> = {}) => JSON.parse(classify(files, "", env).shadow_plan);
  const m = plan(["lib/_matlab_numeric.py", "lib/numpy/core.py"]);
  assert.equal(m.mapped, true);
  assert.deepEqual(m.rules, ["matlab", "numpy"]);
  assert.deepEqual(m.would_run, ["census", "changes", "checks", "ci", "conformance", "language-node", "node-tests", "records", "size-base", "size-gate", "size-totals"]);
  // (each rule alone, exactly, so a rule that loses a job fails here (Codex on #10082))
  assert.deepEqual(plan(["lib/numpy/core.py"]).would_run, ["census", "changes", "checks", "ci", "conformance", "language-node", "node-tests", "records", "size-base", "size-gate", "size-totals"]);
  assert.deepEqual(plan(["lib/_matlab_numeric.py"]).would_run, ["census", "changes", "checks", "ci", "conformance", "language-node", "node-tests", "records", "size-base", "size-gate", "size-totals"]);
  assert.deepEqual(plan(["web/latex/x.ts"]).would_run, ["census", "changes", "checks", "ci", "records", "size-base", "size-gate", "size-totals", "web-artifacts", "web-artifacts-files", "web-browser"]);
  // (a changed WebKit suite keeps webkit (Codex on #10082))
  assert.ok(plan(["web/latex/test-latex-webkit-wrap.mjs"]).would_run.includes("webkit"));
  assert.ok(!plan(["web/latex/x.ts"]).would_run.includes("webkit"));
  assert.ok(m.would_skip.includes("web-browser") && m.would_skip.includes("engine-rust") && !m.would_skip.includes("node-tests"));
  const l = plan(["web/latex/x.ts", "articles/latex/a.md", "bench/latex/run.mjs"]);
  assert.deepEqual(l.rules, ["latex"]);
  assert.ok(l.would_run.includes("web-browser") && l.would_run.includes("web-artifacts") && l.would_run.includes("web-artifacts-files") && !l.would_run.includes("node-tests"));
  assert.deepEqual(plan(["lib/_sage_matrix.py"]).would_run, ["census", "changes", "checks", "ci", "conformance", "engine-cpython", "language-node", "node-tests", "records", "size-base", "size-gate", "size-totals"]);
  const u = plan(["lib/_matlab.py", "README.md"]);
  assert.equal(u.mapped, false);
  assert.equal(u.would_run, "all");
  assert.deepEqual(u.unmapped, ["README.md"]);
  assert.equal(plan(["lib/_matlab.py"], { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" }).mapped, false, "only a pull request gets a plan");
  // (review on #10082: rules are anchored at the start and at their own directory; no changed path is no plan)
  assert.equal(plan(["lib/_sympy/x.py"]).mapped, false);
  assert.equal(plan(["x/lib/_matlab.py"]).mapped, false);
  assert.equal(plan(["lib/_sympy/x.py"]).would_run, "all");
  // (an unmapped name, written to the step summary in a code span, keeps only path characters (review on #10082))
  assert.deepEqual(plan(["lib/_matlab.py", "docs/a`b c.md"]).unmapped, ["docs/a?b?c.md"]);
  // (records and size-gate: GitHub-run required checks, always kept)
  assert.ok(m.would_run.includes("records") && m.would_run.includes("size-gate"));
});

test("shadow plan: no changed paths is no plan (review on #10082)", () => {
  assert.deepEqual(JSON.parse(classify([]).shadow_plan), { mapped: false, why: "no changed paths" });
  assert.equal(classify([], "", { CI_PATH_AWARE: "true" }).plan_skip, "");
});

// The plan, live (path-aware CI (b)): .github/pr-ci-path-aware's first line exactly "true" turns it on; a mapped pull
// request then skips the plan's would_skip jobs (the builds aside); off, full-ci, an unmapped or full-tier path, or a
// push: plan_skip is empty, today's selection exactly.
test("live plan: plan_skip only under the switch, for a mapped pull request; never the builds; never more than would_skip", () => {
  const files = ["lib/_matlab_numeric.py"];
  const on = classify(files, "", { CI_PATH_AWARE: "true" });
  const skip = on.plan_skip;
  assert.ok(skip.startsWith(",") && skip.endsWith(","), JSON.stringify(skip));
  const names = skip.slice(1, -1).split(",");
  const p = JSON.parse(on.shadow_plan);
  const never = ["wasm-modules", "engine-wasm", "examples", "examples-census", "web-browser", "webkit"];
  assert.deepEqual(names, p.would_skip.filter((j: string) => !never.includes(j)));
  assert.ok(names.includes("engine-rust") && names.includes("web-runner"));
  for (const kept of ["node-tests", "language-node", "conformance", "records", "size-gate", "checks", "census", "ci", ...never]) assert.ok(!names.includes(kept), kept);
  // (everything else in the outputs is the same as with the switch off)
  const off = classify(files);
  assert.equal(off.plan_skip, "");
  const { plan_skip: a, ...restOn } = on;
  const { plan_skip: b, ...restOff } = off;
  assert.deepEqual(restOn, restOff);
  for (const v of ["false", "1", "TRUE", " true", ""]) assert.equal(classify(files, "", { CI_PATH_AWARE: v }).plan_skip, "", String(v));
  assert.equal(classify(files, "full-ci", { CI_PATH_AWARE: "true" }).plan_skip, ",engine-native,", "full-ci: no plan; only the native rule skips engine-native (ruling (d), test/ci-paths-native.test.ts)");
  assert.equal(classify([...files, "README.md"], "", { CI_PATH_AWARE: "true" }).plan_skip, "", "an unmapped path");
  assert.equal(classify([...files, ".github/pr-ci-path-aware"], "", { CI_PATH_AWARE: "true" }).plan_skip, "", "the switch itself is unmapped");
  assert.equal(classify(files, "", { CI_PATH_AWARE: "true", GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" }).plan_skip, "", "a push");
  // (bench/latex/ selects the modules' build, which web-browser reads: the build is never skipped)
  const latex = classify(["bench/latex/run.mjs"], "", { CI_PATH_AWARE: "true" });
  assert.equal(latex.wasm_build, "true");
  assert.ok(latex.plan_skip.length > 0 && !latex.plan_skip.includes(",wasm-modules,"));
  // (Codex on #11957: the per-file selections stay today's, light on or off: a lib/numpy/ change keeps its selected
  //  examples and browser groups and language-node; a p-adic change keeps the WebKit worker test that imports it)
  for (const light of ["true", "false"]) {
    for (const f of ["lib/numpy/linalg.py", "lib/_sage_matrix.py", "lib/_matlab_numeric.py", "lib/_sage_padic_lseries.py"]) {
      const o = classify([f], "", { CI_PATH_AWARE: "true", CI_PR_LIGHT: light });
      const skip = o.plan_skip.slice(1, -1).split(",");
      assert.ok(o.plan_skip.length > 0, `${f} (light ${light}) is mapped`);
      for (const j of ["examples", "examples-census", "web-browser", "webkit", "language-node", "node-tests", "conformance"]) assert.ok(!skip.includes(j), `${f} (light ${light}) keeps ${j}`);
    }
  }
  // (a full-tier run gets no plan: web/latex/editor.ts with light off is full=true (Codex on #11957))
  const fullLatex = classify(["web/latex/editor.ts"], "", { CI_PATH_AWARE: "true", CI_PR_LIGHT: "false" });
  assert.equal(fullLatex.full, "true");
  assert.equal(fullLatex.plan_skip, "");
});

test("live plan: ci.yml guards every skippable job by its exact name, and only those; the switch is checked in and off", () => {
  const yml = readFileSync(join(__dirname, "..", "..", ".github", "workflows", "ci.yml"), "utf8");
  const src = readFileSync(join(__dirname, "..", "..", "scripts", "ci-paths.mjs"), "utf8");
  const listed = (from: string, to: string) => [...src.slice(src.indexOf(from), src.indexOf(to)).matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]);
  const always = new Set(listed("export const SHADOW_ALWAYS", "export const SHADOW_MAP"));
  const all = listed("export const SHADOW_JOBS", "export function shadowPlan");
  const never = new Set(["wasm-modules", "engine-wasm", "examples", "examples-census", "web-browser", "webkit"]);
  const body = yml.split("\njobs:\n")[1];
  const ifOf = (job: string) => body.split(`\n  ${job}:\n`)[1]?.split(/\n  [a-z][a-z0-9-]*:\n/)[0].match(/^ {4}if: (.*)$/m)?.[1] ?? "";
  for (const j of all) {
    const guard = `!contains(needs.changes.outputs.plan_skip, ',${j},')`;
    if (always.has(j) || never.has(j)) assert.ok(!ifOf(j).includes("plan_skip"), `${j} is never skipped by a plan`);
    else {
      assert.ok(ifOf(j).startsWith("${{ " + guard + " && ("), `${j}: ${ifOf(j).slice(0, 120)}`);
      assert.ok(ifOf(j).endsWith(") }}"), j);
      // (a job named by the guard needs changes directly, or needs.changes isn't in its context)
      const needs = body.split(`\n  ${j}:\n`)[1].match(/^ {4}needs: (.*)$/m)?.[1] ?? "";
      assert.match(needs, /(^|[\[ ,])changes([,\] ]|$)/, `${j} needs changes`);
    }
  }
  // (only a CR is dropped from the switch's first line: " true" or "tr ue" stays off (Codex on #11957))
  assert.match(yml, /CI_PATH_AWARE="\$\(head -n 1 \.github\/pr-ci-path-aware 2>\/dev\/null \| tr -d '\\r'\)" node scripts\/ci-paths\.mjs >> "\$GITHUB_OUTPUT"/);
  const read = (line: string) => spawnSync("bash", ["-c", `printf '%s\\n' "$1" | head -n 1 | tr -d '\\r'`, "x", line], { encoding: "utf8" }).stdout.replace(/\n$/, "");
  for (const [line, want] of [["true", "true"], ["true\r", "true"], [" true", " true"], ["tr ue", "tr ue"], ["true ", "true "]]) assert.equal(read(line), want, JSON.stringify(line));
  for (const v of [" true", "tr ue", "true "]) assert.equal(classify(["lib/_matlab.py"], "", { CI_PATH_AWARE: v }).plan_skip, "", JSON.stringify(v));
  assert.equal(readFileSync(join(__dirname, "..", "..", ".github", "pr-ci-path-aware"), "utf8"), "false\n");
});

test("shadow plan: shadow only, today's selection is still output beside it", () => {
  const files = ["lib/_matlab_numeric.py"];
  const withPlan = classify(files);
  const { shadow_plan, ...rest } = withPlan;
  assert.ok(shadow_plan);
  // (the same selection as the classification without the plan key: its suites are today's)
  assert.equal(rest.node_tests, "true");
  assert.equal(rest.census, "true");
});

test("shadow plan: ci.yml logs it in the changes job, for pull requests, through env (no expression in the script)", () => {
  const yml = readFileSync(join(__dirname, "..", "..", ".github", "workflows", "ci.yml"), "utf8");
  assert.match(yml, /- name: the path-aware plan, logged[^\n]*\n\s+if: github\.event_name == 'pull_request'\n\s+env:\n\s+SHADOW_PLAN: \$\{\{ steps\.paths\.outputs\.shadow_plan \}\}\n\s+PLAN_SKIP: \$\{\{ steps\.paths\.outputs\.plan_skip \}\}\n(?:\s+#[^\n]*\n)*\s+continue-on-error: true\n\s+run: printf 'shadow_plan `%s`\\n\\nplan_skip `%s`\\n' "\$SHADOW_PLAN" "\$\{PLAN_SKIP:-none\}" \| tee -a "\$GITHUB_STEP_SUMMARY" \|\| true$/m);
  // (every job the plan names, run or skip, is a ci.yml job: a renamed job can't silently drop out of the plan)
  const jobs = new Set([...yml.split("\njobs:\n")[1].matchAll(/^ {2}([a-z0-9-]+):$/gm)].map((m) => m[1]));
  const src = readFileSync(join(__dirname, "..", "..", "scripts", "ci-paths.mjs"), "utf8");
  const named = [...src.slice(src.indexOf("export const SHADOW_ALWAYS"), src.indexOf("export function shadowPlan")).matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]);
  const ruleNames = new Set(["matlab", "numpy", "sage", "latex", "latex-webkit"]);
  const jobNames = named.filter((n) => !ruleNames.has(n));
  assert.ok(jobNames.length > 30);
  for (const j of jobNames) assert.ok(jobs.has(j), `${j} is not a ci.yml job`);
  // (and the other way: every ci.yml job a pull request can run is in the plan, run or skip, so none is silently
  //  omitted, as "ci" was (Codex on #10082); the rest run only on master, a dispatch, the schedule or the long tier)
  const notOnPr = new Set(["newest-publish", "wasm-publish", "newest-pins", "wasm-pins", "newest-stamp", "core-api-stamp", "core-api-surface",
    "nightly-red", "export-controls", "lookalike-controls"]);
  const plan = JSON.parse(classify(["lib/numpy/core.py"]).shadow_plan);
  const covered = new Set([...plan.would_run, ...plan.would_skip]);
  for (const j of jobs) if (!notOnPr.has(j)) assert.ok(covered.has(j), `${j} is in neither would_run nor would_skip`);
});

test("the browser cloud core's job runs on its own paths, light or fast, and on the full tier (sagebrush#14525)", () => {
  for (const f of ["cloud-core/src/tree.rs", "cloud-core/Cargo.lock", "scripts/build-cloud-core.mjs", "web/workspace/cloud-core-wasm.ts",
    "web/workspace/cloud-core.ts", "web/workspace/cloud-core-mock.ts", "web/workspace/test-cloud-core-mock.mjs"]) {
    assert.equal(classify([f]).cloud_core, "true", f);
    assert.equal(classify([f], "", { CI_PR_LIGHT: "true" }).cloud_core, "true", `${f}, light`);
  }
  for (const f of ["web/workspace/cloud-volume.ts", "engine/nd/src/lib.rs", "README.md"]) assert.equal(classify([f]).cloud_core, "false", f);
  // (a full-tier pull request runs it too)
  const fullTier = classify(["web/cloud/sync/test-cloud.mjs"]);
  assert.deepEqual([fullTier.full, fullTier.cloud_core], ["true", "true"]);
  assert.equal(classify(["README.md"], "", { GITHUB_EVENT_NAME: "schedule", GITHUB_REF: "refs/heads/master" }).cloud_core, "true", "the schedule's full tier");
  // (the build's shared helper: build-cloud-core.mjs imports it, so a change to it alone runs the job, fast and in a train too)
  assert.equal(classify(["scripts/install-engine-wasm.mjs"]).cloud_core, "true", "install-engine-wasm.mjs");
  assert.equal(classify(["scripts/install-engine-wasm.mjs"], "", { GITHUB_EVENT_NAME: "merge_group" }).cloud_core, "true", "install-engine-wasm.mjs, merge group");
  // (PR CI fast: the switch on and a pull request to master; pr_fast really is on, and the job still runs, its suites included)
  const fastSwitch = join(dir, "pr-ci-fast-cloud-core");
  writeFileSync(fastSwitch, "true\n");
  const FAST = { CI_PR_FAST_FILE: fastSwitch, GITHUB_BASE_REF: "master" };
  for (const f of ["cloud-core/src/tree.rs", "scripts/build-cloud-core.mjs", "scripts/install-engine-wasm.mjs", "web/workspace/cloud-core-wasm.ts",
    "web/workspace/test-cloud-core-mock.mjs", "web/workspace/test-cloud-core-interop.mjs"]) {
    const o = classify([f], "", FAST);
    assert.deepEqual([o.pr_fast, o.cloud_core], ["true", "true"], `${f}, fast`);
  }
  assert.deepEqual([classify(["README.md"], "", FAST).pr_fast, classify(["README.md"], "", FAST).cloud_core], ["true", "false"], "README.md, fast");
  // (never a queue-tested master push, a pin commit's push or a pin group, though each is otherwise the full tier)
  const push = { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" };
  assert.equal(classify(["cloud-core/src/tree.rs"], "", push).cloud_core, "true", "a master push runs it");
  const queued = classify(["cloud-core/src/tree.rs"], "", { ...push, CI_QUEUE_TESTED: "true" });
  assert.deepEqual([queued.queue_tested, queued.cloud_core], ["true", "false"], "a queue-tested head");
  const pinPush = classify(["wasm/pins.json"], "", push);
  assert.deepEqual([pinPush.pin_commit, pinPush.cloud_core], ["true", "false"], "a pin commit's push");
  const pinGroup = classify(["wasm/pins.json"], "", { GITHUB_EVENT_NAME: "merge_group" });
  assert.deepEqual([pinGroup.pin_group, pinGroup.cloud_core], ["true", "false"], "a pin group");
});

// A Sage-library change keeps engine-cpython, on a fast pull request and under the live plan: engine/py/test_audit.py
// pins Sage behaviour of lib/_sage*.py and lib/sage_all.py, which only trains ran before (#6665 and #15515 each broke
// two trains that way)
test("a Sage-library change keeps engine-cpython (test_audit.py) on a fast pull request and in the live plan", () => {
  const sw = join(dir, "pr-ci-fast-sage-audit");
  writeFileSync(sw, "true\n");
  const FAST = { CI_PR_FAST_FILE: sw, GITHUB_BASE_REF: "master" };
  for (const f of ["lib/_sage_mpoly.py", "lib/sage_all.py", "engine/py/test_audit.py"]) {
    const o = classify([f], "", FAST);
    assert.deepEqual([o.pr_fast, o.engine_cpython, o.engine_clippy], ["true", "true", "false"], f);
    for (const env of [{ CI_PATH_AWARE: "true" }, { ...FAST, CI_PATH_AWARE: "true" }]) {
      const p = classify([f], "", env);
      assert.equal(p.engine_cpython, "true", `${f} ${JSON.stringify(env)}`);
      assert.ok(!p.plan_skip.includes(",engine-cpython,"), `${f} ${JSON.stringify(env)}: ${p.plan_skip}`);
    }
  }
  // (other library changes on a fast pull request still leave engine-cpython to the train)
  for (const f of ["lib/_matlab.py", "lib/numpy/linalg.py", "src/compile.ts"]) assert.equal(classify([f], "", FAST).engine_cpython, "false", f);
});

// The package's own files keep engine-cpython on a fast pull request: only that job runs its tests, test_pairing.py's
// check that every engine/py/test_*.py is in a list among them (Codex on #25001: modsym.py or mp.rs alone skipped it)
test("a change to the CPython package itself keeps engine-cpython on a fast pull request; its copies of lib/ don't", () => {
  const sw = join(dir, "pr-ci-fast-package");
  writeFileSync(sw, "true\n");
  const FAST = { CI_PR_FAST_FILE: sw, GITHUB_BASE_REF: "master" };
  for (const f of ["engine/py/python/sagebrush/modsym.py", "engine/py/python/sagebrush/remote/fd.py", "engine/py/src/mp.rs", "engine/py/Cargo.toml",
    "engine/py/pyproject.toml", "engine/py/test_pairing.py", "engine/py/test_new.py", "engine/py/test_remote_dpop_cases.json"])
    for (const env of [FAST, { ...FAST, CI_PR_LIGHT: "true" }, { ...FAST, CI_PR_LIGHT: "true", CI_PATH_AWARE: "true" }]) {
      const o = classify([f], "", env);
      assert.deepEqual([o.pr_fast, o.engine_cpython, o.engine_clippy], ["true", "true", "false"], `${f} ${JSON.stringify(env)}`);
      assert.ok(!o.plan_skip.includes(",engine-cpython,"), `${f}: ${o.plan_skip}`);
    }
  // (the copies scripts/sync-python-package.sh writes, a page, and the rest of the engine wait for the train; a batch runs them)
  const waits = ["engine/py/python/sagebrush/_sagelib/_matlab.py", "engine/py/python/sagebrush/_sagelib/docs-index-python.json", "engine/py/README.md", "engine/poly/src/lib.rs", "engine/pyx/a.rs"];
  for (const f of waits) {
    assert.equal(classify([f], "", FAST).engine_cpython, "false", f);
    assert.equal(classify([f], "", { ...FAST, GITHUB_HEAD_REF: "batch/x" }).engine_cpython, "true", f);
  }
  assert.equal(classify([...waits, "engine/py/test_new.py"], "", FAST).engine_cpython, "true", "one of the package's files among them");
});
