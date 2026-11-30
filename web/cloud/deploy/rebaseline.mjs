// A person's re-baseline after a reviewed change to the auto-dev machinery only (plan-auto-dev-deploy §4; the coordinator's
// request, Oct 29).  The deploy's drift gate stops on any change to the workflow or scripts/{deploy,auto-bump}, and a
// stop never becomes a baseline, so after such a merge a person records that DEV's deployed content is the new main's:
// web/, core.lock and the migrations unchanged since the newest success record, the drift only machinery.  It is the
// person's call, made with their own gh auth (deployments: write), recorded with their note; never run by the workflow.
//   planRebaseline({ base, target, changed, coreAtTarget, migrationsAtTarget, note }) -> { ok, problems, payload }
//   REPO=o/r GH_CLI=1 node web/cloud/deploy/rebaseline.mjs <target-cloud-sha> "<note>" [--write]
//     (GH_CLI=1: through the person's own `gh api`; else GITHUB_TOKEN)
//     (run at the top of a fetched clone of this repository; the target must be on main; without --write it only
//     prints the record it would write; see web/cloud/deploy/README.md)
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { baselineOf } from "./gates.mjs";

// (the machinery: what a re-baseline may acknowledge; anything else needs a deploy, by hand or by the workflow.  It is
// gates.mjs's two machinery DRIFT entries, auto-dev.yml and scripts/{deploy,auto-bump}/, plus the two lint scripts
// and the switch, scripts/auto-dev.config.json, which aren't in DRIFT because they never run in a deploy: a change to
// them alone doesn't stop the gate.  The switch changes whether the schedule deploys, never what is deployed, so the
// enabling PR (the switch, the schedule's line in auto-dev.yml, its test) is re-baselined, not deployed.)
export const MACHINERY = [
  /^\.github\/workflows\/auto-dev\.yml$/,
  /^scripts\/(?:deploy|auto-bump)\//,
  /^scripts\/(?:check|test-check)-auto-dev-workflow\.mjs$/,
  /^scripts\/auto-dev\.config\.json$/,
];
const SHA = /^[0-9a-f]{40}$/;
// (the machinery that shapes what the next deploy builds, checks, publishes or holds: a re-baseline acknowledges
// these, but they take effect only at the next real deploy, so the record and the dry run list them: G-RB-2)
export const DEPLOY_OUTPUT = [
  /^\.github\/workflows\/auto-dev\.yml$/,
  /^scripts\/deploy\/(?:build-release\.sh|worker-config\.mjs|make-artifact\.mjs|artifact\.mjs|check-artifact\.mjs|payload\.mjs|publish-engine\.mjs|s3\.mjs|write-secrets\.mjs|engine-check\.mjs|smoke-dev\.sh|dev-output\.expected\.json)$/,
  /^scripts\/deploy\/fixtures\/dev-output\//,
];

export function planRebaseline({ base, target, changed, coreAtTarget, migrationsAtTarget, note }) {
  const problems = [];
  if (!base) problems.push("no success record to re-baseline from");
  if (base && (typeof base.engine !== "string" || !base.engine)) problems.push("the baseline record has no engine (fix the record first)");
  if (!SHA.test(target ?? "")) problems.push(`the target isn't a commit: ${JSON.stringify(target)}`);
  if (base && target === base.cloud) problems.push(`${String(target).slice(0, 8)} is already the baseline`);
  if (typeof note !== "string" || note.trim().length < 10) problems.push("a note of at least 10 characters is required (who decided, and why)");
  if (base && coreAtTarget !== base.core) problems.push(`core.lock differs: ${base.core.slice(0, 8)} -> ${String(coreAtTarget).slice(0, 8)} (that needs a deploy)`);
  if (base && !isDeepStrictEqual(migrationsAtTarget, base.migrations_applied)) problems.push("the migrations differ from the baseline's (that needs D1 by hand, then a deploy)");
  const other = (changed ?? []).filter((f) => !MACHINERY.some((re) => re.test(f)));
  if (other.length) problems.push(`changed outside the auto-dev machinery (that needs a deploy): ${other.slice(0, 10).join(", ")}${other.length > 10 ? ", ..." : ""}`);
  if (!(changed ?? []).length) problems.push("nothing changed since the baseline");
  const payload = problems.length ? null : {
    seed: true, cloud: target, core: base.core, engine: base.engine, migrations_applied: base.migrations_applied,
    // (what the next deploy's prior-state check compares: dev-state.mjs prior)
    ...(Number.isSafeInteger(base.n) ? { n: base.n } : {}), ...(typeof base.worker_version === "string" ? { worker_version: base.worker_version } : {}), ...(typeof base.stamp === "boolean" ? { stamp: base.stamp } : {}),
    run_id: "rebaseline", from: base.cloud, drift: changed, next_deploy: changed.filter((f) => DEPLOY_OUTPUT.some((re) => re.test(f))), note: note.trim(),
  };
  return { ok: problems.length === 0, problems, payload };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const [target, note] = args.filter((a) => a !== "--write");
  try {
    const viaGh = process.env.GH_CLI === "1";
    if (!process.env.REPO || !(viaGh || process.env.GITHUB_TOKEN) || !SHA.test(target ?? "")) throw new Error('usage: REPO=o/r (GH_CLI=1 | GITHUB_TOKEN=...) CORE_CLONE=<public sagebrush clone> node web/cloud/deploy/rebaseline.mjs <target-cloud-sha (40 hex)> "<note>" [--write]');
    const { makeGitHub } = await import("../auto-dev/github.mjs");
    const { ghCliFetch } = await import("./gh-cli.mjs");
    const { gitOps } = await import("../auto-dev/bump-plan.mjs");
    const { readRecords, writeRecord } = await import("./records.mjs");
    // (GH_CLI=1: through the person's own `gh api`, gh-cli.mjs: no token in this process)
    const gh = viaGh ? makeGitHub({ token: null, fetch: ghCliFetch({ records: true }) }) : makeGitHub({ token: process.env.GITHUB_TOKEN });
    // (the target is on main: main's head, or behind it)
    const cmp = await gh.get(`/repos/${process.env.REPO}/compare/${target}...main`);
    if (!["identical", "ahead"].includes(cmp?.status)) throw new Error(`${target.slice(0, 8)} isn't on main (compare: ${cmp?.status})`);
    const { records, complete } = await readRecords(gh, process.env.REPO);
    if (!complete) throw new Error("the dev-site records weren't all read");
    const base = baselineOf(records);
    // (the same git reads, and the same migrations, as the plan's gates)
    const git = gitOps(".");
    let changed = [], coreAtTarget, migrationsAtTarget;
    if (base) {
      if (!git.has(base.cloud) || !git.has(target)) throw new Error(`${base.cloud.slice(0, 8)} or ${target.slice(0, 8)} isn't in this clone (fetch first)`);
      if (base.cloud !== target && !git.isAncestor(base.cloud, target)) throw new Error(`${target.slice(0, 8)} doesn't descend from the baseline ${base.cloud.slice(0, 8)}`);
      changed = git.diffNames(base.cloud, target, []);
      coreAtTarget = git.show(target, "core.lock").trim();
      // (the migrations are core's, at the target's core.lock, as the plan's gates read them: CORE_CLONE, a full clone
      // of public sagebrush that has that commit)
      const core = gitOps(process.env.CORE_CLONE ?? "");
      if (!process.env.CORE_CLONE || !core.has(coreAtTarget)) throw new Error(`CORE_CLONE must be a clone of public sagebrush with core ${coreAtTarget.slice(0, 8)} (the target's core.lock)`);
      migrationsAtTarget = core.migrations(coreAtTarget);
    }
    const r = planRebaseline({ base, target, changed, coreAtTarget, migrationsAtTarget, note });
    if (!r.ok) throw new Error(`refused:\n  ${r.problems.join("\n  ")}`);
    console.log(JSON.stringify(r.payload, null, 1));
    console.log(r.payload.next_deploy.length ? `takes effect only at the next real deploy (build, checks, publish or secrets):\n  ${r.payload.next_deploy.join("\n  ")}` : "no changed file shapes the next deploy's output");
    if (!write) { console.log("(a dry run: --write to record it)"); process.exit(0); }
    const id = await writeRecord(gh, process.env.REPO, { ref: target, payload: r.payload, state: "success", description: `re-baseline at ${target.slice(0, 8)}: ${note.trim()}` });
    console.log(`dev-site record ${id}: success at ${target.slice(0, 8)} (a re-baseline from ${base.cloud.slice(0, 8)})`);
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
