// ci: checks.3 order=155
// scripts/hosted-switch.mjs's decision, tick by tick: each trigger moves pull request CI to the spot pool, it comes
// back only after 60 clean minutes, a trigger inside those minutes restarts the clock, and a tick that can't read the
// status page or the jobs changes nothing; a 30-min dwell and a 6-a-day cap brake it; a hand-set value outside the
// two is an override (an alert, no write); malformed input is no signal; the App's JWT verifies.
//   node scripts/test-hosted-switch.mjs
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { appJwt, decide, fetchJson, HOSTED, parseJobs, parseStatus, readMode, SPOT } from "./hosted-switch.mjs";

const MIN = 60_000, T0 = Date.UTC(2026, 11, 11, 12, 0);
const ok = { actions: "operational" };
const at = (m) => T0 + m * MIN;
// jobs that waited w minutes and started s minutes ago (relative to minute m)
const started = (m, w, s, n = 1) => Array.from({ length: n }, () => ({ created: at(m - s - w), started: at(m - s) }));
const queued = (m, age, n = 1) => Array.from({ length: n }, () => ({ created: at(m - age), started: null }));
const quiet = (m) => started(m, 1, 2, 5);
let cases = 0;
const run = (ticks, state = {}) => {
  const out = [];
  for (const [m, status, jobs] of ticks) {
    const d = decide({ now: at(m), status, jobs: typeof jobs === "function" ? jobs(m) : jobs, state });
    out.push(d); state = d.state;
  }
  return out;
};

// (1) all quiet: no change, stays hosted
{
  const r = run([[0, ok, quiet], [5, ok, quiet], [10, ok, quiet]]);
  assert.deepEqual(r.map((d) => d.change), [null, null, null]);
  assert.equal(r.at(-1).state.mode, "hosted"); cases++;
}
// (2) status: any non-operational Actions status switches at once
for (const s of ["degraded_performance", "partial_outage", "major_outage", "under_maintenance"]) {
  const [d] = run([[0, { actions: s }, quiet]]);
  assert.equal(d.change, SPOT, s); assert.match(d.reason, /status: Actions/); cases++;
}
// (3) wait: median over 30 min arms; it switches only once it has held 15 min
{
  const slow = (m) => started(m, 40, 1, 5);
  const r = run([[0, ok, slow], [5, ok, slow], [10, ok, slow], [14, ok, slow], [15, ok, slow]]);
  assert.deepEqual(r.map((d) => d.change), [null, null, null, null, SPOT]);
  assert.match(r.at(-1).reason, /wait: median 40 min/); cases++;
}
// (3b) a median dipping under 30 min in between restarts the 15 min
{
  const slow = (m) => started(m, 40, 1, 5);
  const r = run([[0, ok, slow], [10, ok, quiet], [12, ok, slow], [20, ok, slow], [27, ok, slow]]);
  assert.deepEqual(r.map((d) => d.change), [null, null, null, null, SPOT]); cases++;
}
// (3c) queued jobs count at their age so far: 5 jobs queued 45 min is a 45 min median
{
  const backlog = (m) => queued(m, 45, 5);
  const r = run([[0, ok, backlog], [15, ok, backlog]]);
  assert.equal(r[1].change, SPOT); cases++;
}
// (4) stall: more than 60 queued and no start in 10 min switches at once; 60 queued, or a recent start, doesn't
{
  const [d] = run([[0, ok, [...queued(0, 2, 61), ...started(0, 1, 11)]]]);
  assert.equal(d.change, SPOT); assert.match(d.reason, /stall: 61 queued/); cases++;
  const [e] = run([[0, ok, [...queued(0, 2, 60), ...started(0, 1, 11)]]]);
  assert.equal(e.change, null); cases++;
  const [f] = run([[0, ok, [...queued(0, 2, 61), ...started(0, 1, 3)]]]);
  assert.equal(f.change, null); cases++;
}
// (5) back to hosted after 60 clean minutes, not before
{
  const r = run([[0, { actions: "major_outage" }, quiet], [5, ok, quiet], [30, ok, quiet], [64, ok, quiet], [65, ok, quiet], [70, ok, quiet]]);
  assert.deepEqual(r.map((d) => d.change), [SPOT, null, null, null, HOSTED, null]);
  assert.equal(r.at(-1).state.mode, "hosted"); cases++;
}
// (6) no flapping: a trigger inside the clean hour restarts it
{
  const out = { actions: "partial_outage" };
  const r = run([[0, out, quiet], [10, ok, quiet], [50, out, quiet], [55, ok, quiet], [100, ok, quiet], [114, ok, quiet], [115, ok, quiet]]);
  assert.deepEqual(r.map((d) => d.change), [SPOT, null, null, null, null, null, HOSTED]); cases++;
  // (a status page flickering every tick never comes back, and never switches twice)
  const flick = run(Array.from({ length: 30 }, (_, i) => [i * 5, i % 2 ? ok : out, quiet]));
  assert.equal(flick.filter((d) => d.change).length, 1); cases++;
}
// (7) an unreadable status page or job list changes nothing, starts no clean period and ends none
{
  const [a] = run([[0, null, (m) => queued(m, 50, 100)]]);
  assert.equal(a.change, null); assert.match(a.reason, /status page unreadable/); cases++;
  const [b] = run([[0, { actions: "major_outage" }, null]]);
  assert.equal(b.change, null); assert.match(b.reason, /job list unreadable/); cases++;
  // (in spot: 59 clean min, then unreadable ticks: still spot, and the clock isn't moved by them)
  const r = run([[0, { actions: "major_outage" }, quiet], [1, ok, quiet], [59, null, quiet], [61, null, null], [62, ok, quiet]]);
  assert.deepEqual(r.map((d) => d.change), [SPOT, null, null, null, HOSTED]);
  assert.equal(r[3].state.cleanSince, at(1)); cases++;
  // (an unreadable tick inside the wait trigger's 15 min neither arms nor clears it)
  const slow = (m) => started(m, 40, 1, 5);
  const w = run([[0, ok, slow], [10, null, slow], [15, ok, slow]]);
  assert.equal(w[2].change, SPOT); cases++;
}
// (8) the decision only ever names the two values
{
  const all = run(Array.from({ length: 50 }, (_, i) => [i * 7, i % 7 === 0 ? { actions: "major_outage" } : ok, quiet]));
  for (const d of all) assert.ok(d.change === null || d.change === HOSTED || d.change === SPOT);
  cases++;
}
// (9) dwell: back to hosted, then a trigger within 30 min is held; at 30 min it switches
{
  const out = { actions: "major_outage" };
  const r = run([[0, out, quiet], [5, ok, quiet], [65, ok, quiet], [80, out, quiet], [94, out, quiet], [95, out, quiet]]);
  assert.deepEqual(r.map((d) => d.change), [SPOT, null, HOSTED, null, null, SPOT]);
  assert.match(r[3].reason, /held by the 30-min dwell/); assert.equal(r[3].alert, null); cases++;
}
// (10) daily cap: 6 switches in 24 h, the 7th due one is held with an alert; a day after the first it goes again
{
  const out = { actions: "major_outage" };
  const ticks = [];
  for (let k = 0; k < 4; k++) { const b = k * 130; ticks.push([b, out, quiet], [b + 1, ok, quiet], [b + 61, ok, quiet]); }
  const r = run(ticks);
  const changes = r.map((d) => d.change).filter(Boolean);
  assert.equal(changes.length, 6); // (spot, hosted, spot, hosted, spot, hosted; the 4th outage is held)
  const held = r[9];
  assert.equal(held.change, null); assert.match(held.reason, /daily cap \(6 switches/); assert.match(held.alert, /daily switch cap reached/); cases++;
  const later = decide({ now: at(1440 + 1), status: out, jobs: quiet(1441), state: r.at(-1).state });
  assert.equal(later.change, SPOT); cases++;
}
// (11) the variable before deciding: either value is the mode (a hand-set one adopted, with the dwell restarted);
// anything else is a manual override: no mode, an alert
{
  const a = readMode(HOSTED, {}, at(0));
  assert.equal(a.mode, "hosted"); assert.equal(a.alert, null); cases++;
  const b = readMode(SPOT, { mode: "hosted", since: at(-100), flips: [at(-100)] }, at(0));
  assert.equal(b.mode, "spot"); assert.equal(b.state.since, at(0)); assert.match(b.alert, /set to sagebrush-spot-pr by hand; adopted/); cases++;
  for (const v of ["sagebrush-spot", "", "ubuntu-latest", "self-hosted"]) {
    const c = readMode(v, { mode: "hosted" }, at(0));
    assert.equal(c.mode, null, v); assert.match(c.alert, /manual override; no write/); cases++;
  }
}
// (12) input shapes: anything off is no signal
{
  const comp = (status, extra = []) => ({ components: [{ name: "Git Operations", status: "operational" }, { name: "Actions", status }, ...extra] });
  assert.deepEqual(parseStatus(comp("partial_outage")), { actions: "partial_outage" });
  for (const bad of [null, {}, { components: "x" }, comp("weird"), comp("operational", [{ name: "Actions", status: "operational" }]), { components: [] }])
    assert.equal(parseStatus(bad), null);
  cases++;
  const job = (o) => ({ status: "queued", labels: ["ubuntu-24.04"], created_at: "2026-12-11T12:00:00Z", started_at: null, ...o });
  assert.deepEqual(parseJobs({ jobs: [job({}), job({ labels: ["sagebrush-spot-pr"] }), job({ status: "completed" })] }), [{ created: Date.parse("2026-12-11T12:00:00Z"), started: null }]);
  assert.equal(parseJobs({ jobs: [job({ status: "in_progress", started_at: "yesterday" })] }), null);
  assert.equal(parseJobs({ jobs: [job({ labels: "ubuntu-24.04" })] }), null);
  assert.equal(parseJobs({ jobs: [job({ created_at: 5 })] }), null);
  assert.equal(parseJobs({}), null);
  cases++;
  await assert.rejects(fetchJson("http://www.githubstatus.com/api/v2/components.json"), /non-https/); cases++;
}
// (13) the App JWT: RS256 over header.payload, iss the App id, exp within GitHub's 10 min
{
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwt = appJwt(12345, privateKey.export({ type: "pkcs1", format: "pem" }), 1_800_000_000);
  const [h, p, sig] = jwt.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), { alg: "RS256", typ: "JWT" });
  assert.deepEqual(JSON.parse(Buffer.from(p, "base64url")), { iat: 1_800_000_000 - 60, exp: 1_800_000_000 + 540, iss: "12345" });
  assert.ok(verify("RSA-SHA256", Buffer.from(`${h}.${p}`), publicKey, Buffer.from(sig, "base64url"))); cases++;
}
console.log(`hosted-switch: ${cases} cases pass`);
