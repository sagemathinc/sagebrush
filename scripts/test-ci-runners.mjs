// ci: checks.3 order=146
// Which runner each job takes (William, Nov 22 2026: self-hosted runners labelled sagebrush-ci, the repository variable
// SB_CI_RUNNER their switch; @sagebrush's ruling on astra4's review of the runner plan).  Every workflow is read as
// GitHub reads it, and every job's runs-on evaluated for every event:
// - with SB_CI_RUNNER set, exactly the jobs scripts/ci-runner-jobs.json names take it, and only for a merge-queue group
//   or a push to master (not a track: track branches have no ruleset, SEC Nov 28 2026); every pull request (this repository's too, a fork's, a deleted fork's), the
//   schedule and a dispatch stay on GitHub's runners; wasm-modules stays there on master's push (wasm-publish
//   publishes its modules);
// - no named job holds a secret, an environment, an OIDC token or a write permission; the jobs not named (wasm-publish,
//   wasm-pins, macOS, Windows) don't move; no other workflow names the variable;
// - with SB_CI_RUNNER unset, every job runs where it ran before (vars.CI_RUNNER, else GitHub's).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dir = join(root, ".github", "workflows");
const parse = (file) => JSON.parse(execFileSync("bun", ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))", file], { encoding: "utf8" }));
const spec = JSON.parse(readFileSync(join(root, "scripts", "ci-runner-jobs.json"), "utf8"));
let n = 0;

// ---- the list itself
assert.equal(spec.repository, "sagemathinc/sagebrush");
assert.equal(spec.workflow, ".github/workflows/ci.yml");
assert.deepEqual(spec.events, ["merge_group", "push refs/heads/master"]);
assert.deepEqual(spec.not_for, { "wasm-modules": ["push refs/heads/master"] });
assert.deepEqual(spec.jobs, [...new Set(spec.jobs)].sort(), "the jobs, sorted, once each");
n += 5;

const T = "vars.SB_CI_RUNNER != '' && (github.event_name == 'merge_group' || (github.event_name == 'push' && github.ref == 'refs/heads/master'))";
const TW = "vars.SB_CI_RUNNER != '' && github.event_name == 'merge_group'";
// (wasm-modules: GitHub's runner on this repository's master push before either variable is read, design/wasm-artifacts.md
// section 13: that push's modules are the ones published and pinned)
const MW = "github.repository == 'sagemathinc/sagebrush' && github.event_name == 'push' && github.ref == 'refs/heads/master' && 'ubuntu-24.04'";
const RULE = { default: `\${{ ${T} && vars.SB_CI_RUNNER || vars.CI_RUNNER || 'ubuntu-24.04' }}`, "wasm-modules": `\${{ ${MW} || ${TW} && vars.SB_CI_RUNNER || vars.CI_RUNNER || 'ubuntu-24.04' }}` };

// ---- an evaluator of exactly these expressions (GitHub's && and || yield an operand, as JavaScript's do)
function runner(expr, ctx) {
  const m = /^\$\{\{\s*([\s\S]*?)\s*\}\}$/.exec(expr);
  if (!m) return expr;
  let e = m[1];
  const strings = [];
  e = e.replace(/'((?:[^']|'')*)'/g, (_, s) => `__S${strings.push(s.replace(/''/g, "'")) - 1}__`);
  e = e.replace(/vars\.([A-Z_]+)/g, (_, k) => `v[${JSON.stringify(k)}]`).replace(/github\.(event_name|ref|repository)\b/g, (_, k) => `c.${k}`).replace(/\bstartsWith\(/g, "sw(");
  if (/\b(?!v\b|c\b|sw\b)[A-Za-z_]\w*\s*[.(]/.test(e.replace(/\bc\.(event_name|ref|repository)\b/g, ""))) throw new Error(`an expression this evaluator doesn't model: ${expr}`);
  e = e.replace(/__S(\d+)__/g, (_, i) => JSON.stringify(strings[Number(i)]));
  const sw = (a, b) => String(a ?? "").toLowerCase().startsWith(String(b).toLowerCase());
  return Function("c", "v", "sw", `return (${e});`)({ repository: "sagemathinc/sagebrush", ...ctx }, { SB_CI_RUNNER: "", CI_RUNNER: "", ...ctx.vars }, sw);
}
const EVENTS = {
  "merge_group": [{ event_name: "merge_group", ref: "refs/heads/gh-readonly-queue/master/pr-1-abc" }, "trusted"],
  "push master": [{ event_name: "push", ref: "refs/heads/master" }, "master"],
  "push track": [{ event_name: "push", ref: "refs/heads/track/math" }, "hosted"],
  "push other branch": [{ event_name: "push", ref: "refs/heads/feature" }, "hosted"],
  "push tag": [{ event_name: "push", ref: "refs/tags/app-v0.9.0" }, "hosted"],
  "pull_request (this repository)": [{ event_name: "pull_request", ref: "refs/pull/1/merge" }, "hosted"],
  "pull_request into a track": [{ event_name: "pull_request", ref: "refs/pull/2/merge" }, "hosted"],
  "pull_request_target": [{ event_name: "pull_request_target", ref: "refs/heads/master" }, "hosted"],
  "schedule": [{ event_name: "schedule", ref: "refs/heads/master" }, "hosted"],
  "workflow_dispatch on master": [{ event_name: "workflow_dispatch", ref: "refs/heads/master" }, "hosted"],
  "workflow_run": [{ event_name: "workflow_run", ref: "refs/heads/master" }, "hosted"],
  "a lookalike ref": [{ event_name: "push", ref: "refs/heads/master-x" }, "hosted"],
  "a lookalike track": [{ event_name: "push", ref: "refs/heads/tracking/x" }, "hosted"],
};

for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort()) {
  const text = readFileSync(join(dir, file), "utf8");
  if (`.github/workflows/${file}` !== spec.workflow) {
    assert.ok(!text.includes("SB_CI_RUNNER"), `${file} doesn't name SB_CI_RUNNER`);
    n++;
    continue;
  }
  const w = parse(join(dir, file));
  const routed = [];
  for (const [name, job] of Object.entries(w.jobs)) {
    const on = String(job["runs-on"]);
    if (!on.includes("SB_CI_RUNNER")) {
      assert.ok(!spec.jobs.includes(name), `${file} ${name}: named in ci-runner-jobs.json, so it follows SB_CI_RUNNER`);
      continue;
    }
    routed.push(name);
    assert.ok(spec.jobs.includes(name), `${file} ${name}: not named in ci-runner-jobs.json, so it can't follow SB_CI_RUNNER`);
    // (nothing a named job holds is worth a runner's taking: no secret, environment, OIDC token or write permission)
    const json = JSON.stringify(job);
    assert.ok(!json.includes("secrets.") && job.environment === undefined, `${file} ${name}: holds a secret or an environment`);
    for (const [scope, level] of Object.entries(job.permissions ?? {})) assert.ok(level === "read" && scope !== "id-token", `${file} ${name}: ${scope}: ${level}`);
    assert.equal(on, RULE[name] ?? RULE.default, `${file} ${name}: its runs-on is the rule, exactly`);
    const notFor = spec.not_for[name] ?? [];
    for (const [label, [ev, kind]] of Object.entries(EVENTS)) {
      const moves = kind === "trusted" || (kind === "master" && !notFor.includes("push refs/heads/master"));
      // (a job not for master's push stays on GitHub's runner there, whatever CI_RUNNER says)
      const hosted = kind === "master" && notFor.includes("push refs/heads/master");
      assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER: "sagebrush-ci" } }), moves ? "sagebrush-ci" : "ubuntu-24.04", `${name}, ${label}, switch on`);
      assert.equal(runner(on, { ...ev }), "ubuntu-24.04", `${name}, ${label}, switch off`);
      assert.equal(runner(on, { ...ev, vars: { CI_RUNNER: "other" } }), hosted ? "ubuntu-24.04" : "other", `${name}, ${label}, CI_RUNNER alone`);
      assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER: "sagebrush-ci", CI_RUNNER: "other" } }), moves ? "sagebrush-ci" : hosted ? "ubuntu-24.04" : "other", `${name}, ${label}, both`);
      n++;
    }
  }
  assert.deepEqual(routed.sort(), spec.jobs, `${file}: exactly the named jobs follow the switch`);
  n++;
}
// (the publisher and the platforms stay where they are)
const ci = parse(join(dir, "ci.yml"));
assert.equal(ci.jobs["wasm-publish"]["runs-on"], "ubuntu-24.04");
assert.equal(ci.jobs["wasm-pins"]["runs-on"], "ubuntu-24.04");
assert.equal(ci.jobs["engine-nd-neon"]["runs-on"], "macos-15");
assert.equal(ci.jobs["windows-smoke"]["runs-on"], "windows-latest");
// (webkit installs its system packages with sudo apt-get, which the runners don't allow: GitHub's runners only)
assert.equal(ci.jobs.webkit["runs-on"], "${{ vars.CI_RUNNER || 'ubuntu-24.04' }}");
// (engine-cpython, for now: under a job container's memory limit the engine's memory guard counts reclaimable page
// cache as live use; back on the list once the guard's ledger fix merges)
assert.equal(ci.jobs["engine-cpython"]["runs-on"], "${{ vars.CI_RUNNER || 'ubuntu-24.04' }}");
// (the jobs that failed the Q7 canary on the r18.9 image, run 46456216150, or were skipped there: GitHub's runners until
// they pass on the one-job spot VMs; the partial return of the pool, @sagebrush's approval, Dec 1 2026. Batch 1, the
// plain node jobs, moved once the one-job VMs gave node GitHub's default heap (@sagebrush, Dec 1 2026); web-browser stays
// on GitHub's runners until Chrome layout parity is shown.)
// (export-controls and lookalike-controls run only on the nightly schedule and long dispatches, which GitHub's runners
// keep: moving them would change nothing a merge group runs, and a merge-group canary couldn't test them)
const Q7_HOSTED = ["checks", "export-controls", "lookalike-controls", "web-browser"];
for (const name of Q7_HOSTED) {
  assert.equal(ci.jobs[name]["runs-on"], "${{ vars.CI_RUNNER || 'ubuntu-24.04' }}", `${name}: GitHub's runners until it passes Q7`);
  assert.ok(!spec.jobs.includes(name), `${name}: not on the runner list until it passes Q7`);
}
assert.ok(!spec.jobs.includes("wasm-publish") && !spec.jobs.includes("wasm-pins") && !spec.jobs.includes("webkit") && !spec.jobs.includes("engine-cpython") && spec.jobs.length === Object.keys(ci.jobs).length - 6 - Q7_HOSTED.length);
n += 7 + Q7_HOSTED.length;
// (the pinned bytes are what master's push builds, publishes and commits, so that push never moves those three jobs to
// the pool, whatever the variables: design/wasm-artifacts.md section 13; the SEC review of #2473, P2)
const masterPush = { event_name: "push", ref: "refs/heads/master" };
for (const name of ["wasm-modules", "wasm-publish", "wasm-pins"]) {
  for (const vars of [{ SB_CI_RUNNER: "sagebrush-ci" }, { CI_RUNNER: "self-hosted" }, { SB_CI_RUNNER: "sagebrush-ci", CI_RUNNER: "self-hosted" }]) {
    assert.equal(runner(String(ci.jobs[name]["runs-on"]), { ...masterPush, vars }), "ubuntu-24.04", `${name}: a push to master runs on GitHub's runner, never the pool (${JSON.stringify(vars)})`);
    n++;
  }
}
// (a fork's master push, which publishes nothing, still follows CI_RUNNER, as every job of a fork does)
assert.equal(runner(String(ci.jobs["wasm-modules"]["runs-on"]), { ...masterPush, repository: "someone/sagebrush", vars: { CI_RUNNER: "fork-runner" } }), "fork-runner");
n++;
// (the Rust toolchain: every dtolnay/rust-toolchain step in ci.yml names engine/rust-toolchain.toml's channel, so none
//  installs an unpinned "stable" (the runners hold only that toolchain, read-only); and no Swatinem/rust-cache step
//  restores a cached ${CARGO_HOME}/bin onto PATH, SEC Nov 28 2026)
const channel = /^channel = "([^"]+)"$/m.exec(readFileSync(join(root, "engine", "rust-toolchain.toml"), "utf8"))[1];
const steps = Object.values(ci.jobs).flatMap((job) => job.steps ?? []);
const toolchains = steps.filter((s) => String(s.uses ?? "").startsWith("dtolnay/rust-toolchain@"));
const caches = steps.filter((s) => String(s.uses ?? "").startsWith("Swatinem/rust-cache@"));
assert.ok(toolchains.length > 0 && caches.length > 0);
for (const s of toolchains) assert.equal(s.with?.toolchain, channel, `a dtolnay/rust-toolchain step names ${channel}`);
for (const s of caches) assert.equal(s.with?.["cache-bin"], false, "a Swatinem/rust-cache step sets cache-bin: false");
n += toolchains.length + caches.length;
// (size-gate's merge-queue label read fails closed: a missing gh, or a failed labels call, is an error, never "no label")
const labelStep = ci.jobs["size-gate"].steps.find((s) => String(s.run ?? "").includes("issues/$n/labels")).run;
assert.match(labelStep, /command -v gh > \/dev\/null \|\| \{ echo "::error::[^"]*"; exit 1; \}/, "size-gate: no gh is an error");
assert.match(labelStep, /labels=\$\(gh api "repos\/\$GITHUB_REPOSITORY\/issues\/\$n\/labels" --jq '\[\.\[\]\.name\]'\) \|\| \{ echo "::error::[^"]*"; exit 1; \}/, "size-gate: a failed labels call is an error");
assert.ok(!/gh api[^\n]*\| *jq -e/.test(labelStep), "size-gate: gh's output isn't piped straight into the test (a failed call would read as no label)");
n += 3;
// node-tests and engine-node run on every pull request (William, Dec 2 2026): gated on ci-paths' node_tests and
// engine_node, which the changes job passes on; engine-wasm, which engine-node needs, runs when engine-node does
assert.match(ci.jobs["node-tests"].if, /needs\.changes\.outputs\.node_tests == 'true'/, "node-tests: gated on node_tests");
assert.match(ci.jobs["engine-node"].if, /needs\.changes\.outputs\.engine_node == 'true'/, "engine-node: gated on engine_node");
assert.match(ci.jobs["engine-wasm"].if, /needs\.changes\.outputs\.engine_node == 'true'/, "engine-wasm: runs when engine-node does");
assert.equal(ci.jobs.changes.outputs.node_tests, "${{ steps.paths.outputs.node_tests }}");
assert.equal(ci.jobs.changes.outputs.engine_node, "${{ steps.paths.outputs.engine_node }}");
n += 5;
// (the gates evaluated, not only matched: a docs-only pull request (engine_smoke off, engine_node on) runs engine-wasm
// and then engine-node; an AND where the OR is, or a gate that drops engine_node, would skip both)
const gate = (job, { outputs, results = {} }) => {
  // (a job name with a hyphen, needs.wasm-modules, read as needs["wasm-modules"])
  const expr = ci.jobs[job].if.replace(/^\$\{\{|\}\}$/g, "").replace(/needs\.([a-z0-9]+(?:-[a-z0-9]+)+)/g, 'needs["$1"]');
  const needs = { changes: { result: "success", outputs: { ...outputs } } };
  for (const [k, v] of Object.entries(results)) needs[k] = { result: v };
  // (the expression syntax these gates use: GitHub's ==/!=, &&, ||, !, and three functions; strings compared as strings)
  const f = new Function("needs", "github", "vars", "cancelled", "contains", "fromJSON", `return (${expr});`);
  return f(needs, { repository: "sagemathinc/sagebrush" }, { CI_RUNNER: "" }, () => false, (a, x) => a.includes(x), JSON.parse);
};
const docsOnly = { engine_smoke: "false", engine_node: "true", engine_full: "false" };
assert.equal(gate("engine-wasm", { outputs: docsOnly, results: { "wasm-modules": "skipped" } }), true, "engine-wasm: runs on a docs-only pull request");
assert.equal(gate("engine-node", { outputs: docsOnly, results: { "wasm-modules": "skipped", "engine-wasm": "success" } }), true, "engine-node: runs after it");
assert.equal(gate("engine-wasm", { outputs: { ...docsOnly, engine_node: "false", engine_smoke: "true" }, results: { "wasm-modules": "success" } }), true, "engine-wasm: still runs on engine_smoke alone");
assert.equal(gate("engine-wasm", { outputs: { ...docsOnly, engine_node: "false" }, results: { "wasm-modules": "skipped" } }), false, "engine-wasm: neither, skipped");
assert.equal(gate("engine-node", { outputs: docsOnly, results: { "wasm-modules": "skipped", "engine-wasm": "skipped" } }), false, "engine-node: not without engine-wasm");
n += 5;
// (engine-node runs on the engine this run built, never on a fetched copy: wasm-modules' artifact, or, where no
// wasm-modules job ran, engine-wasm's own build, packed and uploaded under the same name)
const engineWasm = ci.jobs["engine-wasm"].steps;
assert.match(engineWasm.find((s) => /build and smoke-test/.test(s.name ?? "")).run, /\[ "\$PRODUCED" = true \] \|\| node scripts\/wasm-artifact\.mjs pack "\$RUNNER_TEMP\/wasm-modules"/, "engine-wasm: packs its own build");
const upload = engineWasm.find((s) => String(s.uses ?? "").startsWith("actions/upload-artifact@"));
assert.equal(upload?.if, "needs.wasm-modules.result != 'success'", "engine-wasm: uploads only where wasm-modules didn't");
assert.equal(upload.with.name, "wasm-modules-${{ github.sha }}");
assert.equal(upload.with.overwrite, true);
// (the upload reads the directory the pack wrote; and it outlives a failed engine-node's re-run window, 30 days)
const packed = engineWasm.find((s) => /build and smoke-test/.test(s.name ?? "")).run.match(/wasm-artifact\.mjs pack "\$RUNNER_TEMP\/([^"]+)"/)?.[1];
assert.ok(packed, "engine-wasm: the pack's directory");
assert.equal(upload.with.path, `\${{ runner.temp }}/${packed}`, "engine-wasm: uploads the directory it packed");
assert.ok(upload.with["retention-days"] >= 30, "engine-wasm: kept for engine-node's re-runs");
n += 3;
// (and the shared producer's upload, which engine-node and every other reader install where it ran, the same 30 days)
const produced = ci.jobs["wasm-modules"].steps.find((s) => String(s.uses ?? "").startsWith("actions/upload-artifact@"));
assert.equal(produced.with.name, "wasm-modules-${{ github.sha }}");
assert.ok(produced.with["retention-days"] >= 30, "wasm-modules: kept for its readers' re-runs");
n += 2;
assert.equal(ci.jobs["engine-node"].steps.find((s) => s.uses === "./.github/actions/wasm-modules").with.artifact, "true", "engine-node: always this run's modules");
n += 5;
console.log(`ci runners: ${n} checks pass`);
