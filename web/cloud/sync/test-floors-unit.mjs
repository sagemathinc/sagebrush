// ci: web-sync.12 order=120 runner=bun
// The floors' cache rules, unit by unit (plan force-reload r7.2 §2; cloud PR A census r3 §8, T3/T11/DATA-CA2): the
// real web/cloud/sync/floors.ts against a fake D1 whose answers and timing each row controls, on floors.ts's own test clock.
//   bun web/cloud/sync/test-floors-unit.mjs                    (in the core overlay: scripts/with-core.sh)
globalThis.__SAGEBRUSH_SYNC_TEST__ = true;
const F = await import("./floors.ts");
const { SyncError } = await import("../../sync-protocol/protocol.ts");
const env = { SYNC_TEST_PIN_MS: "1" };
const J = JSON.stringify;
const results = [];
const check = (ok, what) => { results.push([!!ok, what]); return !!ok; };
const SHA1 = "1".repeat(40), SHA2 = "2".repeat(40);
F.setTestRegistry(env, [[1, SHA1], [2, SHA2]]);
const R1 = { n: 1, core: SHA1 };
const row = (c, extra = {}) => ({ r: 0, c, epoch: 0, state: "final", set_at: null, ...extra });
/** A fake D1: each query answers the next of `answers` (a value, an Error to throw, or a function of the query's index)
 * after `delay` (a promise to await, or none); counts its queries */
function fakeD1(answers) {
  const d = { queries: 0, gates: [] };
  d.prepare = () => ({
    first: async () => {
      const i = d.queries++;
      const g = d.gates[i];
      if (g) await g;
      const a = typeof answers === "function" ? answers(i) : answers[Math.min(i, answers.length - 1)];
      if (a instanceof Error) throw a;
      return a;
    },
  });
  return d;
}
const refusal = (f) => { try { f(); return null; } catch (e) { return e; } };
const deferred = () => { let open; const p = new Promise((r) => (open = r)); return { p, open }; };

// ---- T3 caches 24/25/26 (MT1): an entry filled under C 0; C raised to 2 in D1; the check alone (no refill) admits
// n 1 at +24 s; at +25 s the entry is stale (FloorExpired), and the two stages (admitted) refill and refuse
{
  for (const [at, admit] of [[24_000, true], [25_000, false], [26_000, false]]) {
    const c = new F.FloorCache();
    let raised = false;
    const d1 = fakeD1(() => row(raised ? 2 : 0));
    await c.ensureFresh(d1);
    raised = true;
    F.testAdvance(env, at);
    let out;
    try { await F.admitted(c, d1, () => c.check(R1)); out = "admitted"; } catch (e) { out = e instanceof SyncError ? e.code : String(e); }
    check(out === (admit ? "admitted" : "stale_build"), `T3 caches: two stages at +${at / 1000} s after the raise: ${admit ? "admitted (the old entry still usable)" : "refused (refilled, C 2)"}: ${out}`);
  }
}

// ---- T3 late read (G6, MT3): a fill issued before the raise answers the OLD C but arrives at a local age of 26 s: it
// is discarded on arrival; a write after it forces a fresh fill, and is refused
{
  const c = new F.FloorCache();
  let n = 0;
  const d1 = fakeD1(() => (n++ === 0 ? row(0) : row(2)));
  F.testLateNext(env, 26_000);
  await c.ensureFresh(d1);
  const discarded = c.discarded;
  let out;
  try { await F.admitted(c, d1, () => c.check(R1)); out = "admitted"; } catch (e) { out = e instanceof SyncError ? e.code : String(e); }
  check(discarded === 1 && c.now()?.c === 2 && out === "stale_build", "T3 late read: the old-C fill arriving at 26 s is discarded; the write after it refills (C 2) and is refused: " + J({ discarded, c: c.now()?.c, out }));
}

// ---- T3 reversed completion (MT4): a fill issued later (new C) completes first; the earlier one (old C) completing
// last doesn't replace it
{
  const c = new F.FloorCache();
  const d1 = fakeD1((i) => (i === 0 ? row(0) : row(2)));
  const g0 = deferred();
  d1.gates[0] = g0.p;
  F.testAdvance(env, 30_000);
  const first = c.ensureFresh(d1);         // (issued first: old C, held)
  await new Promise((r) => setTimeout(r, 5));
  const second = c.ensureFresh(d1);        // (issued later: new C, answers at once)
  await second;
  g0.open();
  await first;
  check(c.now()?.c === 2, "T3 reversed: the older fill completing last doesn't replace the newer entry: " + J(c.now()));
}

// ---- T3 two isolates (MT2): X's entry holds the old C; Y fills after the raise; Y refuses n 1 at once; X admits at
// +24 s and refuses at +25 s (its own cache's expiry, independent of the 600 s)
{
  const X = new F.FloorCache(), Y = new F.FloorCache();
  let raised = false;
  const d1 = fakeD1(() => row(raised ? 2 : 0));
  await X.ensureFresh(d1);
  raised = true;
  await Y.ensureFresh(d1);
  const y = refusal(() => Y.check(R1));
  F.testAdvance(env, 24_000);
  const x24 = refusal(() => X.check(R1));
  F.testAdvance(env, 1_000);
  const x25 = refusal(() => X.check(R1));
  check(y?.code === "stale_build" && x24 === null && x25 instanceof F.FloorExpired, "T3 two isolates: Y (filled after the raise) refuses at once; X admits at +24 s, its entry stale at +25 s: " + J({ y: y?.code, x24, x25: x25?.constructor?.name }));
}

// ---- T3 two stages / H4 (MT6): an entry gone stale between the stages, every time: retried with a fresh fill at most
// RETRIES times, then FloorRefresh; 3 commit attempts in all
{
  const c = new F.FloorCache();
  const d1 = fakeD1(() => row(0));
  let attempts = 0;
  let out;
  try {
    await F.admitted(c, d1, () => { attempts++; if (attempts > 10) throw new Error("unbounded"); F.testAdvance(env, 25_000); return c.check(R1); });
    out = "admitted";
  } catch (e) { out = e?.constructor?.name; }
  const wire = F.floorWire(new F.FloorRefresh("x"));
  check(out === "FloorRefresh" && attempts === 3 && J(wire) === J({ code: "busy", detail: { message: "try again", retry_after: 1000, reason: "floor_refresh" } }),
    "T3 two stages: stale between the stages each time → 2 fresh retries, then FloorRefresh, sent as busy (retry_after 1000, never floor_refresh): " + J({ out, attempts, wire }));
}

// ---- DATA-CA2, by kind (MT22): no binding, a D1 error (no table), a timeout, a permission error, no row, a malformed row,
// values out of range: each FloorUnavailable (busy), never floors 0
{
  const kinds = [
    ["no binding", undefined],
    ["a D1 error", fakeD1([new Error("D1_ERROR: no such table: client_floor")])],
    ["a timeout", fakeD1([new Error("D1 timeout")])],
    ["a permission error", fakeD1([new Error("D1_ERROR: not authorized: SQLITE_AUTH")])],
    ["no row", fakeD1([null])],
    ["a wrong type", fakeD1([{ ...row(0), c: "0" }])],
    ["out of range", fakeD1([{ ...row(0), c: -1 }])],
    ["a bad state", fakeD1([{ ...row(0), state: "maybe" }])],
    ["a bad set_at", fakeD1([{ ...row(0), set_at: "now" }])],
  ];
  for (const [kind, d1] of kinds) {
    const c = new F.FloorCache();
    let out;
    try { await F.admitted(c, d1, () => c.check(R1)); out = "admitted"; } catch (e) { out = e?.constructor?.name; }
    check(out === "FloorUnavailable", `DATA-CA2 (${kind}): FloorUnavailable (answered busy), never floors 0: ${out}`);
  }
}

// ---- T11 (server's half, K4's decision, MT11-MT13): compatConfirmedFrom on one compat read, in SECONDS
{
  const base = { compat: 3, state: "final", set_at: 1000, d1now: 1600 };
  const cases = [
    ["599.999 s: false", { ...base, d1now: 1599.999 }, 3, false],
    ["600.000 s: true", base, 3, true],
    ["pending: false", { ...base, state: "pending" }, 3, false],
    ["b = 0: false", base, 0, false],
    ["b = C: true", base, 3, true],
    ["b = C + 1: false", base, 4, false],
    ["no stamp: false", { ...base, set_at: null }, 3, false],
    ["malformed: false", { compat: "3" }, 3, false],
  ];
  for (const [what, r, b, want] of cases) check(F.compatConfirmedFrom(r, b) === want, `T11 compatConfirmed: ${what}`);
}

// ---- Q-A1: a release from an attachment or ticket is checked again: legacy, absent and malformed are n 0
{
  const ok = F.releaseOf({ release: R1 }).n === 1 && F.releaseOf({}).n === 0 && F.releaseOf(null).n === 0 && F.releaseOf({ release: null }).n === 0 && F.releaseOf({ release: { n: 1, core: "x" } }).n === 0 && F.releaseOf({ release: { n: 0, core: SHA1 } }).n === 0;
  check(ok, "Q-A1: releaseOf keeps an exact pair; legacy (none), null and malformed are no release, n 0");
}

// ---- Q-A3 at run time (MB1k, a reviewer): the Worker keeps a served release only as an exact registered pair; a pair
// the bundled registry doesn't hold (a page/Worker mismatch, a wrong sha) and an ordinary build's (none) serve n 0
{
  F.setTestServed(env, null);
  F.setServed({ n: 2, core: SHA2 });
  const good = F.served().n;
  F.setTestServed(env, null);
  F.setServed({ n: 2, core: SHA1 });
  const wrongSha = F.served().n;
  F.setServed({ n: 7, core: "7".repeat(40) });
  const unknown = F.served().n;
  F.setServed(undefined);
  const none = F.served().n;
  check(good === 2 && wrongSha === 0 && unknown === 0 && none === 0, "Q-A3 run time: served is an exact registered pair (n 2), else n 0 (a wrong sha, an unregistered n, an ordinary build with no RELEASE): " + J({ good, wrongSha, unknown, none }));
}

// ---- MT7 (static): no transaction awaits: every transactionSync callback in the objects is synchronous (D1 is
// awaited before a transaction, never inside it)
{
  const { readFileSync } = await import("node:fs");
  const bad = [];
  for (const f of ["account.ts", "doc.ts"]) {
    const t = readFileSync(new URL(f, import.meta.url), "utf8");
    for (const m of t.matchAll(/transactionSync\(\s*async\b/g)) bad.push(`${f}@${m.index}`);
  }
  const n = ["account.ts", "doc.ts"].reduce((k, f) => k + (readFileSync(new URL(f, import.meta.url), "utf8").match(/transactionSync\(/g) ?? []).length, 0);
  check(bad.length === 0 && n > 20, "MT7 static: no transactionSync callback is async (D1 never awaited inside a transaction): " + J({ bad, transactions: n }));
}

for (const [ok, what] of results) console.log(`  ${ok ? "ok" : "FAIL"} ${what}`);
const failed = results.filter(([ok]) => !ok);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}` : `${results.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
