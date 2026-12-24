// Whether the automatic DEV deploy of exactly {cloud, core} succeeded, for the supervised PROD promotion (dev-auto-deploy
// r3 §3), from authoritative sources only, never from a deployment payload's word:
//   - a `dev-site` deployment at the cloud commit (its sha), created by this repository's workflow token
//     (github-actions[bot]) that succeeded and never failed, by all of its own statuses, read from the statuses API: the
//     newest is success; or inactive, which GitHub adds to an environment's older successful records when a newer one
//     succeeds, with a success of this very record under it (deployed()).  A failed, rolled-back or halted deploy is
//     refused by its failure record and by its run's conclusion;
//   - the run its payload names: .github/workflows/cloud-dev.yml on master in this repository, a schedule or dispatch,
//     completed with conclusion success, and its one `deploy` job too (a build-only run is green, with artifacts, and
//     deployed nothing), read from the Actions API;
//   - the core commit is the cloud commit itself (one repository since the hosted service moved into sagebrush);
//   - the run's head_sha is on master's first-parent line (this clone's HEAD: the caller checks master out), and the cloud
//     commit is on the run's: the planner deploys the newest ready commit, which is often behind master's head.  (A run
//     that deployed a commit newer than its own head_sha, master having moved before its plan read it, is refused);
//   - that run's own decision artifact, REQUIRED and downloaded from that run: it decided to deploy exactly this cloud and
//     core;
//   - that run's release artifact, REQUIRED and downloaded from that run (the caller: `gh run download`): its MANIFEST
//     names the same cloud, core and run, its sha256 is the one the deployment recorded, and its engine is the PROD
//     build's (the engine id given, and engine/<id>/manifest.json byte for byte the PROD build's);
//   - no failure record (a failed deploy, a rollback, an unknown outcome) for that run.
// The payload is used only to find the run; every fact that decides is read from GitHub itself or the artifact.
//   evidence({ gh, git, repo, cloud, core, artifact, decision, engine, engineManifest }) -> { ok: true, run, deployment, newest } | { ok: false, reasons }
//     (newest: the commit of DEV's newest successful record, for the person who approves: since())
//   discover({ gh, repo, cloud }) -> the run id to download; it authorizes nothing
//   node web/cloud/deploy/dev-evidence.mjs --discover <cloud>                    (prints the run id; exit 3: not evidence)
//   node web/cloud/deploy/dev-evidence.mjs <cloud> <core> <artifact-dir> <decision.json> <prod-engine-manifest.json>
//     (env GITHUB_TOKEN, REPO; run in a full clone at master's head)
//     with GH_CLI=1 it reads through the person's own `gh api` instead of a token in the environment (GET only, as
//     the supervised promotion runs it): the token stays inside gh, never in this process.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gitOps } from "../auto-dev/git.mjs";
import { makeGitHub } from "../auto-dev/github.mjs";
import { ENV } from "./records.mjs";
import { ghCliFetch } from "./gh-cli.mjs";

export { ghCliFetch };

const SHA = /^[0-9a-f]{40}$/;
export const WORKFLOW = ".github/workflows/cloud-dev.yml";
export const BOT = "github-actions[bot]";

/** Whether a record's deploy succeeded and stayed good, from all of its statuses, newest first: the newest is success, or
 * inactive (superseded) with success the newest under that; and no failure or error among them. */
export function deployed(states) {
  return states.find((s) => s !== "inactive") === "success" && !states.some((s) => s === "failure" || s === "error");
}

async function statesOf(gh, repo, id) {
  const { items, complete } = await gh.list(`/repos/${repo}/deployments/${id}/statuses`, null);
  if (!complete) throw new Error(`the statuses of record ${id} weren't all read`);
  // (newest first, whatever order the answer has: by id, which grows)
  return items.map((s) => ({ id: Number(s.id), state: String(s.state) })).sort((a, b) => b.id - a.id).map((s) => s.state);
}

/** The workflow's successful dev-site deployment at the cloud commit: { deployment, runId, manifestSha } or null. */
async function findDeployment(gh, repo, cloud) {
  const { items, complete } = await gh.list(`/repos/${repo}/deployments?environment=${ENV}&sha=${cloud}`, null);
  if (!complete) throw new Error("the dev-site deployments at that commit weren't all read");
  for (const d of items) {
    if (d.sha !== cloud || d.environment !== ENV || d.creator?.login !== BOT) continue;
    if (d.payload?.attempt === true) continue;
    if (!deployed(await statesOf(gh, repo, d.id))) continue;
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

export async function evidence({ gh, git, repo, cloud, core, artifact, decision, engine, engineManifest }) {
  const reasons = [];
  if (!SHA.test(cloud ?? "") || !SHA.test(core ?? "")) return { ok: false, reasons: ["cloud and core must be full commits"] };
  if (!artifact) return { ok: false, reasons: ["the DEV run's downloaded artifact is required: discovery alone is never evidence"] };
  if (!decision) return { ok: false, reasons: ["the DEV run's downloaded decision is required"] };
  if (!/^[0-9a-f]{20}$/.test(engine ?? "") || !engineManifest) return { ok: false, reasons: ["the PROD build's engine id and its manifest are required"] };
  if (core !== cloud) reasons.push(`core ${core.slice(0, 8)} isn't the cloud commit ${cloud.slice(0, 8)}: one repository has one commit`);
  let found;
  try { found = await findDeployment(gh, repo, cloud); } catch (e) { return { ok: false, reasons: [e.message] }; }
  if (!found) return { ok: false, reasons: [...reasons, `no successful dev-site deployment of ${cloud.slice(0, 8)} by the workflow (${BOT})`] };
  const run = await gh.get(`/repos/${repo}/actions/runs/${found.runId}`);
  if (run.path !== WORKFLOW) reasons.push(`run ${found.runId} is ${run.path}, not ${WORKFLOW}`);
  if (run.repository?.full_name !== repo || run.head_repository?.full_name !== repo) reasons.push(`run ${found.runId} isn't this repository's own`);
  if (run.head_branch !== "master") reasons.push(`run ${found.runId} ran on ${run.head_branch}, not master`);
  if (!["schedule", "workflow_dispatch"].includes(run.event)) reasons.push(`run ${found.runId} was a ${run.event} event`);
  if (run.status !== "completed" || run.conclusion !== "success") reasons.push(`run ${found.runId} is ${run.status}/${run.conclusion}, not completed/success`);
  // (the last attempt's jobs: a build-only run has a release and a decision too, and its deploy job is skipped)
  const jobs = await gh.list(`/repos/${repo}/actions/runs/${found.runId}/jobs`, "jobs");
  const ran = jobs.items.filter((j) => j.name === "deploy");
  if (!jobs.complete || ran.length !== 1 || ran[0].conclusion !== "success") reasons.push(`run ${found.runId}'s deploy job is ${jobs.complete ? ran.map((j) => j.conclusion).join(", ") || "missing" : "in a list that wasn't all read"}, not one success`);
  const at = String(run.head_sha), master = git.revParse("HEAD");
  if (!git.has(master) || !git.has(at) || !git.isFirstParentAncestor(at, master)) reasons.push(`run ${found.runId} ran at ${at.slice(0, 8)}, which isn't on master's first-parent line`);
  else if (!git.isFirstParentAncestor(cloud, at)) reasons.push(`run ${found.runId} ran at ${at.slice(0, 8)}, whose first-parent line doesn't have the cloud commit ${cloud.slice(0, 8)}`);
  const arts = await gh.list(`/repos/${repo}/actions/runs/${found.runId}/artifacts`, "artifacts");
  for (const [what, name] of [["release", `release-${found.runId}`], ["decision", "decision"]]) {
    const art = arts.items.find((a) => a.name === name);
    if (!art || art.expired) reasons.push(`run ${found.runId}'s ${what} artifact is ${art ? "expired" : "missing"}`);
  }
  // (any failure record for that run: a failed deploy, a rollback or an unknown outcome is never promotable)
  const all = await gh.list(`/repos/${repo}/deployments?environment=${ENV}`, null);
  if (!all.complete) reasons.push("the dev-site records weren't all read");
  for (const d of all.items) {
    if (String(d.payload?.run_id ?? "") !== found.runId || d.id === found.deployment) continue;
    const states = await statesOf(gh, repo, d.id);
    if (!deployed(states)) reasons.push(`run ${found.runId} also has a ${states.find((s) => s !== "inactive") ?? states[0] ?? "status-less"} record (${d.id})`);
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
  try {
    const d = JSON.parse(readFileSync(decision, "utf8"));
    if (d.repo !== repo || d.main !== cloud || d.lock !== core || d.deploy?.action !== "deploy" || d.deploy.main !== cloud || d.deploy.core !== core) reasons.push(`run ${found.runId}'s decision isn't to deploy this cloud and core`);
  } catch (e) { reasons.push(`the decision can't be read: ${String(e?.message ?? e).slice(0, 160)}`); }
  if (reasons.length) return { ok: false, reasons };
  let newest = null;
  for (const d of all.items.filter((x) => x.creator?.login === BOT && x.payload?.attempt !== true).sort((a, b) => b.id - a.id)) {
    if (deployed(await statesOf(gh, repo, d.id))) { newest = d.sha; break; }
  }
  return { ok: true, run: found.runId, deployment: found.deployment, newest };
}

/** What a person approving an older commit should know, as lines: what DEV deployed last, and master's commits since
 * this one whose subject says revert.  It decides nothing: DEV may have moved on because this commit was bad. */
export function since({ git, cloud, newest }) {
  const lines = [];
  if (newest !== cloud) lines.push(`DEV has deployed ${String(newest).slice(0, 8)} since: check why before approving ${cloud.slice(0, 8)}`);
  const after = git.subjectsSince(cloud, git.revParse("HEAD"));
  const reverts = after.filter((x) => /\brevert/i.test(x));
  lines.push(`master has ${after.length} commit${after.length === 1 ? "" : "s"} after ${cloud.slice(0, 8)}, ${reverts.length} of them with "revert" in the subject${reverts.length ? ":" : ""}`);
  return [...lines, ...reverts.map((x) => `- ${x.replace(/[^\x20-\x7e]|[`<>[\]]/g, "?")}`)];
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
  const [cloud, core, dir, decision, engineManifest] = args;
  try {
    if (!engineManifest || !process.env.REPO) throw new Error("usage: REPO=o/r [GH_CLI=1] node web/cloud/deploy/dev-evidence.mjs <cloud> <core> <artifact-dir> <decision.json> <prod-engine-manifest.json>");
    const engine = JSON.parse(readFileSync(engineManifest, "utf8")).id;
    const git = gitOps(".");
    const r = await evidence({ gh, git, repo: process.env.REPO, cloud, core, artifact: dir, decision, engine, engineManifest });
    if (!r.ok) {
      for (const x of r.reasons) console.error(`  ${x}`);
      throw new Error(`no DEV evidence for cloud ${cloud.slice(0, 8)} on core ${core.slice(0, 8)}`);
    }
    console.log(`DEV evidence: cloud ${cloud.slice(0, 8)} on core ${core.slice(0, 8)}, run ${r.run}, deployment ${r.deployment}; the artifact's MANIFEST and engine ${engine} are the PROD build's`);
    for (const x of since({ git, cloud, newest: r.newest })) console.log(x);
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
