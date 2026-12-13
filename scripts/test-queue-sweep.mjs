// ci: checks.6 order=50
// .github/workflows/queue-sweep.yml (issue #3494): its step, run against a stand-in gh with SWEEP_DRY_RUN=1, names
// exactly the open merge_group runs whose gh-readonly-queue branch is gone, and with it unset cancels exactly those and
// force-cancels the ones still not completed after the grace (SWEEP_GRACE=0 here);
// and the workflow's contract: its triggers, actions: write only, no checkout, no other event read.
//   node scripts/test-queue-sweep.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const file = join(root, ".github/workflows/queue-sweep.yml");
const text = readFileSync(file, "utf8");
const wf = JSON.parse(execFileSync("python3", ["-c", "import json,sys,yaml; print(json.dumps(yaml.safe_load(open(sys.argv[1]))))", file], { encoding: "utf8" }));
let n = 0;

// ---- the contract
{
  const on = wf.on ?? wf[true];
  assert.deepEqual(Object.keys(on).sort(), ["merge_group", "schedule", "workflow_dispatch"]);
  assert.deepEqual(on.schedule, [{ cron: "*/10 * * * *" }]);
  assert.deepEqual(wf.permissions, { actions: "write" });
  const steps = wf.jobs.sweep.steps;
  assert.equal(steps.length, 1);
  assert.ok(!steps.some((s) => s.uses), "no action is used (no checkout)");
  assert.doesNotMatch(text, /actions\/checkout/);
  assert.doesNotMatch(steps[0].run, /event=(push|pull_request)/);
  assert.match(steps[0].run, /event=merge_group/);
  n += 7;
}

// ---- the step against a stand-in gh
const step = wf.jobs.sweep.steps[0].run;
const dir = mkdtempSync(join(tmpdir(), "sb-queue-sweep-"));
try {
  const bin = join(dir, "bin");
  execFileSync("mkdir", ["-p", bin]);
  const log = join(dir, "calls");
  // (runs: two live groups' runs, three dead groups' runs, one listed under two statuses (counted once), and a run on
  // a branch outside the queue, never touched; refs: the two live groups' branches)
  const runs = {
    queued: [
      [11, "gh-readonly-queue/master/pr-1-aaaa"],
      [12, "gh-readonly-queue/master/pr-2-bbbb"],
      [13, "gh-readonly-queue/master/pr-3-dead"],
      [14, "some-other-branch"],
    ],
    in_progress: [
      [15, "gh-readonly-queue/master/pr-4-dead"],
      [13, "gh-readonly-queue/master/pr-3-dead"],
    ],
    waiting: [[16, "gh-readonly-queue/master/pr-5-dead"]],
    pending: [[17, "gh-readonly-queue/master/pr-6-dead"]],
  };
  const refs = ["refs/heads/gh-readonly-queue/master/pr-1-aaaa", "refs/heads/gh-readonly-queue/master/pr-2-bbbb"];
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, args.join(" ") + "\\n");
const path = args.find((a) => a.startsWith("repos/"));
const runs = ${JSON.stringify(runs)};
let m;
if ((m = /actions\\/runs\\?event=merge_group&status=(\\w+)/.exec(path))) for (const [id, b] of runs[m[1]] ?? []) console.log(id + " " + b);
else if (/git\\/matching-refs\\/heads\\/gh-readonly-queue\\//.test(path)) for (const r of ${JSON.stringify(refs)}) console.log(r);
else if (/actions\\/runs\\/15\\/force-cancel$/.test(path) && args.includes("POST")) require("node:fs").writeFileSync(${JSON.stringify(join(dir, "forced"))}, "");
else if (/actions\\/runs\\/\\d+\\/(force-)?cancel$/.test(path) && args.includes("POST")) {}
// (run 15: its cancel is accepted, but it stays queued until it is force-cancelled; run 17 stays queued even then;
// the others complete on cancel)
else if ((m = /actions\\/runs\\/(\\d+)$/.exec(path))) console.log(m[1] === "17" || (m[1] === "15" && !require("node:fs").existsSync(${JSON.stringify(join(dir, "forced"))})) ? "queued" : "completed");
else { console.error("unexpected gh call: " + args.join(" ")); process.exit(3); }
`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  const run = (dry) => {
    writeFileSync(log, "");
    rmSync(join(dir, "forced"), { force: true });
    const r = spawnSync("bash", ["-c", step], { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, REPO: "o/r", SWEEP_DRY_RUN: dry, SWEEP_GRACE: "0" } });
    assert.equal(r.status, 0, r.stderr);
    return { out: r.stdout, calls: readFileSync(log, "utf8").trim().split("\n") };
  };
  const dead = ["cancel 13 gh-readonly-queue/master/pr-3-dead", "cancel 15 gh-readonly-queue/master/pr-4-dead", "cancel 16 gh-readonly-queue/master/pr-5-dead", "cancel 17 gh-readonly-queue/master/pr-6-dead"];
  const dry = run("1");
  assert.deepEqual(dry.out.split("\n").filter((l) => l.startsWith("cancel ")), dead);
  assert.match(dry.out, /7 open merge_group runs, 2 live queue branches; 4 of dead groups: 0 force-cancelled, 0 completed, 0 still open/);
  assert.ok(!dry.calls.some((c) => c.includes("POST")), "a dry run cancels nothing");
  // (the runs are read before the branches: a live group's branch exists before its run is made)
  const firstRef = dry.calls.findIndex((c) => c.includes("matching-refs"));
  assert.ok(firstRef > 0 && dry.calls.slice(0, firstRef).every((c) => c.includes("actions/runs?event=merge_group")));
  const wet = run("");
  assert.deepEqual(wet.calls.filter((c) => /POST .*\/cancel$/.test(c)).sort(), ["13", "15", "16", "17"].map((id) => `api -X POST repos/o/r/actions/runs/${id}/cancel`));
  assert.ok(!wet.calls.some((c) => /runs\/(11|12|14)\//.test(c)), "live groups' runs and non-queue runs are never touched");
  // (the cancels were accepted, but runs 15 and 17 still wait for a runner: they, and only they, are force-cancelled)
  assert.deepEqual(wet.calls.filter((c) => c.includes("force-cancel")), ["15", "17"].map((id) => `api -X POST repos/o/r/actions/runs/${id}/force-cancel`));
  assert.match(wet.out, /^force-cancel 15 \(queued\)$/m);
  // (and success is counted as runs that reached completed: run 15 after its force-cancel; run 17, still queued after
  // its, is reported open by name)
  assert.match(wet.out, /4 of dead groups: 2 force-cancelled, 3 completed, 1 still open/);
  assert.match(wet.out, /^still open: 17 \(queued\)$/m);
  assert.doesNotMatch(wet.out, /^still open: (13|15|16) /m);
  n += 11;
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`queue-sweep: ${n} checks passed`);
