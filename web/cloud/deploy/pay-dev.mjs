// The payments Worker's DEV deploy (sagebrush-pay-dev, web/cloud/pay), the pay-dev job of cloud-dev.yml.  Like the keys
// Worker's (keys-dev.mjs) it runs only after the site's deploy job has succeeded, and it is FAIL-SAFE: no step here can fail
// the run's site outcome, roll anything back, halt the automation or write a record; a failure is reported (the run's
// summary, and a line on the auto-dev issue if one is open).  So a commit that has the folder comes before the one whose site
// binds the Worker.  It has no secret here, and only the site can reach it.
//   node web/cloud/deploy/pay-dev.mjs check <release-dir> <cloud> <core> <run-id> <state-dir>
//     the artifact (verifyArtifact) and, when it holds the Worker, its settings: DEV's name, no address, no secret, nothing
//     of PROD's; writes check.json { deploy, ok, reason }
//   node web/cloud/deploy/pay-dev.mjs readback <deploy.log> <state-dir>          (CLOUDFLARE_API_TOKEN, AUTO_DEV_MESSAGE)
//     its live version is the one this run's cf deploy reported (dev-state.mjs's `after`); reads only
//   node web/cloud/deploy/pay-dev.mjs report <state-dir>                         (PAY_NPM, PAY_DEPLOY: the steps' outcomes)
//     without its token (the deploy step writes `token`): "not deployed", which is no failure and goes in no issue
import { existsSync, readFileSync, readdirSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { verifyArtifact } from "./artifact.mjs";
import { cfApi, after } from "./dev-state.mjs";
import { note, plain } from "./issue.mjs";
import { innerOutput, WORKERS } from "./prod-settings.mjs";
import { PROD } from "./worker-config.mjs";
import EXPECTED from "./dev-output.expected.json" with { type: "json" };
import { makeGitHub } from "../auto-dev/github.mjs";

const PAY = WORKERS.find((w) => w.short === "pay");
export const PAY_WORKER = `${PAY.name}-dev`;
const OUT = `${PAY.short}-dev/output`;

// What DEV's settings may hold.  Its bindings: resources of ours are named …-dev there, the databases are those the DEV
// site has, and the limits' namespaces are 41xx (PROD's are 42xx).  Any other field, kind of binding or trigger, or a
// resource by another name, is refused until it is written here.
const D1 = new Set(Object.values(EXPECTED.worker.env).filter((b) => b.type === "d1").map((b) => b.id));
const dev = (name) => typeof name === "string" && /^sagebrush-[a-z0-9-]+-dev$/.test(name);
const FIELDS = ["name", "compatibilityDate", "workersDev", "previewUrls", "env", "exports", "triggers", "manifest"];
const BOUND = {
  text: [["value"], (b) => typeof b.value === "string"], "version-metadata": [[], () => true],
  worker: [["worker", "exportName"], (b) => dev(b.worker)], "durable-object": [["worker", "exportName"], (b) => dev(b.worker)],
  r2: [["name"], (b) => dev(b.name)], d1: [["name", "id"], (b) => dev(b.name) && D1.has(b.id)],
  "rate-limit": [["namespace", "simple"], (b) => /^41\d\d$/.test(b.namespace)],
};
const EXPORTS = { "durable-object": [["storage"], () => true] }, TRIGGERS = { scheduled: [["schedule"], () => true] };
/** Whether `b` is of a kind in `kinds`, has no field but its own, and is what that kind asks for. */
const known = (kinds, b) => typeof b?.type === "string" && Object.hasOwn(kinds, b.type) && Object.keys(b).every((k) => k === "type" || kinds[b.type][0].includes(k)) && kinds[b.type][1](b);
// (a dot at the end of a host's name is still that host; small and capital letters are the same)
const OURS = /(?:^|[^a-z0-9.-])(?:([a-z0-9.-]+)\.)?sagebrush\.space\.?(?![a-z0-9-]|\.[a-z0-9])/g;
const HOSTS = PROD.origins.map((o) => new URL(o).host).filter((h) => h !== "sagebrush.space");
/** Whether a text names PROD: one of its resources, or an address of it (DEV's are dev.… and …-dev.sagebrush.space). */
function ofProd(text) {
  const s = text.toLowerCase();
  return PROD.d1Ids.includes(s) || HOSTS.some((h) => s.includes(h)) || (/^sagebrush-[a-z0-9-]+$/.test(s) && !dev(s)) || [...s.matchAll(OURS)].some(([, at]) => !/^(?:.*-)?dev$/.test(at ?? ""));
}
/** Every text in a JSON value, the fields' names too. */
const texts = (v) => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...texts(x)]) : []);
/** The settings cf build wrote for DEV: the reason they aren't deployed, or null. */
function wrong(top, w) {
  if (top?.buildContext?.mode !== "dev") return `${PAY_WORKER}: it wasn't built for DEV`;
  if (!isDeepStrictEqual(top, EXPECTED.config)) return `${PAY_WORKER}: its config.json isn't the one of a DEV build`;
  for (const [name, b] of Object.entries(w.env ?? {})) if (b?.type === "secret") return `${PAY_WORKER}: its settings declare the secret ${name}, and DEV's has none`;
  for (const [name, b] of Object.entries(w.env ?? {})) if (!known(BOUND, b)) return `${PAY_WORKER}: its binding ${name} isn't to a resource of DEV's that pay-dev.mjs knows`;
  if (texts({ top, w }).some(ofProd)) return `${PAY_WORKER}: its settings name something of PROD's`;
  for (const k of Object.keys(w)) if (!FIELDS.includes(k)) return `${PAY_WORKER}: its settings have ${k}, which pay-dev.mjs doesn't know`;
  for (const [k, kinds] of [["exports", EXPORTS], ["triggers", TRIGGERS]]) if (!Object.values(w[k] ?? {}).every((x) => known(kinds, x))) return `${PAY_WORKER}: its ${k} hold something pay-dev.mjs doesn't know`;
  return null;
}
/** The artifact's payments Worker: { deploy: "yes" | "no", ok, reason }.  Never throws for its sake. */
export function checkPay(dir, { cloud, core, runId }) {
  let m;
  try { m = verifyArtifact(dir, { cloud, core, runId }); } catch (e) { return { deploy: "no", ok: false, reason: `the artifact doesn't verify: ${e.message}` }; }
  const state = m.inner?.[PAY.short];
  if (state !== "built") return state === "failed" ? { deploy: "no", ok: false, reason: "payments Worker: its build failed (the build job's log): not deployed" } : { deploy: "no", ok: true, reason: "payments Worker: not in this commit" };
  try {
    innerOutput(join(dir, OUT), { name: PAY_WORKER });
    for (const [at, names] of [["", ["v0"]], ["v0", ["config.json", "workers"]]]) if (!isDeepStrictEqual(readdirSync(join(dir, OUT, at)).sort(), names)) throw new Error(`${PAY_WORKER}: its Build Output holds more than its bundle and its settings`);
    const json = (f) => JSON.parse(readFileSync(join(dir, OUT, "v0", f), "utf8")), no = wrong(json("config.json"), json("workers/default/worker.config.json"));
    return no ? { deploy: "no", ok: false, reason: `payments Worker: not deployed: ${no}` } : { deploy: "yes", ok: true, reason: `payments Worker: ${PAY_WORKER}, no address, no secret, nothing of PROD's` };
  } catch (e) { return { deploy: "no", ok: false, reason: `payments Worker: not deployed: ${e.message}` }; }
}
/** Its live version is this run's own. */
export async function readback({ cf, message, deployLog, ...wait }) {
  // (only the two reads `after` makes)
  const r = await after({ priorState: { version: null }, cf: { activeVersion: () => cf.activeVersion(), ownedBy: (m) => cf.ownedBy(m) }, message, deployLog, ...wait }), ok = r.deployed === "true";
  return { ok, reason: ok ? `payments Worker: live version ${r.live}, this run's` : `payments Worker: the live version isn't positively this run's (ours ${r.ours ?? "none identified"}, live ${r.live ?? "unreadable"}${r.reason ? `: ${r.reason}` : ""})` };
}
/** The job's outcome from its steps: { failed, lines }, with `missing` when it has no token to deploy with. */
export function payReport({ check, npm, deploy, readback: rb, token }) {
  if (!check) return { failed: true, lines: ["payments Worker: it couldn't be checked (the check step's log): not deployed"] };
  const lines = [check.reason], end = (failed, l) => ({ failed, lines: l ? [...lines, l] : lines });
  if (!check.ok || check.deploy !== "yes") return end(!check.ok);
  if (npm !== "success") return end(true, `payments Worker: the cf CLI's install ${npm}: not deployed`);
  if (deploy !== "success" && token === "missing") return { ...end(false, "payments Worker: not deployed: the environment dev has no CF_DEV_PAY_TOKEN (README.md)"), missing: true };
  if (deploy !== "success") return end(true, `payments Worker: cf deploy ${deploy} (its step's log): no rollback, nothing else touched`);
  return end(!rb?.ok, rb?.reason ?? "payments Worker: the version read-back recorded nothing (its step's log)");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, ...a] = process.argv.slice(2);
  const read = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return null; } };
  const put = (dir, name, v) => writeFileSync(join(dir, name), JSON.stringify(v) + "\n");
  try {
    if (cmd === "check" && a.length === 5) {
      const [dir, cloud, core, runId, state] = a, c = checkPay(dir, { cloud, core, runId });
      put(state, "check.json", c);
      console.log(c.reason);
      process.exit(c.ok ? 0 : 1);
    } else if (cmd === "readback" && a.length === 2) {
      let deployLog = "";
      try { deployLog = readFileSync(a[0], "utf8"); } catch {}
      const r = await readback({ cf: cfApi({ token: process.env.CLOUDFLARE_API_TOKEN, account: process.env.CLOUDFLARE_ACCOUNT_ID, worker: PAY_WORKER }), message: process.env.AUTO_DEV_MESSAGE, deployLog });
      put(a[1], "readback.json", r);
      console.log(r.reason);
      process.exit(r.ok ? 0 : 1);
    } else if (cmd === "report" && a.length === 1) {
      const r = payReport({ check: read(join(a[0], "check.json")), npm: process.env.PAY_NPM || "skipped", deploy: process.env.PAY_DEPLOY || "skipped", readback: read(join(a[0], "readback.json")), token: existsSync(join(a[0], "token")) ? "missing" : undefined });
      const text = [`### The payments Worker (${PAY_WORKER}, DEV): ${r.failed ? "FAILED (the site's deploy is unaffected)" : r.missing ? "not deployed" : "ok"}`, "", ...r.lines.map((l) => `- ${l}`), ""].join("\n");
      console.log(text);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
      if (r.missing) console.log(`::warning::${r.lines.at(-1)}`);
      if (r.failed) {
        console.log(`::warning::payments Worker failed (the site's deploy is unaffected): ${r.lines.at(-1)}`);
        if (process.env.REPO) {
          const body = [`**The payments Worker (${PAY_WORKER}) failed on DEV; the site's deploy is unaffected, nothing was rolled back or halted**`, "", ...r.lines.map((l) => `- ${plain(l)}`), `- run: ${process.env.RUN_URL ?? ""}`].join("\n");
          const n = await note({ gh: makeGitHub({ token: process.env.GITHUB_TOKEN }), repo: process.env.REPO, title: "", body, open: false });
          console.log(n ?? "no open auto-dev issue: the failure is in this run's summary only");
        }
      }
    } else {
      console.error("usage: pay-dev.mjs check <release-dir> <cloud> <core> <run-id> <state-dir> | readback <deploy.log> <state-dir> | report <state-dir>");
      process.exit(64);
    }
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
