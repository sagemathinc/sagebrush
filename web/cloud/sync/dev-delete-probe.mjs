#!/usr/bin/env node
// The DEV delete probe's runner (web/cloud/sync/dev-delete-probe.ts): one request, its answer recorded and judged.
//
//   DEV_AUTH_TOKEN=... EXPECT_VERSION=<the deployment's version id> OP=run node web/cloud/sync/dev-delete-probe.mjs
//                                                                    (a fresh run id, printed first)
//   DEV_AUTH_TOKEN=... EXPECT_VERSION=... OP=check RUN=<id> node ...  (70 minutes to 40 hours after the run)
//   DEV_AUTH_TOKEN=... OP=cleanup RUN=<id> node ...                                  (then again, 70 minutes or more later)
//
// The token comes from the environment only, is sent only in the request's body, and is never printed or recorded.  No
// request is retried.  Exit 0 only if every step passed; a cleanup that left anything, or is still waiting, exits 1 and
// says to run it again.  The record has statuses, R2's error codes, counts and the run id.
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const { DEV_AUTH_TOKEN: token = "", OP: op = "", OUT_DIR: outDir = "probe-out", PROBE_ORIGIN: origin = "https://dev.sagebrush.space", EXPECT_VERSION: version = "" } = process.env;
const run = op === "run" ? randomBytes(8).toString("hex") : (process.env.RUN ?? "");
if (!token || (op !== "cleanup" && !version) || !["run", "check", "cleanup"].includes(op) || !/^[0-9a-f]{16}$/.test(run) || (op === "run" && process.env.RUN)) {
  console.error("needs DEV_AUTH_TOKEN, OP (run, check or cleanup), except for cleanup EXPECT_VERSION, and except for run RUN (the run id: 16 hex digits)");
  process.exit(2);
}
console.log(`run id: ${run}`);
const NOT_COVERED = "the probe calls the volume's purge itself: the registry's alarm and an account's purge against real R2 are not tested by it";
const record = { what: "the DEV delete probe", op, run, origin, started: new Date().toISOString(), status: null, version: null, pass: false, steps: [], not_covered: NOT_COVERED };
mkdirSync(outDir, { recursive: true });
const file = join(outDir, `dev-delete-probe-${run}-${op}-${record.started.replace(/[^0-9TZ]/g, "")}.json`);
const save = () => writeFileSync(file, JSON.stringify(record, null, 1) + "\n");
save(); // (before the request: a run cut off is still known by its id, for its cleanup)
try {
  const r = await fetch(origin + "/api/cloud/dev/delete-probe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, run, token }), signal: AbortSignal.timeout(120_000), redirect: "error" });
  record.status = r.status;
  const j = r.status === 200 ? await r.json() : null;
  if (j) {
    record.version = j.version;
    // (only the fields the record may hold)
    record.steps = (Array.isArray(j.steps) ? j.steps : []).map(({ what, ok, status, code, count }) => ({ what, ok, status, code, count }));
    record.pass = j.pass === true && j.op === op && j.run === run && record.steps.length > 0 && record.steps.every((s) => s.ok === true) && (!version || j.version === version);
  }
} catch (e) {
  record.error = String(e?.name ?? "error");
}
record.finished = new Date().toISOString();
save();
for (const s of record.steps) console.log(`${s.ok ? "ok  " : "FAIL"} ${s.what}${s.status === undefined ? "" : ` (${s.status}${s.code ? " " + s.code : ""})`}${s.count === undefined ? "" : ` [${s.count}]`}`);
console.log(`${record.pass ? "PASS" : "FAIL"}: ${op}, run ${run}, HTTP ${record.status ?? record.error}, deployment ${record.version}`);
console.log(`not covered: ${NOT_COVERED}`);
if (op === "run") console.log(`next: ${record.pass ? `OP=check RUN=${run} in 70 minutes to 40 hours, then ` : ""}OP=cleanup RUN=${run} until it passes`);
if (op === "cleanup" && !record.pass) console.log(`not finished: run OP=cleanup RUN=${run} again, 70 minutes or more after the first`);
console.log(`record: ${file}`);
process.exit(record.pass ? 0 : 1);
