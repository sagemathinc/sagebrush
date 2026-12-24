// ci: web-sync.10 order=80
// The DEV probe's runner (web/cloud/sync/dev-dbsize-probe.mjs) against mocked
// responses (CORR-PR23-1, CORR-DBSIZE-5): every malformed or missing field is
// a named failed finding, and the record is still finished, frozen (0444) and
// hashed, with a nonzero exit; one run per id, the clean-up and the check
// still sent; the legacy fixture's `counted` is exactly false on its first two
// steps and exactly true after.  A well-formed control passes.  No DEV request.
//
//   node web/cloud/sync/test-probe-runner.mjs
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { SPECS, stepNames, operationCount, evaluate, expectCounted } from "./size-fixture.mts";

const here = dirname(fileURLToPath(import.meta.url));
let failures = 0, count = 0;
const ok = (cond, what) => {
  count++;
  if (!cond) (failures++, console.log("FAIL", what));
};
const VERSION = "mock-version", TOKEN = "mock-token";
const driver = createHash("sha256").update(JSON.stringify(SPECS)).digest("hex");

// a well-formed record of a fixture: every predicate holds
function goodRecord(f) {
  const spec = SPECS[f];
  const steps = stepNames(spec).map((step, i) => ({
    step, schema: spec.legacy ? "legacy" : "new", databaseSize: 50_000, do_bytes: 100_000, recount: 100_000,
    counted: expectCounted(spec, i), ratio: 0.5, ...(i ? { dSize: 0, dCharge: 0 } : {}),
  }));
  return { steps, ops: { expected: operationCount(spec), done: operationCount(spec), failed: [] } };
}
const goodRun = (f) => ({
  baseline: { tables: [], runtime_tables: [], databaseSize: 4096 }, record: goodRecord(f), error: null,
  cleanup: [{ step: "purge", ok: true }, { step: "deleteAlarm", ok: true }, { step: "deleteAll", ok: true }],
  after: { tables: [], runtime_tables: [], databaseSize: 4096 },
});
const goodCheck = { tables: [], runtime_tables: [], databaseSize: 4096, alarm: null };

/** Run the runner against a server answering `answer(op, fixture)` ({status, body}); its record, output and exit. */
async function runWith(answer, { waitMs = 20_000 } = {}) {
  const seen = [], waits = [], sockets = new Set();
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const b = JSON.parse(body);
      if (b.op === "version") waits.push({ before: seen.length, token: b.token }), sockets.add(req.socket);
      else seen.push({ op: b.op, fixture: b.fixture, run: b.run, token: b.token });
      const a = answer(b.op, b.fixture, waits.length);
      if (a.hang) return;
      res.writeHead(a.status ?? 200, { "content-type": "application/json" });
      res.end(typeof a.body === "string" ? a.body : JSON.stringify({ op: b.op, fixture: b.fixture, run: b.run, name: "doc:x:y", version: a.version ?? VERSION, driver, result: a.body }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const out = mkdtempSync(join(tmpdir(), "probe-runner-mock-"));
  const env = { ...process.env, DEV_AUTH_TOKEN: TOKEN, EXPECT_VERSION: VERSION, PROBE_ORIGIN: `http://127.0.0.1:${server.address().port}`, OUT_DIR: out, CLOUD_SHA: "c".repeat(40), WAIT_MS: String(waitMs), WAIT_POLL_MS: "10", CORE_SHA: "d".repeat(40) };
  const child = spawn(process.execPath, [join(here, "dev-dbsize-probe.mjs")], { env });
  let stdout = "", stderr = "";
  child.stdout.on("data", (d) => (stdout += d));
  child.stderr.on("data", (d) => (stderr += d));
  const code = await new Promise((r) => child.on("close", r));
  server.close();
  const files = readdirSync(out);
  const file = files.length === 1 ? join(out, files[0]) : null;
  const rec = file ? JSON.parse(readFileSync(file, "utf8")) : null;
  const mode = file ? (statSync(file).mode & 0o777).toString(8) : null;
  const sha = file ? createHash("sha256").update(readFileSync(file)).digest("hex") : null;
  return { code, stdout, stderr, rec, mode, sha, seen, waits, sockets: sockets.size };
}
/** The common fail-closed expectations, and the named failure. */
function closedFail(r, what, named) {
  ok(r.code === 1 && /^FAIL/m.test(r.stdout), `${what}: exit 1 and FAIL (exit ${r.code}; ${r.stderr.slice(0, 300)})`);
  ok(r.rec?.evaluation?.pass === false && typeof r.rec.finished === "string", `${what}: the record is finished, evaluation.pass false`);
  ok(r.mode === "444" && r.stdout.includes(`sha256: ${r.sha}`), `${what}: the record is frozen (0444) and its hash printed (${r.mode})`);
  const failed = (r.rec?.evaluation?.findings ?? []).filter((x) => !x.ok).map((x) => x.what);
  ok(failed.some((w) => named.test(w)), `${what}: a failed finding names it (${JSON.stringify(failed.slice(0, 6))})`);
  for (const f of Object.keys(SPECS)) {
    ok(r.seen.filter((s) => s.op === "run" && s.fixture === f).length === 1, `${what}: ${f}: exactly one run`);
    ok(r.seen.some((s) => s.op === "check" && s.fixture === f), `${what}: ${f}: the check was still sent`);
  }
  ok(!JSON.stringify(r.rec).includes(TOKEN) && !r.stdout.includes(TOKEN), `${what}: the token is in neither the record nor the output`);
}
const answer = (over) => (op, f, n) => over(op, f, n) ?? { body: op === "run" ? goodRun(f) : op === "check" ? goodCheck : { attempts: [] } };

// the control: well-formed answers pass
{
  const r = await runWith(answer(() => null));
  ok(r.code === 0 && /^PASS/m.test(r.stdout) && r.rec?.evaluation?.pass === true && r.mode === "444", `control: well-formed answers PASS, frozen (exit ${r.code}; ${r.stdout.split("\n").find((l) => /PASS|FAIL/.test(l))})`);
}
// the wait for the new version: nothing is sent to a fixture until 5 answers in a row are the expected version's
{
  const passed = (r, what) => ok(r.code === 0 && r.rec?.evaluation?.pass === true && r.rec.wait.agreed === true, `${what}: PASS (exit ${r.code}; ${r.stdout.slice(0, 300)} ${r.stderr.slice(0, 300)})`);
  const first = (r, what, n) => ok(r.waits.length === n && r.waits.every((w) => w.before === 0) && r.rec.wait.answers.length === n && r.rec.requests.every((q) => q.op !== "version"), `${what}: ${n} version requests, all before the first fixture, kept apart from the fixtures' (${r.waits.length})`);
  const now = await runWith(answer(() => null));
  passed(now, "wait: the version already live"), first(now, "wait: the version already live", 5);
  ok(now.sockets === 5, `wait: each version request on a connection of its own (${now.sockets})`);
  // (the old Worker's code answers 404 to the op it doesn't know; with this code already, its own version)
  const old = (upTo, a) => answer((op, f, n) => (op === "version" && n <= upTo ? a : null));
  const r1 = await runWith(old(3, { status: 404, body: "" }));
  passed(r1, "wait: an old Worker without the op"), first(r1, "wait: an old Worker without the op", 8);
  const r2 = await runWith(old(3, { version: "old-version", body: null }));
  passed(r2, "wait: an old version"), first(r2, "wait: an old version", 8);
  // (the row starts over: 4 new, 1 old, then 5 new)
  const r3 = await runWith(answer((op, f, n) => (op === "version" && n === 5 ? { version: "old-version", body: null } : null)));
  passed(r3, "wait: an old answer in between"), first(r3, "wait: an old answer in between", 10);
  // (never agreeing: the wait ends, every fixture runs once, and the answers' own versions decide)
  const never = answer((op) => (op === "version" ? { status: 404, body: "" } : null));
  const r4 = await runWith(never, { waitMs: 5000 });
  ok(r4.code === 0 && r4.rec.wait.agreed === false && r4.rec.wait.answers.length > 1 && r4.rec.wait.ms <= 20_000, `wait: past it, the fixtures' own answers decide: PASS when each is the expected version's (exit ${r4.code})`);
  const r5 = await runWith(answer((op, f) => (op === "version" || (op === "run" && f === "f1") ? { version: "old-version", body: op === "run" ? goodRun(f) : null } : null)), { waitMs: 200 });
  closedFail(r5, "wait: one fixture still answered by the old version", /every response carries the expected deployment version/);
  // (a request nobody answers is cut off at the wait's end, not after a request's own 10 s)
  const r7 = await runWith(answer((op, f, n) => (op !== "version" ? null : n < 4 ? { status: 404, body: "" } : { hang: true })), { waitMs: 1500 });
  ok(r7.code === 0 && r7.rec.wait.agreed === false && r7.rec.wait.answers.length === 4 && /Timeout/.test(r7.rec.wait.answers[3].transport_error) && r7.rec.wait.ms < 5000, `wait: an unanswered request ends with the wait (${JSON.stringify(r7.rec?.wait)})`);
  // (the route's limit, 60 a minute from one address: in any minute at most the fixtures' requests, each with a clean-up,
  //  the canary's first, and polls at the faster of the two runners' paces)
  const source = (f) => readFileSync(join(here, f), "utf8"), num = (s, re) => Number(re.exec(s)?.[1]?.replace("_", ""));
  const pace = Math.min(num(source("dev-dbsize-probe.mjs"), /WAIT_POLL_MS \?\? (\d+)/), num(source("dev-purge-canary.mjs"), /POLL_MS \?\? (\d+)/));
  const limit = num(source("../site/cloudflare.config.ts"), /SYNC_PREAUTH: bindings\.rateLimit\(\{[^}]*limit: (\d+), period: 60 /);
  const most = 3 * Object.keys(SPECS).length + 1 + Math.floor(60_000 / pace) + 1;
  ok(limit > 0 && pace > 0 && most <= limit, `the two runners, one after the other, stay within the route's limit: at most ${most} requests in any minute, of ${limit}`);
  // (agreed, then one old answer to a fixture all the same: still a FAIL)
  const r6 = await runWith(answer((op, f) => (op === "check" && f === "f3" ? { version: "old-version", body: goodCheck } : null)));
  closedFail(r6, "wait: agreed, then an old answer", /every response carries the expected deployment version/);
  ok(r6.rec.wait.agreed === true, "wait: agreed, then an old answer: the wait had ended well");
}
// CORR-PR23-1's two reproductions, and their kin
closedFail(await runWith(answer((op, f) => (op === "run" && f === "f2" ? { body: { ...goodRun(f), after: {} } } : null))), "after: {}", /f2: no fixture table after the clean-up/);
closedFail(await runWith(answer((op, f) => (op === "run" && f === "f1" ? { body: { ...goodRun(f), record: { ...goodRecord(f), ops: {} } } } : null))), "record.ops: {}", /f1: the record has ops/);
closedFail(await runWith(answer((op, f) => (op === "run" && f === "f3" ? { body: { ...goodRun(f), record: { ops: goodRecord(f).ops } } } : null))), "steps missing", /f3: the record has steps/);
closedFail(await runWith(answer((op, f) => (op === "run" && f === "f2" ? { body: { ...goodRun(f), record: { ...goodRecord(f), steps: "many" } } } : null))), "steps of the wrong type", /f2: the record has steps/);
closedFail(await runWith(answer((op, f) => (op === "run" && f === "f1" ? { body: { ...goodRun(f), record: { ...goodRecord(f), steps: [1, 2] } } } : null))), "steps that aren't objects", /f1: the record has steps, each an object/);
closedFail(await runWith(answer((op, f) => (op === "run" && f === "f1" ? { status: 500, body: "<html>oops</html>" } : null))), "a non-200, non-JSON run", /f1: the run answered 200 with JSON/);
closedFail(await runWith(answer((op, f) => (op === "run" && f === "f3" ? { body: "{not json" } : null))), "a malformed JSON run", /f3: the run answered 200 with JSON/);
closedFail(await runWith(answer((op, f) => (op === "run" && f === "f2" ? { body: null } : null))), "a run with no result", /f2: the run answered a result object/);
closedFail(await runWith(answer((op, f) => (op === "run" && f === "f1" ? { body: { ...goodRun(f), cleanup: [null, 1, "x"] } } : null))), "a malformed clean-up list", /f1: every clean-up attempt succeeded/);
closedFail(await runWith(answer((op, f) => (op === "check" && f === "f3" ? { body: { tables: "none" } } : null))), "a malformed check", /f3: the final check: no fixture tables/);
// (an unknown run outcome sends the bounded clean-up before the check)
{
  const r = await runWith(answer((op, f) => (op === "run" && f === "f2" ? { status: 502, body: "bad gateway" } : null)));
  ok(r.seen.some((s) => s.op === "cleanup" && s.fixture === "f2") && r.rec?.evaluation?.pass === false, "an unknown run outcome: a cleanup is sent before the check, and the record fails");
}

// CORR-DBSIZE-5: the legacy counted transition, exactly
const step = (rec, i, patch) => ({ ...rec, steps: rec.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
const failsNaming = (spec, rec, re) => evaluate(spec, rec).some((x) => !x.ok && re.test(x.what));
ok(evaluate(SPECS.f3, goodRecord("f3")).every((x) => x.ok), "counted: the legacy transition as SyncDoc makes it (false, false, then true) passes");
// (f4, the v2 migration, 2b-2: counted true, false, false, true; mid-migration do_bytes covers the recount and the shadows)
ok(evaluate(SPECS.f4, goodRecord("f4")).every((x) => x.ok), "f4: the migration's transition (true, false, false, false, true) passes");
ok(evaluate(SPECS.f6, goodRecord("f6")).every((x) => x.ok), "f6: a legacy v2 document's transition (false, false, false, false, true) passes");
ok(failsNaming(SPECS.f6, step(goodRecord("f6"), 0, { counted: true }), /^made, empty: counted is exactly false/), "f6: a legacy v2 document counted at 'made, empty' fails");
ok(failsNaming(SPECS.f4, step(goodRecord("f4"), 1, { counted: true }), /^.*v2 rows seeded.*: counted is exactly false/), "f4: a seeded v2 document counted under v3's charges fails");
ok(failsNaming(SPECS.f4, step(goodRecord("f4"), 4, { counted: false }), /cut over.*: counted is exactly true/), "f4: a migrated document not counted again fails");
ok(failsNaming(SPECS.f4, step(goodRecord("f4"), 2, { do_bytes: 99_999 }), /the shadow schema made.*: do_bytes covers the recount/), "f4: after the shadow DDL, do_bytes below the recount fails");
ok(failsNaming(SPECS.f4, step(goodRecord("f4"), 3, { do_bytes: 99_999 }), /just before the cutover: do_bytes covers the recount/), "f4: mid-migration, do_bytes below the recount fails");
ok(evaluate(SPECS.f4, step(goodRecord("f4"), 3, { do_bytes: 150_000 })).every((x) => x.ok), "f4: mid-migration, do_bytes above the recount (the shadow copies) passes");
ok(failsNaming(SPECS.f4, step(goodRecord("f4"), 4, { do_bytes: 150_000 }), /cut over.*: do_bytes is the document's recount/), "f4: after the cutover, do_bytes must be the recount exactly");
ok(failsNaming(SPECS.f3, step(goodRecord("f3"), 0, { counted: true }), /^made, empty: counted is exactly false/), "counted: a legacy document counted at 'made, empty' fails, naming the step");
ok(failsNaming(SPECS.f3, step(goodRecord("f3"), 1, { counted: undefined }), /^8 fence pairs: counted is exactly false/), "counted: a missing counted on the legacy fence step fails, naming the step");
ok(failsNaming(SPECS.f3, step(goodRecord("f3"), 1, { counted: 0 }), /^8 fence pairs: counted is exactly false/), "counted: a non-boolean counted fails");
ok(failsNaming(SPECS.f3, step(goodRecord("f3"), 2, { counted: false }), /: counted is exactly true/), "counted: a legacy document uncounted after its first batch fails");
ok(failsNaming(SPECS.f2, step(goodRecord("f2"), 0, { counted: false }), /^made, empty: counted is exactly true/), "counted: a new document uncounted at 'made, empty' fails");
{
  // (through the runner too: the frozen FAIL names the step)
  const r = await runWith(answer((op, f) => (op === "run" && f === "f3" ? { body: { ...goodRun(f), record: step(goodRecord(f), 0, { counted: true }) } } : null)));
  closedFail(r, "legacy counted at 'made, empty'", /f3: made, empty: counted is exactly false/);
}
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
