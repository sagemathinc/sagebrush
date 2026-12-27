#!/usr/bin/env node
// The DEV delete probe's runner (web/cloud/sync/dev-delete-probe.ts): one request, its answer recorded and judged
// (and, after a run that gave no answer, one cleanup).
//
//   DEV_AUTH_TOKEN=... EXPECT_VERSION=<the deployment's version id> OP=run node web/cloud/sync/dev-delete-probe.mjs
//                                                                    (a fresh run id, printed first)
//   DEV_AUTH_TOKEN=... EXPECT_VERSION=... OP=check RUN=<id> node ...  (70 minutes to 40 hours after the run)
//   DEV_AUTH_TOKEN=... OP=cleanup RUN=<id> node ...                                  (then again, 70 minutes or more later)
//
// The token comes from the environment only, is sent only in the request's body, and is never printed or recorded.  No
// request is retried.  Exit 0 only if every step passed; a cleanup that left anything, or is still waiting, exits 1 and
// says to run it again.  (A cleanup passes whichever deployment answers.)  The record has statuses, R2's error codes, counts and the run id.
import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const { DEV_AUTH_TOKEN: token = "", OP = "", OUT_DIR: outDir = "probe-out", PROBE_ORIGIN: origin = "https://dev.sagebrush.space", EXPECT_VERSION: version = "" } = process.env;
// (cloud-dev.yml's dev-probe job names them delete-run, delete-check and delete-cleanup, and sets RUN to "" for a run)
const op = OP.replace(/^delete-/, "");
// (DEV by name, before anything is sent; or a test's own machine)
if (!/^(?:https:\/\/dev\.sagebrush\.space|http:\/\/127\.0\.0\.1:\d+)$/.test(origin)) {
  console.error("refused: the probe's one target is https://dev.sagebrush.space");
  process.exit(2);
}
const run = op === "run" ? randomBytes(8).toString("hex") : (process.env.RUN ?? "");
if (!token || (op !== "cleanup" && !version) || !["run", "check", "cleanup"].includes(op) || !/^[0-9a-f]{16}$/.test(run) || (op === "run" && process.env.RUN)) {
  console.error("needs DEV_AUTH_TOKEN, OP (run, check or cleanup), except for cleanup EXPECT_VERSION, and except for run RUN (the run id: 16 hex digits)");
  process.exit(2);
}
console.log(`run id: ${run}`);
if (op !== "cleanup") console.log(`if this is killed: at most two volumes of 14 small made-up objects each are left; OP=cleanup RUN=${run} deletes them`);
const NOT_COVERED = "the probe calls the volume's purge itself: the registry's alarm and an account's purge against real R2 are not tested by it";
const record = { what: "the DEV delete probe", op, run, origin, started: new Date().toISOString(), status: null, version: null, pass: false, steps: [], not_covered: NOT_COVERED };
mkdirSync(outDir, { recursive: true });
const file = join(outDir, `dev-delete-probe-${run}-${op}-${record.started.replace(/[^0-9TZ]/g, "")}.json`);
const save = () => writeFileSync(file, JSON.stringify(record, null, 1) + "\n");
save(); // (before the request: a run cut off is still known by its id, for its cleanup)
const ask = async (what) => {
  try {
    const r = await fetch(origin + "/api/cloud/dev/delete-probe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: what, run, token, version: what === "cleanup" ? "" : version }), signal: AbortSignal.timeout(120_000), redirect: "error" });
    const j = r.status === 200 ? await r.json() : null;
    // (only the fields the record may hold)
    return { status: r.status, answered: j !== null, version: j?.version ?? null, ran: typeof j?.ran === "string" ? j.ran.slice(0, 64) : null, again: j?.again === true, same: j?.op === what && j?.run === run && j?.pass === true, steps: (Array.isArray(j?.steps) ? j.steps : []).map(({ what, ok, status, code, count }) => ({ what, ok, status, code, count })) };
  } catch (e) {
    return { status: null, answered: false, version: null, ran: null, again: false, same: false, steps: [], error: String(e?.name ?? "error") };
  }
};
const a = await ask(op);
Object.assign(record, { status: a.status, version: a.version, steps: a.steps, ...(op === "check" ? { run_passed_on: a.ran } : {}), ...(a.error ? { error: a.error } : {}) });
record.pass = a.same && a.steps.length > 0 && a.steps.every((s) => s.ok === true) && (op === "cleanup" || a.version === version) && (op !== "check" || a.ran !== null);
// (a run that never answered may have left its volumes: one cleanup, at once.  One that answered a failure has emptied its
// own, or says it couldn't)
if (op === "run" && !a.answered) record.cleanup = (await ask("cleanup")).steps;
record.finished = new Date().toISOString();
const show = (s) => console.log(`${s.ok ? "ok  " : "FAIL"} ${s.what}${s.status === undefined ? "" : ` (${s.status}${s.code ? " " + s.code : ""})`}${s.count === undefined ? "" : ` [${s.count}]`}`);
record.steps.forEach(show);
if (record.cleanup) console.log("no answer: a cleanup was sent"), record.cleanup.forEach(show);
// (the one line to read: what passed, what didn't, and what that says about the switch)
const bad = record.steps.filter((s) => s.ok !== true).map((s) => s.what);
const why = bad.length ? `failed: ${bad.join("; ")}` : a.answered ? "its answer isn't this run's, or isn't this deployment's" : `no answer (${a.status ?? a.error})`;
const says = op === "cleanup" ? "" : !record.pass ? "; deletes may NOT be switched on for DEV" : op === "run" ? "; deletes may be switched on for DEV only once this run's check passes too" : a.ran === a.version ? "; its run passed on the same deployment: deletes may be switched on for DEV" : `; its run passed on another deployment, ${a.ran}: deletes may be switched on for DEV only if volume.ts, r2-delete.mjs and r2-auth.mjs (web/cloud/sync) are the same in both, and no R2_PARENT_ secret changed between them`;
record.result = `RESULT: ${op} ${record.pass ? "PASSED" : "DID NOT PASS"}, ${record.steps.length - bad.length} of ${record.steps.length} steps${record.pass ? "" : `; ${why}`}${says} (run ${run}, deployment ${a.version})`;
save();
console.log(record.result);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${record.result}\n\nNot covered: ${NOT_COVERED}.\n`);
console.log(`not covered: ${NOT_COVERED}`);
if (op === "run" && record.pass) console.log(`next: OP=check RUN=${run} in 70 minutes to 40 hours`);
else if (a.again) console.log(`next: OP=check RUN=${run} again (the volumes are as they were), within 40 hours of the run`);
else if (op === "run" && record.steps.length && !record.steps.some((s) => s.what === "cloud volumes are on")) console.log("nothing was made: no cleanup is needed");
else if ([...record.steps, ...(record.cleanup ?? [])].some((s) => s.what?.includes("left as it is"))) console.log("next: a person looks at what is in the volume left as it is (another cleanup leaves it too), then OP=cleanup for the other volume, in 70 minutes or more");
else if (op !== "cleanup" || !record.pass) console.log(`next: OP=cleanup RUN=${run} in 70 minutes or more, and again until it passes`);
console.log(`record: ${file}`);
process.exit(record.pass ? 0 : 1);
