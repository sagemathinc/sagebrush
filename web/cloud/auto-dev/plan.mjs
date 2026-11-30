// One cycle's decision (plan-auto-dev-deploy r2 §1, r3), made with no secret: what to do with the open bump PR,
// whether to open one, and whether to deploy cloud main's head to DEV.  Reads only: the GitHub API (this repo and
// public sagebrush) and git (a full clone of public core; this repo's history).  Every list is read to its end or
// the cycle waits (a review's N3).
//   planCycle({ gh, core, cloud, repo, app, checkoutHead }) -> decision: bump-plan.mjs's planBumpCycle, plus the deploy
//   part (D), which reads the dev-site records
//   node web/cloud/auto-dev/plan.mjs <core-clone> <cloud-clone> > decision.json
//     (env GITHUB_TOKEN, REPO, BUMP_APP_LOGIN; CHECKOUT_HEAD: the commit these scripts are, which must be main's head)
// core / cloud: gitOps (bump-plan.mjs).
import { fileURLToPath } from "node:url";
import { SHA } from "./select.mjs";
import { SYNC_PATHS } from "./body.mjs";
import { makeGitHub } from "./github.mjs";
import { planBumpCycle, gitOps, CORE } from "./bump-plan.mjs";
import { decideDeploy, baselineOf } from "../deploy/gates.mjs";
import { readRecords } from "../deploy/records.mjs";

export { gitOps, CORE };
export const REQUIRED_CLOUD_JOBS = ["cloud", "cloud-lti"];

// every run of name at sha (as listed) green on its first attempt, with its attempt-1 jobs green: { green } | { wait } | { red }
async function runsGreen(gh, repo, runs, name, required) {
  const mine = runs.filter((r) => r.name === name);
  if (!mine.length) return { wait: true, reason: `no ${name} run yet` };
  for (const r of mine) {
    if (r.run_attempt !== 1) return { red: true, reason: `${name} run ${r.id} was re-run (attempt ${r.run_attempt})` };
    if (r.status !== "completed") return { wait: true, reason: `${name} run ${r.id} is ${r.status}` };
    if (r.conclusion !== "success") return { red: true, reason: `${name} run ${r.id} concluded ${r.conclusion}` };
    const { items: jobs, complete } = await gh.list(`/repos/${repo}/actions/runs/${r.id}/attempts/1/jobs`, "jobs");
    if (!complete) return { wait: true, reason: `run ${r.id}'s jobs weren't all read` };
    for (const j of required) {
      const js = jobs.filter((x) => x.name === j);
      if (js.length !== 1 || js[0].conclusion !== "success") return { red: true, reason: `run ${r.id}: job ${j} ${js.length === 1 ? js[0].conclusion : `x${js.length}`}` };
    }
  }
  return { green: true };
}

// A person's dispatch inputs, from the environment the workflow gives the plan step (never inside a run: script):
// ACK, migrations_applied (JSON [{name, sha256}]); ACK_DRIFT, ack_drift (JSON [path]); ACK_SYNC, ack_sync (JSON [path]);
// RESUME, "true" to clear a halt; EVENT, the run's event.
export function inputsFrom(env) {
  const json = (v) => { if (!(v ?? "").trim()) return null; try { return JSON.parse(v); } catch { return "unparseable"; } };
  return { event: env.EVENT ?? "schedule", ack: json(env.ACK), ackDrift: json(env.ACK_DRIFT), ackSync: json(env.ACK_SYNC), resume: env.RESUME === "true" };
}

export async function planCycle({ gh, core, cloud, repo, app, checkoutHead, inputs = { event: "schedule", ack: null, ackDrift: null, ackSync: null, resume: false } }) {
  const out = await planBumpCycle({ gh, core, cloud, repo, app, checkoutHead });
  const { main, lock } = out;

  // ---- D: the DEV deploy of main's head (§1.4).  Only here: bump.mjs re-plans with planBumpCycle, which can't read
  // the records (the App's token has no deployments scope: run 40968140767 failed on that read, 403)
  const mainRuns = await gh.list(`/repos/${repo}/actions/runs?head_sha=${main}&event=push&branch=main`, "workflow_runs");
  const ci = mainRuns.complete ? await runsGreen(gh, repo, mainRuns.items, "ci", REQUIRED_CLOUD_JOBS) : { wait: true, reason: "main's runs weren't all read" };
  const { records, complete } = await readRecords(gh, repo);
  if (!complete) out.deploy = { action: "skip", reason: "the dev-site records weren't all read" };
  else {
    const base = baselineOf(records);
    const coreAtMain = lock;
    const facts = base ? {
      migrations: core.migrations(coreAtMain),
      drift: cloud.diffNames(base.cloud, main, []),
      syncChanged: core.has(base.core) && core.has(coreAtMain) ? core.diffNames(base.core, coreAtMain, SYNC_PATHS) : ["(core commits missing from the clone)"],
    } : {};
    // (whether main's site Worker answers /api/version: the post-deploy check needs the stamp only once it does)
    let versionRoute = false;
    try { versionRoute = /\bhandleVersion\(request, BUILD_ID\)/.test(cloud.show(main, "web/cloud/site/src/index.ts")); } catch {}
    out.deploy = { ...decideDeploy({ main, ci: { green: !!ci.green, reason: ci.reason }, records, ...facts, enabled: out.enabled, event: inputs.event, ack: inputs.ack, ackDrift: inputs.ackDrift ?? null, ackSync: inputs.ackSync ?? null, resume: inputs.resume }), main, core: coreAtMain, migrations: facts.migrations ?? null, versionRoute, baseline: base ? { cloud: base.cloud, core: base.core, seed: !!base.seed, n: Number.isSafeInteger(base.n) ? base.n : null, worker_version: typeof base.worker_version === "string" ? base.worker_version : null, stamp: base.stamp === true } : null };
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [coreDir, cloudDir] = process.argv.slice(2);
  try {
    if (!coreDir || !cloudDir || !process.env.REPO || !process.env.BUMP_APP_LOGIN) throw new Error("usage: REPO=o/r BUMP_APP_LOGIN=x[bot] CHECKOUT_HEAD=<sha> node web/cloud/auto-dev/plan.mjs <core-clone> <cloud-clone>");
    // (a review's N-R4-1: required, so the G-R3-3 guard can't be skipped by a missing variable)
    if (!SHA.test(process.env.CHECKOUT_HEAD ?? "")) throw new Error("CHECKOUT_HEAD must be the checkout's commit (40 hex digits): the plan decides only for the commit its scripts are");
    const gh = makeGitHub({ token: process.env.GITHUB_TOKEN });
    const d = await planCycle({ gh, core: gitOps(coreDir), cloud: gitOps(cloudDir), repo: process.env.REPO, app: process.env.BUMP_APP_LOGIN, checkoutHead: process.env.CHECKOUT_HEAD, inputs: inputsFrom(process.env) });
    process.stdout.write(JSON.stringify(d, null, 1) + "\n");
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
