// The keys Worker's DEV deploy (sagebrush-keys-dev, web/cloud/keys: the signer origin), the keys-dev job of
// cloud-dev.yml, which runs only after the site's deploy job has succeeded (deployed, verified and recorded).  It is
// FAIL-SAFE: no step here can fail the run's site outcome, roll anything back, halt the automation or write a record;
// any failure is reported (the run's summary, and a line on the auto-dev issue if one is open), and the next cycle
// goes on as usual.  The workflow lint (check-workflow.mjs) holds the job to that.
//   node web/cloud/deploy/keys-dev.mjs check <release-dir> <cloud> <core> <run-id> <state-dir>
//     the artifact (verifyArtifact, as the deploy job checked it) and, when it holds the keys Worker, its control data
//     exactly the reviewed keys-dev-output.expected.json (checkKeysOutput); writes check.json { keys, deploy, ok, reason }
//   node web/cloud/deploy/keys-dev.mjs readback <deploy.log> <state-dir>          (CLOUDFLARE_API_TOKEN, AUTO_DEV_MESSAGE)
//     the keys Worker's live version is the one this run's cf deploy reported, as dev-state.mjs's `after` proves the
//     site's (the reported id, cross-checked against the deployment carrying this run's message); reads only
//   node web/cloud/deploy/keys-dev.mjs health <state-dir>
//     GET https://keys-dev.sagebrush.space/healthz: 200 with exactly "sagebrush-keys ok\n"; a name that doesn't resolve
//     is "keys domain not attached yet" (expected until a person attaches it, once, after the first deploy)
//   node web/cloud/deploy/keys-dev.mjs report <state-dir>                         (KEYS_NPM, KEYS_DEPLOY: the steps' outcomes)
//     the summary (GITHUB_STEP_SUMMARY), and, on a failure, a line on the open auto-dev issue (never a new issue)
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyArtifact } from "./artifact.mjs";
import { checkKeysOutput, KEYS_WORKER, KEYS_DOMAIN } from "./worker-config.mjs";
import { cfApi, after } from "./dev-state.mjs";
import { note, plain } from "./issue.mjs";
import { makeGitHub } from "../auto-dev/github.mjs";

export const HEALTH_URL = `https://${KEYS_DOMAIN}/healthz`;
export const HEALTH = "sagebrush-keys ok\n";
const NOT_ATTACHED = "keys domain not attached yet";

/** The artifact's keys Worker: { keys, deploy: "yes" | "no", ok, reason }.  Never throws for the keys Worker's sake. */
export function checkKeys(dir, { cloud, core, runId, expected }) {
  let m;
  try { m = verifyArtifact(dir, { cloud, core, runId }); } catch (e) { return { keys: "unknown", deploy: "no", ok: false, reason: `the artifact doesn't verify: ${e.message}` }; }
  const keys = m.keys ?? "absent";
  if (keys === "absent") return { keys, deploy: "no", ok: true, reason: "keys Worker: not in this commit" };
  if (keys !== "built") return { keys, deploy: "no", ok: false, reason: "keys Worker: its build failed (the build job's log): not deployed" };
  try {
    const w = checkKeysOutput(join(dir, "keys-dev", "output"), expected);
    return { keys, deploy: "yes", ok: true, reason: `keys Worker: ${w.name} with ${w.bindings} binding(s), control data as reviewed, no domains` };
  } catch (e) { return { keys, deploy: "no", ok: false, reason: `keys Worker: not the reviewed one, not deployed: ${e.message}` }; }
}

/** The keys Worker's live version is this run's own: dev-state.mjs's `after`, on a read-only view of its versions. */
export async function readback({ cf, message, deployLog }) {
  // (read-only: only the two reads `after` makes; the keys Worker is never rolled back)
  const view = { activeVersion: () => cf.activeVersion(), ownedBy: (m) => cf.ownedBy(m) };
  const r = await after({ priorState: { version: null }, cf: view, message, deployLog });
  return { ok: r.deployed === "true", ours: r.ours, live: r.live, reason: r.deployed === "true" ? `keys Worker: live version ${r.live}, this run's` : `keys Worker: the live version isn't positively this run's (ours ${r.ours ?? "none identified"}, live ${r.live ?? "unreadable"}${r.reason ? `: ${r.reason}` : ""})` };
}

// (a name that doesn't resolve: the domain isn't attached to the Worker yet; DNS answers that, before any request)
const unresolved = (e) => ["ENOTFOUND", "EAI_NONAME", "EAI_NODATA"].includes(e?.cause?.code ?? e?.code);

/** GET /healthz, bounded: at most `tries` requests of 10 s each, `pause` ms apart.  { state: ok | not attached | failed, reason } */
export async function health({ fetchImpl = fetch, tries = 3, pause = 5_000 } = {}) {
  let last = "";
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, pause));
    let r, body;
    try {
      r = await fetchImpl(HEALTH_URL, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000) });
      body = await r.text();
    } catch (e) {
      if (unresolved(e)) return { state: "not attached", reason: `${NOT_ATTACHED} (${KEYS_DOMAIN} doesn't resolve): expected until a person attaches it to ${KEYS_WORKER}` };
      last = `GET ${HEALTH_URL} failed: ${String(e?.cause?.code ?? e?.message ?? e).slice(0, 120)}`;
      continue;
    }
    if (r.status === 200 && body === HEALTH) return { state: "ok", reason: `keys Worker: ${HEALTH_URL} answers ${JSON.stringify(HEALTH)}` };
    last = `GET ${HEALTH_URL} answered ${r.status} ${JSON.stringify(String(body).slice(0, 80))}, not 200 ${JSON.stringify(HEALTH)}`;
  }
  return { state: "failed", reason: `keys Worker: ${last}` };
}

/** The keys job's outcome from its steps: { failed, lines }.  failed: a keys failure worth a person's look (never the site's). */
export function keysReport({ check, npm, deploy, readback: rb, health: h }) {
  const lines = [];
  if (!check) return { failed: true, lines: ["keys Worker: the artifact's keys Worker couldn't be checked (the check step's log): not deployed"] };
  lines.push(check.reason);
  if (!check.ok) return { failed: true, lines };
  if (check.deploy !== "yes") return { failed: false, lines };
  if (npm !== "success") return { failed: true, lines: [...lines, `keys Worker: the cf CLI's install ${npm}: not deployed`] };
  if (deploy !== "success") return { failed: true, lines: [...lines, `keys Worker: cf deploy ${deploy} (its step's log): no rollback, nothing else touched`] };
  lines.push("keys Worker: cf deploy --prebuilt --mode dev passed");
  let failed = false;
  if (!rb) { failed = true; lines.push("keys Worker: the version read-back recorded nothing (its step's log)"); }
  else { lines.push(rb.reason); if (!rb.ok) failed = true; }
  if (!h) { failed = true; lines.push("keys Worker: the health check recorded nothing (its step's log)"); }
  else { lines.push(h.reason); if (h.state === "failed") failed = true; }
  return { failed, lines };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, ...a] = process.argv.slice(2);
  const read = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return null; } };
  const put = (dir, name, v) => writeFileSync(join(dir, name), JSON.stringify(v) + "\n");
  try {
    if (cmd === "check" && a.length === 5) {
      const [dir, cloud, core, runId, state] = a;
      const expected = JSON.parse(readFileSync(new URL("./keys-dev-output.expected.json", import.meta.url), "utf8"));
      const c = checkKeys(dir, { cloud, core, runId, expected });
      put(state, "check.json", c);
      console.log(c.reason);
      process.exit(c.ok ? 0 : 1);
    } else if (cmd === "readback" && a.length === 2) {
      let deployLog = "";
      try { deployLog = readFileSync(a[0], "utf8"); } catch {}
      const cf = cfApi({ token: process.env.CLOUDFLARE_API_TOKEN, account: process.env.CLOUDFLARE_ACCOUNT_ID, worker: KEYS_WORKER });
      const r = await readback({ cf, message: process.env.AUTO_DEV_MESSAGE, deployLog });
      put(a[1], "readback.json", r);
      console.log(r.reason);
      process.exit(r.ok ? 0 : 1);
    } else if (cmd === "health" && a.length === 1) {
      const h = await health();
      put(a[0], "health.json", h);
      console.log(h.reason);
      process.exit(h.state === "failed" ? 1 : 0);
    } else if (cmd === "report" && a.length === 1) {
      const r = keysReport({ check: read(join(a[0], "check.json")), npm: process.env.KEYS_NPM || "skipped", deploy: process.env.KEYS_DEPLOY || "skipped", readback: read(join(a[0], "readback.json")), health: read(join(a[0], "health.json")) });
      const text = [`### The keys Worker (${KEYS_WORKER}, DEV): ${r.failed ? "FAILED (the site's deploy is unaffected)" : "ok"}`, "", ...r.lines.map((l) => `- ${l}`), ""].join("\n");
      console.log(text);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
      if (r.failed) {
        console.log(`::warning::keys Worker failed (the site's deploy is unaffected): ${r.lines.at(-1)}`);
        // (a line on the issue already open for the automation; a keys failure stops nothing, so it never opens one)
        if (process.env.REPO) {
          const body = [`**The keys Worker (${KEYS_WORKER}) failed on DEV; the site's deploy is unaffected, nothing was rolled back or halted**`, "", ...r.lines.map((l) => `- ${plain(l)}`), `- run: ${process.env.RUN_URL ?? ""}`].join("\n");
          const n = await note({ gh: makeGitHub({ token: process.env.GITHUB_TOKEN }), repo: process.env.REPO, title: "", body, open: false });
          console.log(n ?? "no open auto-dev issue: the keys failure is in this run's summary only");
        }
      }
    } else {
      console.error("usage: keys-dev.mjs check <release-dir> <cloud> <core> <run-id> <state-dir> | readback <deploy.log> <state-dir> | health <state-dir> | report <state-dir>");
      process.exit(64);
    }
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
