// Whether the automatic DEV deploy of exactly {cloud, core} succeeded, for the supervised PROD promotion (dev-auto-deploy
// r3 §3), from authoritative sources only, never from a deployment payload's word:
//   - a `dev-site` deployment at the cloud commit (its sha), created by this repository's workflow token
//     (github-actions[bot]), whose LATEST status, read from the statuses API, is success;
//   - the run its payload names: .github/workflows/auto-dev.yml on main in this repository, a schedule or dispatch,
//     completed with conclusion success, read from the Actions API, and at the same cloud commit;
//   - core.lock at the cloud commit, read from the contents API, is exactly the core commit;
//   - the run's head_sha is exactly the cloud commit;
//   - that run's release artifact, REQUIRED and downloaded from that run (the caller: `gh run download`): its MANIFEST
//     names the same cloud, core and run, its sha256 is the one the deployment recorded, and its engine is the PROD
//     build's (the engine id given, and engine/<id>/manifest.json byte for byte the PROD build's);
//   - no failure record (a failed deploy, a rollback, an unknown outcome) for that run.
// The payload is used only to find the run; every fact that decides is read from GitHub itself or the artifact.
//   evidence({ gh, repo, cloud, core, artifact, engine, engineManifest }) -> { ok: true, run, deployment } | { ok: false, reasons }
//   discover({ gh, repo, cloud }) -> the run id to download; it authorizes nothing
//   node web/cloud/deploy/dev-evidence.mjs --discover <cloud>                    (prints the run id; exit 3: not evidence)
//   node web/cloud/deploy/dev-evidence.mjs <cloud> <core> <artifact-dir> <prod-engine-manifest.json>
//     (env GITHUB_TOKEN, REPO)
//     with GH_CLI=1 it reads through the person's own `gh api` instead of a token in the environment (GET only, as
//     the supervised promotion runs it): the token stays inside gh, never in this process.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeGitHub } from "../auto-dev/github.mjs";
import { ENV } from "./records.mjs";
import { ghCliFetch } from "./gh-cli.mjs";

export { ghCliFetch };

const SHA = /^[0-9a-f]{40}$/;
export const WORKFLOW = ".github/workflows/auto-dev.yml";
export const BOT = "github-actions[bot]";

/** The workflow's successful dev-site deployment at the cloud commit: { deployment, runId, manifestSha } or null. */
async function findDeployment(gh, repo, cloud) {
  const { items, complete } = await gh.list(`/repos/${repo}/deployments?environment=${ENV}&sha=${cloud}`, null);
  if (!complete) throw new Error("the dev-site deployments at that commit weren't all read");
  for (const d of items) {
    if (d.sha !== cloud || d.environment !== ENV || d.creator?.login !== BOT) continue;
    if (d.payload?.attempt === true) continue;
    const st = await gh.get(`/repos/${repo}/deployments/${d.id}/statuses?per_page=1`);
    if (st?.[0]?.state !== "success") continue;
    const runId = d.payload && typeof d.payload === "object" ? String(d.payload.run_id ?? "") : "";
    if (!/^[1-9][0-9]{0,19}$/.test(runId)) continue;
    return { deployment: d.id, runId, manifestSha: d.payload.manifest_sha256 };
  }
  return null;
}

/** Discovery only: which run's artifact to download.  Never evidence. */
export async function discover({ gh, repo, cloud }) {
  if (!SHA.test(cloud ?? "")) throw new Error("cloud must be a full commit");
  const f = await findDeployment(gh, repo, cloud);
  if (!f) throw new Error(`no successful dev-site deployment of ${cloud.slice(0, 8)} by the workflow (${BOT})`);
  return f.runId;
}

export async function evidence({ gh, repo, cloud, core, artifact, engine, engineManifest }) {
  const reasons = [];
  if (!SHA.test(cloud ?? "") || !SHA.test(core ?? "")) return { ok: false, reasons: ["cloud and core must be full commits"] };
  if (!artifact) return { ok: false, reasons: ["the DEV run's downloaded artifact is required: discovery alone is never evidence"] };
  if (!/^[0-9a-f]{20}$/.test(engine ?? "") || !engineManifest) return { ok: false, reasons: ["the PROD build's engine id and its manifest are required"] };
  const lock = await gh.get(`/repos/${repo}/contents/core.lock?ref=${cloud}`);
  const lockText = Buffer.from(lock.content ?? "", lock.encoding === "base64" ? "base64" : "utf8").toString("utf8");
  if (lockText !== `${core}\n`) reasons.push(`core.lock at ${cloud.slice(0, 8)} isn't ${core.slice(0, 8)}`);
  let found;
  try { found = await findDeployment(gh, repo, cloud); } catch (e) { return { ok: false, reasons: [e.message] }; }
  if (!found) return { ok: false, reasons: [...reasons, `no successful dev-site deployment of ${cloud.slice(0, 8)} by the workflow (${BOT})`] };
  const run = await gh.get(`/repos/${repo}/actions/runs/${found.runId}`);
  if (run.path !== WORKFLOW) reasons.push(`run ${found.runId} is ${run.path}, not ${WORKFLOW}`);
  if (run.repository?.full_name !== repo || run.head_repository?.full_name !== repo) reasons.push(`run ${found.runId} isn't this repository's own`);
  if (run.head_branch !== "main") reasons.push(`run ${found.runId} ran on ${run.head_branch}, not main`);
  if (!["schedule", "workflow_dispatch"].includes(run.event)) reasons.push(`run ${found.runId} was a ${run.event} event`);
  if (run.status !== "completed" || run.conclusion !== "success") reasons.push(`run ${found.runId} is ${run.status}/${run.conclusion}, not completed/success`);
  if (run.head_sha !== cloud) reasons.push(`run ${found.runId} ran at ${String(run.head_sha).slice(0, 8)}, not the cloud commit ${cloud.slice(0, 8)}`);
  const arts = await gh.list(`/repos/${repo}/actions/runs/${found.runId}/artifacts`, "artifacts");
  const art = arts.items.find((a) => a.name === `release-${found.runId}`);
  if (!art || art.expired) reasons.push(`run ${found.runId}'s release artifact is ${art ? "expired" : "missing"}`);
  // (any failure record for that run: a failed deploy, a rollback or an unknown outcome is never promotable)
  const all = await gh.list(`/repos/${repo}/deployments?environment=${ENV}`, null);
  if (!all.complete) reasons.push("the dev-site records weren't all read");
  for (const d of all.items) {
    if (String(d.payload?.run_id ?? "") !== found.runId || d.id === found.deployment) continue;
    const st = await gh.get(`/repos/${repo}/deployments/${d.id}/statuses?per_page=1`);
    if (st?.[0]?.state !== "success") reasons.push(`run ${found.runId} also has a ${st?.[0]?.state ?? "status-less"} record (${d.id})`);
  }
  try {
    const bytes = readFileSync(join(artifact, "MANIFEST.json"));
    const m = JSON.parse(bytes.toString("utf8"));
    if (m.cloud !== cloud || m.core !== core) reasons.push("the downloaded artifact's MANIFEST isn't this cloud and core");
    if (String(m.runId) !== found.runId) reasons.push(`the downloaded artifact is from run ${m.runId}, not ${found.runId}`);
    if (!/^[0-9a-f]{64}$/.test(found.manifestSha ?? "") || createHash("sha256").update(bytes).digest("hex") !== found.manifestSha) reasons.push("the downloaded MANIFEST's sha256 isn't the one recorded");
    if (m.engine !== engine) reasons.push(`DEV's engine ${m.engine} isn't the PROD build's ${engine}`);
    // (the engine's manifest, as the artifact lists it and as DEV served it, byte for byte the PROD build's)
    const devMan = readFileSync(join(artifact, "engine", engine, "manifest.json"));
    const listed = m.files?.[`engine/${engine}/manifest.json`];
    if (!listed || listed.size !== devMan.length || listed.sha256 !== createHash("sha256").update(devMan).digest("hex")) reasons.push("the artifact's engine manifest isn't the one its MANIFEST lists");
    if (!devMan.equals(readFileSync(engineManifest))) reasons.push("DEV's engine manifest isn't the PROD build's, byte for byte");
  } catch (e) { reasons.push(`the artifact can't be read: ${String(e?.message ?? e).slice(0, 160)}`); }
  return reasons.length ? { ok: false, reasons } : { ok: true, run: found.runId, deployment: found.deployment };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const gh = process.env.GH_CLI === "1" ? makeGitHub({ token: null, fetch: ghCliFetch() }) : makeGitHub({ token: process.env.GITHUB_TOKEN });
  if (args[0] === "--discover") {
    try {
      if (!process.env.REPO || !args[1]) throw new Error("usage: REPO=o/r node web/cloud/deploy/dev-evidence.mjs --discover <cloud>");
      process.stdout.write(`${await discover({ gh, repo: process.env.REPO, cloud: args[1] })}\n`);
      process.exit(3);
    } catch (e) {
      console.error(`FAILED: ${e.message}`);
      process.exit(1);
    }
  }
  const [cloud, core, dir, engineManifest] = args;
  try {
    if (!engineManifest || !process.env.REPO) throw new Error("usage: REPO=o/r [GH_CLI=1] node web/cloud/deploy/dev-evidence.mjs <cloud> <core> <artifact-dir> <prod-engine-manifest.json>");
    const engine = JSON.parse(readFileSync(engineManifest, "utf8")).id;
    const r = await evidence({ gh, repo: process.env.REPO, cloud, core, artifact: dir, engine, engineManifest });
    if (!r.ok) {
      for (const x of r.reasons) console.error(`  ${x}`);
      throw new Error(`no DEV evidence for cloud ${cloud.slice(0, 8)} on core ${core.slice(0, 8)}`);
    }
    console.log(`DEV evidence: cloud ${cloud.slice(0, 8)} on core ${core.slice(0, 8)}, run ${r.run}, deployment ${r.deployment}; the artifact's MANIFEST and engine ${engine} are the PROD build's`);
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
