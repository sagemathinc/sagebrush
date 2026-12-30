// ci: checks.6 order=37
// .github/workflows/engine-publish.yml: the bucket credential is reached only after ci succeeded for a push to master or
// of the one release commit it names in this repository, or a dispatch on master, and only by the publish job, which installs nothing and runs only
// scripts/engine-publish.mjs; the build job holds no secret and pins CI's Bun and Node (an engine's id is its bytes).
//   node scripts/test-engine-publish-workflow.mjs
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { builtFrom } from "./engine-publish.mjs";
import { NODE_STEP_NAME, NODE_STEP_OUTPUT, nodeStepRun } from "./node-version-step.mjs";

const wf = readFileSync(".github/workflows/engine-publish.yml", "utf8");
let passed = 0;
function check(condition, message) {
  if (!condition) throw new Error(`test-engine-publish-workflow: ${message}`);
  passed++;
}
const jobOf = (name, next) => {
  const start = wf.indexOf(`\n  ${name}:\n`);
  const end = next ? wf.indexOf(`\n  ${next}:\n`, start) : wf.length;
  check(start >= 0 && end > start, `cannot isolate the ${name} job`);
  return wf.slice(start, end);
};
const head = wf.slice(0, wf.indexOf("\njobs:\n"));
const build = jobOf("build", "publish"), publish = jobOf("publish");

// (the triggers: ci's completion on master or the release branch, and a dispatch; nothing a pull request or a fork can start)
check(/\non:\n  workflow_run:\n    workflows: \[ci\]\n    types: \[completed\]\n    branches: \[master, track\/release-\d+\.\d+\.\d+\]\n  workflow_dispatch:\n\n/.test(wf), "triggers must be exactly ci's completion on master or one release branch and a dispatch");
for (const t of ["pull_request", "pull_request_target", "merge_group", "push:", "schedule", "workflow_call", "repository_dispatch"])
  check(!head.includes(t), `no ${t} trigger`);
check(/\npermissions: \{\}\n/.test(head), "the workflow's default permissions are none");
// (one publish of an engine at a time, and only another of the same engine can cancel one that waits: a group for the whole
// workflow, or one around the build, lets the end of any other commit's ci cancel a green commit's publish)
check(!/concurrency:/.test(head) && !/concurrency:/.test(build), "no group for the whole workflow or the build");
check(publish.includes("\n    concurrency:\n      group: engine-publish-${{ needs.build.outputs.id }}\n      cancel-in-progress: false\n") && (publish.match(/concurrency:/g) ?? []).length === 1, "one publish of an engine at a time, never cancelled while it runs");

// (the gate, on the job every other job needs)
for (const c of [
  "github.repository == 'sagemathinc/sagebrush'",
  "github.event.workflow_run.conclusion == 'success'",
  "github.event.workflow_run.event == 'push'",
  "github.event.workflow_run.head_branch == 'master'",
  "github.event.workflow_run.head_repository.full_name == 'sagemathinc/sagebrush'",
  "(github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/master')",
]) check(build.includes(c), `build must require ${c}`);
// (and what the gate says, evaluated)
const RELEASE = /head_branch == '(track\/release-\d+\.\d+\.\d+)' &&\s+github\.event\.workflow_run\.head_sha == '([0-9a-f]{40})'\)\)/.exec(build);
check(RELEASE && head.includes(`\n    branches: [master, ${RELEASE[1]}]\n`) && (build.match(/track\/release-/g) ?? []).length === 1, "one release branch, the same under `branches`, only with its commit");
const [, rel, commit] = RELEASE, other = "1".repeat(40), own = "sagemathinc/sagebrush";
const expr = /\n    if: >-\n((?: {6}.*\n)+)/.exec(build)?.[1].replace(/\s+/g, " ").trim() ?? "";
const gate = (e, github) => Boolean(new Function("github", `return ${e.replaceAll(" == ", " === ")}`)(github));
const run = (head_branch, head_sha, o = {}) => ({ repository: own, event_name: "workflow_run", ref: "refs/heads/master", event: { workflow_run: { conclusion: "success", event: "push", head_branch, head_sha, head_repository: { full_name: own }, ...o } } });
const dispatch = (b) => ({ repository: own, event_name: "workflow_dispatch", ref: `refs/heads/${b}`, event: {} });
const TABLE = [
  ["master, green push", run("master", other), true],
  ["the release's commit on its branch, green push", run(rel, commit), true],
  ["master, red", run("master", other, { conclusion: "failure" }), false],
  ["the release's commit, red", run(rel, commit, { conclusion: "failure" }), false],
  ["the release's branch, another commit", run(rel, other), false],
  ["the release's commit on another branch", run("track/math", commit), false],
  ["another release branch", run("track/release-9.9.9", other), false],
  ["another branch", run("batch/x", other), false],
  ["a pull request from the release's branch", run(rel, commit, { event: "pull_request" }), false],
  ["a pull request from a branch named master", run("master", other, { event: "pull_request" }), false],
  ["a dispatch of ci on the release's branch", run(rel, commit, { event: "workflow_dispatch" }), false],
  ["a fork's push of that name and commit", run(rel, commit, { head_repository: { full_name: "someone/sagebrush" } }), false],
  ["the workflow in a fork", { ...run("master", other), repository: "someone/sagebrush" }, false],
  ["a dispatch on master", dispatch("master"), true],
  ["a dispatch on the release's branch", dispatch(rel), false],
];
const wrong = (e) => TABLE.filter(([, g, want]) => gate(e, g) !== want).map(([n]) => n);
check(expr && wrong(expr).length === 0, `the gate is wrong for: ${wrong(expr).join("; ")}`);
// (each condition taken out turns a row of the table over)
for (const c of ["github.repository == 'sagemathinc/sagebrush'", "github.event.workflow_run.conclusion == 'success'", "github.event.workflow_run.event == 'push'", `github.event.workflow_run.head_branch == '${rel}'`, `github.event.workflow_run.head_sha == '${commit}'`, "github.event.workflow_run.head_repository.full_name == 'sagemathinc/sagebrush'", "github.ref == 'refs/heads/master'"])
  check(expr.split(c).length === 2 && wrong(expr.replace(c, "true")).length > 0, `no row notices the loss of ${c}`);
check(build.includes("          release: ${{ github.event_name == 'workflow_run' && github.event.workflow_run.head_branch != 'master' }}\n"), "a release's modules are only fetched, as release.yml's: a pending pin ends the build");
check(publish.includes("needs: build"), "publish runs only after build (and so only through build's gate)");

// (no secret outside the publish job's one step; the publish job installs nothing and runs only the publisher)
check(!/secrets\./.test(head) && !/secrets\./.test(build), "no secret in the workflow's header or the build job");
check(!/environment:/.test(build), "the build job has no environment");
check(publish.includes("environment: wasm-publish"), "publish uses the wasm-publish environment (deployment branches: master)");
const secretLines = publish.split("\n").filter((l) => l.includes("secrets."));
check(secretLines.length === 3 && secretLines.every((l) => /^ {10}(R2_ACCOUNT_ID|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY): \$\{\{ secrets\.R2_(ACCOUNT_ID|ACCESS_KEY_ID|SECRET_ACCESS_KEY) \}\}$/.test(l)),
  "exactly the three R2 names, as step env");
const runs = publish.split("\n").filter((l) => /^\s+(- )?run:/.test(l)).map((l) => l.trim());
// (and the Node version step, before setup-node, as in build, whose commit may predate .node-version; no secret)
const nodeStep = (job) => {
  const at = job.indexOf(`      - name: ${NODE_STEP_NAME}\n`);
  const want = [`      - name: ${NODE_STEP_NAME}`, "        id: node", "        shell: bash", "        run: |", ...nodeStepRun(readFileSync(new URL("../.node-version", import.meta.url), "utf8").trim()).trimEnd().split("\n").map((l) => "          " + l), "      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0", "        with:", `          node-version: ${NODE_STEP_OUTPUT}`].join("\n") + "\n";
  return at > 0 && job.indexOf(want) === at && job.split(NODE_STEP_NAME).length === 2;
};
check(JSON.stringify(runs) === JSON.stringify(["run: |", 'run: node scripts/engine-publish.mjs "$RUNNER_TEMP/engine"']) && nodeStep(publish), `publish runs exactly the Node version step and the publisher: ${JSON.stringify(runs)}`);
check(!/pnpm|npm |bun /.test(publish), "publish installs and builds nothing");
check((wf.match(/persist-credentials: false/g) ?? []).length === 2, "neither checkout keeps the token");
check(publish.includes("permissions:\n      contents: read") && build.includes("permissions:\n      contents: read"), "each job reads contents only");

// (the engine's bytes: CI's Bun and Node, the commit ci ran)
check(build.includes('bun-version: "1.4.4"') && nodeStep(build) && (build.match(/^\s+node-version(-file)?:/gm) ?? []).length === 1 && readFileSync(new URL("../.node-version", import.meta.url), "utf8") === "24.22.3\n", "build pins Bun 1.4.4 and Node 24.22.3 (the repository's .node-version)");
check(build.includes("github.event.workflow_run.head_sha") && build.includes("ref: ${{ steps.sha.outputs.sha }}"), "build checks out the commit ci ran");
// (what the engine was built with: the step's own lines, run in a folder with a commit, a bun and a pnpm that say their
// versions; the publisher takes what they write)
const lines = /\n( {10}ID="\$id" [\s\S]*?built\.json[^\n]*'\n)/.exec(build)?.[1] ?? "";
check(lines && build.indexOf(lines) > build.indexOf("bun web/build.ts") && build.indexOf(lines) < build.indexOf("actions/upload-artifact@"), "what the engine was built with is written after the build and before the upload");
const dir = mkdtempSync(join(tmpdir(), "engine-built-")), id = "0123456789abcdef0123", at = join(dir, "web/dist/engine", id);
try {
  mkdirSync(at, { recursive: true });
  for (const [tool, says] of [["git", '[ "$*" = "rev-parse HEAD" ] && echo ' + other], ["bun", '[ "$*" = --version ] && echo 1.4.4'], ["pnpm", '[ "$*" = --version ] && echo 11.0.1']]) { writeFileSync(join(dir, tool), `#!/bin/sh\n${says}\n`); chmodSync(join(dir, tool), 0o755); }
  execFileSync("bash", ["-e", "-c", lines], { cwd: dir, env: { ...process.env, PATH: dir + delimiter + process.env.PATH, id } });
  check(builtFrom(at, id).toString() === JSON.stringify({ id, commit: other, node: process.versions.node, bun: "1.4.4", pnpm: "11.0.1" }) + "\n", "the commit and the versions the build ran with, as the publisher takes them");
} finally { rmSync(dir, { recursive: true, force: true }); }
// (an older commit's publisher stops at the 429 that two engines published at once can meet: scripts/test-engine-publish.mjs)
check(publish.includes("ref: ${{ github.workflow_sha }}") && !publish.includes("needs.build.outputs.sha"), "publish's publisher is the one of the workflow's own commit, whatever commit the engine is from");

console.log(`test-engine-publish-workflow: ${passed} passed`);
