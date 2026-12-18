// A person's rollback of one DEV Worker to a version id they name (cloud-dev-rollback.yml, dispatch only, Dec 9 2026):
// DEV recovered without a change made by hand in Cloudflare's dashboard.  (Dec 9 2026: cloud-dev.yml run 48350159035
// halted DEV on an "unknown" outcome while its own version was live; only a rollback of sagebrush-site-dev to the
// baseline's version let a dispatch with resume pass the prior-state check.)
// It rolls back, reads back and reports; it never clears a halt, writes a deployment record or moves the baseline: the
// next step is a person's dispatch of cloud-dev.yml (mode deploy, resume true), whose prior-state check then compares
// what is live with the baseline as usual (dev-state.mjs prior).
// Cloudflare is reached only through dev-state.mjs's cfApi (activeVersion, rollbackTo); the inputs come only from the
// environment, and nothing reaches a shell.
//   node web/cloud/deploy/dev-rollback.mjs validate     (ROLLBACK_WORKER, ROLLBACK_VERSION, ROLLBACK_REASON)
//     the inputs: a Worker this rollback may touch, a full version id, a reason; exit 1 when refused
//   node web/cloud/deploy/dev-rollback.mjs roll         (the same, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID)
//     the live version (before); the version already live: nothing to do; else rollbackTo, then the live version read
//     every VERIFY_POLL_MS for up to VERIFY_WAIT_MS until it is the one named; the result, one line of JSON, to
//     $GITHUB_OUTPUT as result=...; exit 1 unless the version named is live at the end
//   node web/cloud/deploy/dev-rollback.mjs report      (the same inputs, ROLLBACK_RESULT, ROLLBACK_JOB, GITHUB_TOKEN,
//                                                       REPO, RUN_URL, GITHUB_ACTOR)
//     DEV's public answer, reported only (the site's /api/version n and core, or the keys Worker's /healthz); the job
//     summary; and a comment on the open auto-dev issue, never a new one; exit 1 when there is no result to report or
//     the comment fails
// A rollback restores the Worker's code and configuration only, never what a version wrote while it was live.
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cfApi, parseStamp, VERIFY_WAIT_MS, VERIFY_POLL_MS, WORKER, SITE } from "./dev-state.mjs";
import { health } from "./keys-dev.mjs";
import { KEYS_WORKER } from "./worker-config.mjs";
import { note, plain } from "./issue.mjs";
import { makeGitHub } from "../auto-dev/github.mjs";

// (the DEV Workers the DEV Worker token covers today; the workflow's choice input lists exactly these)
export const WORKERS = [WORKER, KEYS_WORKER];
export const VERSION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const REASON_MAX = 500;
export const NEXT = "a person dispatches cloud-dev mode=deploy resume=true (its prior-state check compares the live version with the baseline's)";

/** The inputs, checked: { worker, version, reason }, or a throw naming what is refused (never echoing a bad value whole). */
export function validate({ worker, version, reason }) {
  const why = [];
  if (!WORKERS.includes(worker)) why.push(`the worker isn't one of ${WORKERS.join(", ")}`);
  if (typeof version !== "string" || !VERSION.test(version)) why.push("the version isn't a full Cloudflare version id (lowercase hex 8-4-4-4-12)");
  const r = typeof reason === "string" ? reason.trim() : "";
  if (!r) why.push("no reason given");
  else if (r.length > REASON_MAX) why.push(`the reason is longer than ${REASON_MAX} characters`);
  if (why.length) throw new Error(`refused: ${why.join("; ")}`);
  return { worker, version, reason: r };
}

/**
 * The rollback: { worker, version, before, after, outcome, ok, reads, reason? }.  outcome: "already live" (nothing
 * done) | "rolled back, read back" | "unknown" (the live version couldn't be read first: nothing done) | "rollback
 * failed" | "read-back failed".  The read-back polls as dev-state.mjs's verify does: a read every pollMs while the
 * version named isn't live, no read starting past waitMs; a failed read is one more read that didn't see it.
 */
export async function rollback({ worker, version, cf, waitMs = VERIFY_WAIT_MS, pollMs = VERIFY_POLL_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => performance.now() }) {
  const out = { worker, version, before: null, after: null, reads: 0 };
  try { out.before = await cf.activeVersion(); } catch (e) { return { ...out, outcome: "unknown", ok: false, reason: `the live version can't be read: ${e.message}: nothing done` }; }
  if (out.before === version) return { ...out, after: version, outcome: "already live", ok: true, reason: `${version} is already live: nothing to do` };
  try { await cf.rollbackTo(version); } catch (e) {
    // (a request that failed may yet have landed, e.g. its response timed out: what is live now is read once; the
    // version named live is a rollback read back, with the request's error kept as a diagnostic (Codex #7794))
    try { out.after = await cf.activeVersion(); out.reads = 1; } catch {}
    if (out.after === version) return { ...out, outcome: "rolled back, read back", ok: true, reason: `the rollback request reported an error (${e.message}), but ${version} is live` };
    return { ...out, outcome: "rollback failed", ok: false, reason: e.message };
  }
  let last = null;
  const read = async () => {
    out.reads++;
    try { out.after = await cf.activeVersion(); last = null; } catch (e) { out.after = null; last = e.message; }
  };
  const t0 = now(), waited = () => Math.max(0, now() - t0);
  await read();
  while (out.after !== version && out.reads <= Math.floor(waitMs / pollMs) && waited() + pollMs <= waitMs) {
    await sleep(pollMs);
    // (no read starts past the limit, however late the timer woke: a version seen only after it is a failure)
    if (waited() > waitMs) break;
    await read();
  }
  if (out.after === version) return { ...out, outcome: "rolled back, read back", ok: true };
  return { ...out, outcome: "read-back failed", ok: false, reason: `the live version is ${out.after ?? `unreadable (${last})`}, not ${version}, after ${Math.round(waited() / 1000)} s and ${out.reads} reads` };
}

/** DEV's public answer for the Worker, a line for the record; reported only, never thrown. */
export async function publicCheck(worker, { fetchImpl = fetch, healthImpl = health } = {}) {
  if (worker === KEYS_WORKER) {
    try { return (await healthImpl({ fetchImpl })).reason; } catch (e) { return `keys Worker: the health check failed: ${String(e?.message ?? e).slice(0, 120)}`; }
  }
  try {
    const r = await fetchImpl(`${SITE}/api/version`, { headers: { accept: "application/json" }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (r.status !== 200) return `${SITE}/api/version answered ${r.status}`;
    const s = parseStamp(await r.json().catch(() => null));
    return s ? `${SITE}/api/version: n${s.n}, core ${s.core.slice(0, 12)}, built ${s.built}` : `${SITE}/api/version answers something that isn't {core, n, built}`;
  } catch (e) { return `GET ${SITE}/api/version failed: ${String(e?.cause?.code ?? e?.message ?? e).slice(0, 120)}`; }
}

/** The record's lines: the facts, the check, and the next step. result: rollback()'s, or null (the roll job left none). */
export function recordLines({ result, worker, version, reason, actor, runUrl, job, check }) {
  const ok = result?.ok === true;
  const head = !result
    ? `DEV rollback of ${worker} to ${version}: no result (the rollback job ${job || "didn't run"}; its log)`
    : `DEV rollback of ${result.worker} to ${result.version}: ${result.outcome}${ok ? "" : " (FAILED)"}`;
  const lines = [
    `worker: ${result?.worker ?? worker}`,
    `version requested: ${result?.version ?? version}`,
    `live before: ${result?.before ?? "unknown"}`,
    `live after: ${result?.after ?? "unknown"}${result?.reads ? ` (${result.reads} reads)` : ""}`,
    ...(result?.reason ? [`detail: ${result.reason}`] : []),
    `reason given: ${reason}`,
    `dispatched by: ${actor}`,
    ...(check ? [`DEV's answer (reported only): ${check}`] : []),
    `run: ${runUrl}`,
    "halt and baseline: untouched (this workflow records no deployment and clears no halt)",
    `next: ${ok ? NEXT : "a person looks at the run's log before anything else; nothing was cleared"}`,
  ];
  return { ok, head, lines };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2];
  const env = process.env;
  const inputs = () => validate({ worker: env.ROLLBACK_WORKER, version: env.ROLLBACK_VERSION, reason: env.ROLLBACK_REASON });
  try {
    if (cmd === "validate" && process.argv.length === 3) {
      const v = inputs();
      console.log(`inputs: ${v.worker} to ${v.version}`);
    } else if (cmd === "roll" && process.argv.length === 3) {
      const v = inputs();
      const cf = cfApi({ token: env.CLOUDFLARE_API_TOKEN, account: env.CLOUDFLARE_ACCOUNT_ID, worker: v.worker });
      const r = await rollback({ worker: v.worker, version: v.version, cf });
      if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `result=${JSON.stringify(r)}\n`);
      console.log(`rollback ${v.worker}: ${r.outcome}; before ${r.before ?? "unreadable"}, after ${r.after ?? "unreadable"}${r.reason ? ` (${r.reason})` : ""}`);
      process.exit(r.ok ? 0 : 1);
    } else if (cmd === "report" && process.argv.length === 3) {
      // (a refused input is reported as it is refused; the inputs are printed only through plain())
      let worker = String(env.ROLLBACK_WORKER ?? ""), version = String(env.ROLLBACK_VERSION ?? ""), reason = String(env.ROLLBACK_REASON ?? "");
      let refused = null;
      try { ({ worker, version, reason } = inputs()); } catch (e) { refused = e.message; }
      let result = null;
      try { result = env.ROLLBACK_RESULT ? JSON.parse(env.ROLLBACK_RESULT) : null; } catch {}
      // (the record is of the inputs checked: a result for another Worker or version than the inputs is no result)
      if (refused || !result || result.worker !== worker || result.version !== version) result = null;
      const check = result ? await publicCheck(worker) : null;
      const r = recordLines({ result, worker: plain(worker).slice(0, 80), version: plain(version).slice(0, 80), reason: plain(refused ? reason.slice(0, REASON_MAX) : reason), actor: plain(env.GITHUB_ACTOR ?? "?"), runUrl: env.RUN_URL ?? "", job: env.ROLLBACK_JOB ?? "", check: check && plain(check) });
      if (refused) r.lines.unshift(`inputs ${plain(refused)}`);
      const text = [`### ${plain(r.head)}`, "", ...r.lines.map((l) => `- ${l}`), ""].join("\n");
      console.log(text);
      if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, text + "\n");
      // (a line on the issue already open for the automation, as keys-dev.mjs adds; a rollback never opens one)
      let posted = true;
      if (env.REPO && result) {
        const body = [`**${plain(r.head)}**`, "", ...r.lines.map((l) => `- ${l}`), "", "A rollback restores the Worker's code and configuration only, never what a version wrote while it was live."].join("\n");
        try {
          const n = await note({ gh: makeGitHub({ token: env.GITHUB_TOKEN }), repo: env.REPO, title: "", body, open: false });
          console.log(n ?? "no open auto-dev issue: the rollback is in this run's summary only");
        } catch (e) { posted = false; console.error(`FAILED: the comment on the auto-dev issue: ${e.message}`); }
      }
      process.exit(result && posted ? 0 : 1);
    } else {
      console.error("usage: dev-rollback.mjs validate | roll | report   (the inputs in the environment: ROLLBACK_WORKER, ROLLBACK_VERSION, ROLLBACK_REASON)");
      process.exit(64);
    }
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
