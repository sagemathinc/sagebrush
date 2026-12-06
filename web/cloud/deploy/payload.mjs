// A `dev-site` record's payload, from the cycle's decision (plan.mjs) and, for a deploy, the artifact's MANIFEST.
//   node web/cloud/deploy/payload.mjs <decision.json> <run-id> success <artifact-dir> <after.json>
//   node web/cloud/deploy/payload.mjs <decision.json> <run-id> failure <reason> [<step> <outcome.json>]
// success: { cloud, core, n, engine, worker_version, stamp, migrations_applied, run_id, manifest_sha256 }, the next
// baseline (worker_version: the Worker version this run deployed, after.json's; stamp: whether it answers /api/version;
// adopted_run: the run whose live deploy it replaced, only for a deploy with adopt_run, an audit note);
// failure: { cloud, core, run_id, reason, step, deployed, outcome, halt, deployed_version? }, never a baseline (gates.mjs).  step: the deploy
// job's failing step (a review's G-R3-4); deployed: false (DEV unchanged), true, or unknown; outcome: recover's
// (dev-state.mjs) or "none" for a gate's stop; halt: true unless nothing was deployed (gates.mjs haltOf).
// A payload is data for the next cycle and for people; promotion to PROD never trusts it over the record's status
// (dev-evidence.mjs).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { artifactRelease } from "./gates.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const OUTCOMES = ["nothing deployed", "rolled back, restore verified", "rollback failed", "restore check failed", "not ours", "unknown"];

export function successPayload({ decision, runId, artifactDir, afterState }) {
  const d = decision.deploy;
  if (!d?.main || !d?.core) throw new Error("the decision has no deploy part");
  if (!Array.isArray(d.migrations)) throw new Error("the decision has no migration list");
  if (afterState?.deployed !== "true" || !UUID.test(afterState.ours ?? "")) throw new Error("no Worker version this run deployed");
  const bytes = readFileSync(join(artifactDir, "MANIFEST.json"));
  const m = JSON.parse(bytes.toString("utf8"));
  if (m.cloud !== d.main || m.core !== d.core) throw new Error("the artifact isn't the decision's commits");
  const rel = artifactRelease(artifactDir);
  if (!rel.ok) throw new Error(rel.reason);
  // (adopted: the D1 inventory DEV has includes what the adopted run acknowledged, and the gate let nothing of it go, so
  // the record's migrations_applied, the next baseline's inventory, holds all of it)
  if (d.adoption) {
    const have = new Set(d.migrations.map((x) => `${x?.name} ${x?.sha256}`));
    if (!Array.isArray(d.adoption.migrations_applied) || !d.adoption.migrations_applied.every((x) => have.has(`${x?.name} ${x?.sha256}`))) throw new Error("the migration list doesn't hold the adopted run's D1 inventory");
  }
  // (a deploy with adopt_run notes the run whose live deploy it replaced: an audit note only, which nothing reads back)
  const adopted = d.adoption ? { adopted_run: String(d.adoption.run_id) } : {};
  return { cloud: d.main, core: d.core, n: rel.release.n, engine: m.engine, worker_version: afterState.ours, stamp: d.versionRoute === true, migrations_applied: d.migrations, run_id: String(runId), manifest_sha256: createHash("sha256").update(bytes).digest("hex"), ...adopted };
}

export function failurePayload({ decision, runId, reason, step, outcome }) {
  const d = decision.deploy;
  if (!d?.main || !d?.core) throw new Error("the decision has no deploy part");
  const o = outcome ?? { outcome: "none", deployed: "none", halt: false };
  if (o.outcome !== "none" && !OUTCOMES.includes(o.outcome)) throw new Error(`outcome ${o.outcome}`);
  if (!["true", "false", "unknown", "none"].includes(o.deployed)) throw new Error(`deployed is true, false, unknown or none, not ${o.deployed}`);
  // (anything deployed, or not known not to be, halts: a missing outcome after the deploy step is unknown)
  const halt = o.outcome === "none" ? false : o.halt !== false || o.deployed !== "false";
  // (deployed_version: the version this run deployed, when recover identified it: gates.mjs adoptionOf reads it)
  const version = o.deployed === "true" && UUID.test(o.version ?? "") ? { deployed_version: o.version } : {};
  return { cloud: d.main, core: d.core, run_id: String(runId), reason: `${String(reason).slice(0, 400)}${o.reason ? ` (${String(o.reason).slice(0, 200)})` : ""}`, step: step ?? "none", deployed: o.deployed, outcome: o.outcome, halt, ...version };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [decisionFile, runId, state, arg, extra1, extra2] = process.argv.slice(2);
  try {
    if (!arg) throw new Error("usage: node web/cloud/deploy/payload.mjs <decision.json> <run-id> <success <artifact-dir> <after.json> | failure <reason> [<step> <outcome.json>]>");
    const decision = JSON.parse(readFileSync(decisionFile, "utf8"));
    let p;
    if (state === "success") p = successPayload({ decision, runId, artifactDir: arg, afterState: JSON.parse(readFileSync(extra1, "utf8")) });
    else if (state === "failure") {
      let outcome;
      if (extra2) {
        // (an outcome file that can't be read, after the deploy step began, is an unknown outcome: it halts)
        try { outcome = JSON.parse(readFileSync(extra2, "utf8")); } catch { outcome = { outcome: "unknown", deployed: "unknown", halt: true, reason: "no recovery outcome was recorded" }; }
      }
      p = failurePayload({ decision, runId, reason: arg, step: extra1, outcome });
    } else throw new Error(`state ${state}`);
    process.stdout.write(JSON.stringify(p) + "\n");
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
