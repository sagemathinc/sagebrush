#!/usr/bin/env node
// The DEV purge canary (2b-5, the reviewers' and the coordinator's DEV gate for the two-phase purge): one probe object, made
// with more rows than one purge page deletes, purged, then watched while its own alarm deletes it in pages (the
// path the size probe's clean-up skips, since it calls deleteAll at once): `deleting`, two pages at least, then the
// object empty with no alarm.  The raw record is kept, frozen, whether it passes or fails.
//
//   DEV_AUTH_TOKEN=… EXPECT_VERSION=<the deployment's version id> CLOUD_SHA=… node web/cloud/sync/dev-purge-canary.mjs
//
// As the size probe's runner (dev-dbsize-probe.mjs): the token from the environment only, sent only in request bodies,
// never printed or recorded; a fresh run id, written before any request; no request retried.  Exit 0 only on PASS.
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PATH = "/api/sync/dev/size-probe";
const token = process.env.DEV_AUTH_TOKEN ?? "";
const origin = process.env.PROBE_ORIGIN ?? "https://dev.sagebrush.space";
const expectVersion = process.env.EXPECT_VERSION ?? "";
const cloudSha = process.env.CLOUD_SHA ?? "";
const outDir = process.env.OUT_DIR ?? "probe-out";
// (the route takes 60 requests a minute from one address, and the size probe's own come right before: a poll every 2 s
//  stays under it with them.  The object logs its pages itself, so no poll has to catch one)
const POLL_MS = Number(process.env.POLL_MS ?? 2000), WATCH_MS = Number(process.env.WATCH_MS ?? 120_000);
if (!token || !expectVersion || !/^[0-9a-f]{40}$/.test(cloudSha)) {
  console.error("needs DEV_AUTH_TOKEN, EXPECT_VERSION and CLOUD_SHA (40 hex digits) in the environment");
  process.exit(2);
}
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
mkdirSync(outDir, { recursive: true });
const file = join(outDir, `dev-purge-canary-${cloudSha.slice(0, 8)}-${stamp}.json`);
if (existsSync(file)) {
  console.error(`${file} exists`);
  process.exit(2);
}
const record = { what: "the DEV purge canary (2b-5)", origin, cloud_sha: cloudSha, expect_version: expectVersion, started: new Date().toISOString(), run: randomBytes(8).toString("hex"), requests: [], polls: [], evaluation: null };
const save = () => writeFileSync(file, JSON.stringify(record, null, 1) + "\n");
save();

async function call(op, keep = true) {
  const r = { op, at: new Date().toISOString() };
  try {
    const res = await fetch(origin + PATH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, token, fixture: "f2", run: record.run }), signal: AbortSignal.timeout(60_000) });
    r.status = res.status;
    const text = await res.text();
    try {
      r.json = JSON.parse(text);
    } catch (e) {
      r.parse_error = String(e?.message ?? e);
    }
  } catch (e) {
    r.transport_error = String(e?.name ?? "") + ": " + String(e?.message ?? e);
  }
  if (keep) record.requests.push(r);
  return r;
}

const start = await call("purge-canary");
save();
const t0 = Date.now();
let last = null;
while (Date.now() - t0 < WATCH_MS) {
  const p = await call("purge-poll", false);
  const res = p.json?.result;
  // (each poll's state, kept compactly: rows left, storage, alarm)
  record.polls.push({ ms: Date.now() - t0, status: p.status, purging: res?.purging, rows: res?.rows, tables: res?.tables?.length, alarm: res?.alarm ?? null, pages: res?.pages?.length, version: p.json?.version });
  last = p;
  if (res && res.tables?.length === 0 && res.alarm === null) break;
  await new Promise((r) => setTimeout(r, POLL_MS));
}
record.final = last;
save();

// ---- the evaluation
const findings = [];
const add = (what, ok, detail) => findings.push({ what, ok: !!ok, ...(detail === undefined ? {} : { detail }) });
const s = start.json?.result;
add("the canary request answered 200, from the expected deployment", start.status === 200 && start.json?.version === expectVersion, { status: start.status, version: start.json?.version });
add("the object was made, with more rows than one page deletes", s && s.error === null && s.claimed === 1500 && s.rows > 1000, s && { claimed: s.claimed, rows: s.rows, error: s.error });
add("its purge answered deleting", s?.purge?.ok?.state === "deleting", s?.purge);
const rowsSeen = [...new Set(record.polls.filter((x) => x.purging && Number.isFinite(x.rows)).map((x) => x.rows))];
const pages = last?.json?.result?.pages ?? [];
add("its alarm deleted it in two pages at least", pages.length >= 2 || rowsSeen.filter((n) => n > 0 && n < (s?.rows ?? 0)).length >= 1, { pages, rows_seen: rowsSeen.slice(0, 20) });
add("every poll came from the expected deployment", record.polls.every((x) => x.version === expectVersion), record.polls.filter((x) => x.version !== expectVersion).slice(0, 3));
add("in the end the object is empty, with no alarm (done)", last?.json?.result?.tables?.length === 0 && last.json.result.alarm === null, last?.json?.result && { tables: last.json.result.tables, alarm: last.json.result.alarm });
const pass = findings.every((f) => f.ok);
record.evaluation = { pass, failures: findings.filter((f) => !f.ok).length, findings };
record.finished = new Date().toISOString();
save();
chmodSync(file, 0o444);
console.log(`${pass ? "PASS" : "FAIL"} (${findings.filter((f) => !f.ok).length} of ${findings.length} findings failed)`);
for (const f of findings) console.log(`${f.ok ? "ok  " : "FAIL"} ${f.what}`);
console.log(`record: ${file}`);
process.exit(pass ? 0 : 1);
