// ci: checks.3 order=147
// The required "same-repo" check (.github/workflows/same-repo.yml): inert by construction, and its two decisions.
// Its shell steps run here with stubs: the PR leg on head-repository values, the merge-group leg on queue refs with a
// fake `gh` (an answer, or a failure). Nothing reaches GitHub.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const file = join(root, ".github", "workflows", "same-repo.yml");
const w = JSON.parse(execFileSync("bun", ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))", file], { encoding: "utf8" }));
let n = 0;

// ---- inert (G1), its events (G3), no injection (G2)
assert.deepEqual(Object.keys(w.on).sort(), ["merge_group", "pull_request_target"]); n++;
assert.deepEqual(w.on.pull_request_target, { types: ["opened", "reopened", "synchronize", "edited"] }); n++;
assert.deepEqual(w.permissions, {}); n++;
assert.deepEqual(Object.keys(w.jobs), ["same-repo"]); n++;
const job = w.jobs["same-repo"];
assert.deepEqual(job.permissions, { "pull-requests": "read" }); n++;
assert.equal(job.environment, undefined); n++;
const text = JSON.stringify(w);
assert.ok(!text.includes("secrets."), "no secret"); n++;
assert.ok(!/checkout/i.test(text), "no checkout"); n++;
for (const s of job.steps) {
  assert.equal(s.uses, undefined, "no action at all"); n++;
  assert.ok(!String(s.run ?? "").includes("${{"), `${s.name}: no expression interpolated into its script`); n++;
}
// (the PR leg reads only the head repository's name and fork flag; the merge-group leg only the queue ref)
const [pr, mg] = job.steps;
assert.equal(pr.if, "github.event_name == 'pull_request_target'"); n++;
assert.deepEqual(Object.keys(pr.env).sort(), ["HEAD_FORK", "HEAD_REPO", "REPO"]); n++;
assert.equal(pr.env.HEAD_REPO, "${{ github.event.pull_request.head.repo.full_name }}"); n++;
assert.equal(pr.env.HEAD_FORK, "${{ github.event.pull_request.head.repo.fork }}"); n++;
assert.equal(mg.if, "github.event_name == 'merge_group'"); n++;
assert.equal(mg.env.QUEUE_REF, "${{ github.event.merge_group.head_ref }}"); n++;

// ---- the PR leg's decision
const R = "sagemathinc/sagebrush";
const bash = (script, env) => spawnSync("bash", ["-e", "-c", script], { env: { PATH: process.env.PATH, ...env }, encoding: "utf8" }).status;
for (const [repo, fork, ok] of [[R, "false", true], ["someone/sagebrush", "true", false], [R, "true", false], ["someone/sagebrush", "false", false], ["", "", false]]) {
  assert.equal(bash(pr.run, { HEAD_REPO: repo, HEAD_FORK: fork, REPO: R }) === 0, ok, `PR head ${repo || "(deleted)"} fork=${fork}`); n++;
}

// ---- the merge-group leg's decision, with a fake gh: its answer, or a failure
const d = mkdtempSync(join(tmpdir(), "sb-same-repo-"));
const gh = join(d, "gh");
writeFileSync(gh, '#!/bin/sh\n[ "$FAKE_GH" = fail ] && { echo "HTTP 502" >&2; exit 1; }\necho "$FAKE_GH"\necho "$@" > "$FAKE_LOG"\n');
chmodSync(gh, 0o755);
const log = join(d, "log");
const mgRun = (ref, answer) => spawnSync("bash", ["-c", mg.run], { env: { PATH: `${d}:${process.env.PATH}`, QUEUE_REF: ref, REPO: R, GH_TOKEN: "x", FAKE_GH: answer, FAKE_LOG: log }, encoding: "utf8" });
const sha = "a".repeat(40), Q = `refs/heads/gh-readonly-queue/master/pr-3448-${sha}`;
assert.equal(mgRun(Q, `${R} false`).status, 0, "an in-repo PR's group is admitted"); n++;
assert.equal(execFileSync("cat", [log], { encoding: "utf8" }).trim().split(" ").slice(0, 2).join(" "), `api repos/${R}/pulls/3448`); n++;
assert.notEqual(mgRun(Q, "someone/sagebrush true").status, 0, "a fork PR's group is refused"); n++;
assert.notEqual(mgRun(Q, `${R} true`).status, 0); n++;
assert.notEqual(mgRun(Q, " ").status, 0, "a deleted head repository is refused"); n++;
assert.notEqual(mgRun(Q, "fail").status, 0, "an API error fails closed"); n++;
for (const ref of ["refs/heads/master", `refs/heads/gh-readonly-queue/master/pr-x-${sha}`, `refs/heads/gh-readonly-queue/master/pr-1-${sha.slice(1)}`,
                   `refs/heads/gh-readonly-queue/master/pr-1-${sha}/x`, `refs/heads/gh-readonly-queue/master/pr-1-${sha}\nrefs/heads/x`, ""]) {
  assert.notEqual(mgRun(ref, `${R} false`).status, 0, `not a queue ref: ${JSON.stringify(ref)}`); n++;
}
console.log(`same-repo: ${n} checks pass`);
