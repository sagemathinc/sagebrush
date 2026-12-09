// The write-ahead attempt (dev-auto-deploy r3 §6; SEC's H2): before cf deploy, a durable `dev-site` record of the
// attempt, status in_progress, naming the run, its message and the prior version; it gets its terminal status only when
// the run knows its outcome.  A runner lost mid-deploy, a timeout, or a record that couldn't be written leaves it
// in_progress, and the plan (gates.mjs haltOf) then halts every later cycle until a person resumes: a release of the
// concurrency group never proves that a remote request finished.
//   node web/cloud/deploy/attempt.mjs start <decision.json> <prior.json> <attempt.json>    (before cf deploy; fails closed)
//   node web/cloud/deploy/attempt.mjs finish <attempt.json> <success|failure> <description>
//   (env GITHUB_TOKEN with deployments: write, REPO, RUN_URL, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, AUTO_DEV_MESSAGE)
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeGitHub } from "../auto-dev/github.mjs";
import { ENV } from "./records.mjs";

export const MESSAGE = /^auto-dev run (\d+) attempt (\d+)$/;

export function attemptPayload({ decision, priorState, runId, runAttempt, message }) {
  const d = decision?.deploy;
  if (!d?.main || !d?.core) throw new Error("the decision has no deploy part");
  if (!/^\d+$/.test(String(runId)) || !/^\d+$/.test(String(runAttempt))) throw new Error("the run id and attempt must be numbers");
  if (message !== `auto-dev run ${runId} attempt ${runAttempt}`) throw new Error(`the message isn't this run's: ${message}`);
  if (typeof priorState?.version !== "string") throw new Error("no prior version");
  return { attempt: true, cloud: d.main, core: d.core, run_id: String(runId), run_attempt: String(runAttempt), message, prior_version: priorState.version };
}

export async function start({ gh, repo, payload, logUrl }) {
  const d = await gh.send("POST", `/repos/${repo}/deployments`, { ref: payload.cloud, environment: ENV, auto_merge: false, required_contexts: [], payload, transient_environment: false, production_environment: false, description: `DEV deploy attempt, run ${payload.run_id}` });
  if (d.status !== 201) throw new Error(`no attempt record (${d.status})`);
  const s = await gh.send("POST", `/repos/${repo}/deployments/${d.data.id}/statuses`, { state: "in_progress", description: `cf deploy by run ${payload.run_id} attempt ${payload.run_attempt}`, log_url: logUrl });
  if (s.status !== 201) throw new Error(`no in_progress status on attempt ${d.data.id} (${s.status})`);
  return d.data.id;
}

export async function finish({ gh, repo, id, state, description, logUrl }) {
  if (!["success", "failure"].includes(state)) throw new Error(`an attempt finishes as success or failure, not ${state}`);
  const s = await gh.send("POST", `/repos/${repo}/deployments/${id}/statuses`, { state, description: String(description).slice(0, 140), log_url: logUrl });
  if (s.status !== 201) throw new Error(`no terminal status on attempt ${id} (${s.status})`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, a, b, c] = process.argv.slice(2);
  const e = process.env;
  try {
    if (!e.REPO) throw new Error("REPO isn't set");
    const gh = makeGitHub({ token: e.GITHUB_TOKEN });
    if (cmd === "start" && c) {
      const payload = attemptPayload({ decision: JSON.parse(readFileSync(a, "utf8")), priorState: JSON.parse(readFileSync(b, "utf8")), runId: e.GITHUB_RUN_ID, runAttempt: e.GITHUB_RUN_ATTEMPT, message: e.AUTO_DEV_MESSAGE });
      const id = await start({ gh, repo: e.REPO, payload, logUrl: e.RUN_URL });
      writeFileSync(c, JSON.stringify({ id, ...payload }) + "\n");
      console.log(`attempt record ${id}: in_progress, ${payload.message}, prior ${payload.prior_version}`);
    } else if (cmd === "finish" && c) {
      const at = JSON.parse(readFileSync(a, "utf8"));
      await finish({ gh, repo: e.REPO, id: at.id, state: b, description: c, logUrl: e.RUN_URL });
      console.log(`attempt record ${at.id}: ${b}`);
    } else {
      console.error("usage: attempt.mjs start <decision> <prior> <attempt.json> | finish <attempt.json> <success|failure> <description>");
      process.exit(64);
    }
  } catch (err) {
    console.error(`FAILED: ${err.message}`);
    process.exit(1);
  }
}
