// ci: none (the sync fuzz harness's own tests, run with its campaigns; the cloud repository's CI didn't run them either)
// The DEV pacers (pacer.mjs) on a simulated clock: a greedy consumer never gets more than half of a window
// limit in any window, never trips a server bucket of twice its shape, and a rate answer pauses only its
// bucket, failing the paced profile unless it is the pre-auth back-off.
//   node web/cloud/sync/fuzz/test-pacer.mjs
import { DOMAINS, Pacer, ReadBudget, shape } from "./pacer.mjs";

let failures = 0, count = 0;
const ok = (cond, what) => { count++; if (!cond) failures++, console.log("FAIL", what); };
/** A pacer on a simulated clock: sleep advances it. */
function sim(opts = {}) {
  let t = 0;
  const p = new Pacer({ clock: () => t, sleep: async (ms) => { t += ms; }, rng: () => 0.5, ...opts });
  return { p, now: () => t, advance: (ms) => (t += ms) };
}
/** The most takes in any window of w ms, over sorted times. */
function maxInWindow(times, w) {
  let best = 0, i = 0;
  for (let j = 0; j < times.length; j++) {
    while (times[j] - times[i] >= w) i++;
    best = Math.max(best, j - i + 1);
  }
  return best;
}

// 1. every window domain: a greedy consumer for 20 windows gets at most half the limit in any window (fences: one)
for (const [name, d] of Object.entries(DOMAINS)) {
  if (!d.window) continue;
  const { p, now } = sim();
  const times = [];
  const horizon = d.window.ms * 20;
  while (now() < horizon) { await p.take([[name, "k"]], "greedy"); times.push(now()); }
  const most = maxInWindow(times, d.window.ms);
  const allowed = d.window.limit >= 4 ? d.window.limit / 2 : 1;
  ok(most <= allowed, `${name}: at most ${allowed} in any ${d.window.ms} ms window (got ${most})`);
  // (and it isn't starved: the long-run rate is at least a quarter of the limit, at most half)
  const rate = times.length / 20;
  ok(rate >= d.window.limit / 4 - 1 && rate <= d.window.limit / 2 + 1, `${name}: long-run ${rate} per window, within [L/4, L/2]`);
}
ok(maxInWindow([0, 1000, 2000], 2000) === 2 && maxInWindow([0, 999, 1998], 1000) === 2, "the window counter itself (control)");

// 2. batches: the server's own bucket (4/s, burst 20) never refuses a greedy pacer at half its shape
{
  const { p, now } = sim();
  let tokens = 20, at = 0, refused = 0, n = 0;
  while (now() < 120_000) {
    await p.take([["batches", "acct"]], "batch");
    tokens = Math.min(20, tokens + (now() - at) * 0.004); at = now();
    if (tokens >= 1) tokens -= 1; else refused++;
    n++;
  }
  ok(refused === 0, `batches: the server bucket never refuses (refused ${refused} of ${n})`);
  ok(n >= 2 * 120 && n <= 2 * 120 + 11, `batches: about 2/s plus the burst of 10 (${n} in 120 s)`);
  ok(shape(DOMAINS.batches).cap === 10, "batches: burst 10");
}

// 3. scopes are separate: one account's batches don't slow another's
{
  const { p, now } = sim();
  for (let i = 0; i < 10; i++) await p.take([["batches", "a"]]);
  const t0 = now();
  await p.take([["batches", "b"]]);
  ok(now() === t0, "another scope's bucket is full: no wait");
}

// 4. a rate answer pauses its bucket for retry_after plus jitter (rng 0.5: +12.5%), and only that bucket
{
  const { p, now } = sim();
  const pause = p.answered("batches", "a", { code: "rate", retry_after: 1000 });
  ok(pause === 1125, `the pause is retry_after * (1 + 0.25 * rng) (${pause})`);
  const t0 = now();
  await p.take([["batches", "a"]]);
  ok(now() - t0 >= 1125, "the paused bucket waits out the pause");
  const t1 = now();
  await p.take([["batches", "b"]]);
  ok(now() === t1, "another bucket is not paused");
  ok(p.failures.length === 1 && /unexpected rate/.test(p.failures[0].why), "paced profile: an unexpected rate is a failure");
  ok(p.report.batches.rate_answers === 1 && p.report.batches.paused === 1, "the report counts it");
}
// 5. the pre-auth 429 is back-off, never a failure; the stress profile records rates without failing
{
  const { p } = sim();
  p.answered("preauth", "vm", { code: 429, retry_after: 60_000 });
  ok(p.failures.length === 0 && p.report.preauth.back_offs === 1, "pre-auth 429: back-off, not a failure");
  const s = sim({ profile: "stress" }).p;
  s.answered("batches", "a", { code: "rate", retry_after: 100 });
  ok(s.failures.length === 0 && s.report.batches.rate_answers === 1, "stress profile: counted, not failed");
  p.answered("batches", "a", { code: "busy", retry_after: 100 });
  ok(p.failures.length === 0, "busy pauses without failing");
}
// 6. pulls: at most 4 unanswered per device; a released slot lets the next one go
{
  const { p } = sim();
  const rel = [];
  for (let i = 0; i < 4; i++) rel.push(await p.slot("pulls", "dev1"));
  let fifth = false;
  const pend = p.slot("pulls", "dev1").then((r) => (fifth = true, r));
  await new Promise((r) => setImmediate(r));
  ok(!fifth, "a fifth unanswered pull waits");
  rel[0](); rel[0]();
  const r5 = await pend;
  ok(fifth && p.bucket("pulls", "dev1").inflight === 4, "released (twice is once): the fifth goes, 4 in flight");
  r5();
}
// 7. a ticket spends both its session's and its account's buckets; the report names the operation
{
  const { p } = sim();
  await p.take([["ticket_session", "s1"], ["ticket_account", "a"]], "open");
  ok(p.report.ticket_session.by_op.open === 1 && p.report.ticket_account.by_op.open === 1, "both domains spent, by operation");
  let threw = false;
  try { await p.take([["nope", "x"]]); } catch { threw = true; }
  ok(threw, "an unknown domain throws, never passes unpaced");
}
// 8. the VM-wide pre-auth budget stays under sync-docs' 50 a minute for every device together
{
  const { p, now } = sim();
  const times = [];
  while (now() < 600_000) { await p.take([["preauth", "vm"]], "upgrade"); times.push(now()); }
  ok(maxInWindow(times, 60_000) <= 30, `pre-auth: at most 30 a minute for the whole VM (got ${maxInWindow(times, 60_000)})`);
}

// 9. the read budget: the 60% preflight refusal, the 80% stop at the worst case before an action, the debits by kind
{
  const B = 1000;
  let rb = new ReadBudget(B);
  ok(rb.preflight(600).ok === true && rb.preflight(601).ok === false, "preflight: 60% passes, a byte over is refused");
  ok(/over 60% of read_bytes_per_day/.test(rb.preflight(601).why), "the refusal says why");
  ok(rb.admit(800, "pull") === true, "an action whose worst case reaches exactly 80% may start");
  rb.debit(500, "reconnect");
  ok(rb.admit(300, "pull") === true && rb.admit(301, "pull") === false, "at 500 spent, a worst case of 301 crosses 80%: not started");
  ok(rb.incomplete && /the next pull could read 301 B/.test(rb.incomplete.why), "the run is INCOMPLETE, with why");
  ok(rb.admit(0, "probe") === false, "once INCOMPLETE, nothing more starts");
  rb = new ReadBudget(B);
  for (const k of ["reconnect", "retry", "quiesce", "clear", "blob_url"]) rb.debit(10, k);
  ok(rb.spent === 50 && Object.keys(rb.byKind).length === 5 && rb.byKind.clear === 10, "every kind of read is debited, and reported by kind");
  let threw = false;
  try { new ReadBudget(0); } catch { threw = true; }
  ok(threw, "no read_bytes_per_day: refuses to run");
  threw = false;
  try { new ReadBudget(B).admit(NaN); } catch { threw = true; }
  ok(threw, "an action without a worst-case charge throws, never passes");
}

// 10. weighted ops (a reviewer PACER-P2-1): an ops frame spends its op count; four 500-op frames stay within the
// half-budget envelope (at most 1,000 of the server's 2,000 a minute in any minute), and a fifth waits
{
  const { p, now } = sim();
  const at = [];
  for (let k = 0; k < 5; k++) { await p.take([["account_ops", "acct", 500]], "ops"); at.push(now()); }
  const spent = (t0) => at.filter((t) => t >= t0 && t < t0 + 60_000).length * 500;
  ok(at.every((t) => spent(t) <= 1000), `no minute holds more than 1,000 ops (frames at ${at.map((t) => Math.round(t / 1000)).join(", ")} s)`);
  ok(at[4] > at[3] && at[3] > at[2], "the frames wait their turn: a fifth after the fourth");
  ok(p.report.account_ops.taken === 2500 && p.report.account_ops.by_op.ops === 2500, "the report counts ops, not frames");
  // (a cost above the bucket's capacity waits for a full bucket, then goes into debt: the next one waits it off)
  const q = sim();
  await q.p.take([["account_ops", "a", 700]]);
  const t1 = q.now();
  await q.p.take([["account_ops", "a", 1]]);
  ok(q.now() - t1 >= 0.9 * (200 / (500 / 60_000)), `a 700-op frame's 200-op debt is waited off before the next (${Math.round(q.now() - t1)} ms)`);
  let threw = false;
  try { await q.p.take([["account_ops", "a", -1]]); } catch { threw = true; }
  ok(threw, "a negative cost is refused");
}

console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} pass`);
process.exit(failures ? 1 : 0);
