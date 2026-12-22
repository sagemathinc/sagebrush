import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Estimates (lib/sagebrush/_estimates.py, engine/classgroup/src/nf/cost.rs;
// estimates plan r3 PR 2a): the engine prints what CPython prints for the
// parts that need no engine (test/estimates_cases.out), and the real engine's
// factorization estimates are valid records with the ruled milestone form.
const ROOT = __dirname + "/../../";
const CLI = __dirname + "/../src/cli.js";
// (no calibration cache is read or written by the tests)
const ENV = { ...process.env, SAGEBRUSH_CALIBRATION_CACHE: "" };

test("the parts without an engine print as CPython's do (test/estimates_cases.py)", () => {
  const got = execFileSync(process.execPath, [CLI, ROOT + "test/estimates_cases.py"], { encoding: "utf8", env: ENV });
  assert.equal(got, readFileSync(ROOT + "test/estimates_cases.out", "utf8"));
});

// (the 10 ms of E4 §3, the best of 5 calls, scaled by SAGEBRUSH_TIME_SCALE on a
// slower machine, as the other wall-clock bounds. Report-only unless
// SAGEBRUSH_STRICT_TIMING=1: on a shared runner node --test runs a shard's files
// side by side, and a busy machine slowed all 5 calls past the bound (#330's run
// 40999434803). Its samples are always reported (OBS, on the test's output); the
// functional lines below are always exact)
const STRICT_TIMING = process.env.SAGEBRUSH_STRICT_TIMING === "1";
test("estimate(factor, n) from the real engine: valid, milestones q = p_typical = p_high, nothing summed, under 10 ms", () => {
  const code = [
    "import time, random",
    "import sagebrush",
    "from sagebrush import records",
    "sagebrush.estimate(factor, 2^64 + 1)  # (the first call calibrates)",
    "random.seed(7); expected = [random.random() for _ in range(3)]; random.seed(7)",
    "e = sagebrush.estimate(factor, 2^300 + 1)",
    "ts = []",
    "for _ in range(5):",
    "    t = time.perf_counter(); sagebrush.estimate(factor, 2^300 + 1); ts.append(time.perf_counter() - t)",
    "dt = min(ts)",
    "records.validate(dict(e))",
    "import sys; print('OBS estimate ms, 5 calls:', ' '.join('%.2f' % (x * 1000) for x in ts), file=sys.stderr)",
    ...(STRICT_TIMING ? ["print('within the time bound:', dt < 0.010 * " + (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1) + ")"] : []),
    "print('random stream unchanged:', [random.random() for _ in range(3)] == expected)",
    "print('total:', e['total_time'])",
    "ms = [s for s in e['stages'] if s['success']]",
    "print('milestones:', len(ms) > 0, all(s['success']['p_typical'] == s['success']['p_high'] for s in ms))",
    "print('conditions:', all(s['condition'].startswith('if a factor of at most ') for s in ms))",
    "print('high_s null before 2b:', all(s['time']['high_s'] is None for s in e['stages'] if s['time']))",
    "print('no time:', [s['name'] for s in e['stages'] if s['time'] is None])",
    "byd = {}",
    "for s in ms:",
    "    byd.setdefault(s['condition'], []).append((s['success']['p_typical'], int(s['work']['units'])))",
    "print('95% work >= 50% work:', all(a[1] <= b[1] for v in byd.values() for a, b in zip(v, v[1:])))",
    "big = sagebrush.estimate(factor, 2^1100 + 1)",
    "print('above 1024 bits:', any('1024 bits' in a for a in big['assumptions']), big['total_time'])",
    "print(sagebrush.capabilities()['estimate'])",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", code], { encoding: "utf8", env: ENV });
  assert.equal(r.status, 0, r.stderr);
  // (the samples, reported: the best of them against the bound, which fails only under SAGEBRUSH_STRICT_TIMING=1)
  const obs = /^OBS estimate ms, 5 calls: (.*)$/m.exec(r.stderr);
  assert.ok(obs, "the timing samples are reported: " + r.stderr);
  const best = Math.min(...obs[1].split(" ").map(Number)), bound = 10 * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);
  console.log(`OBS estimate(factor, 2^300 + 1): best of 5 ${best.toFixed(2)} ms (samples ${obs[1]}), bound ${bound} ms${best < bound ? "" : " EXCEEDED"}${STRICT_TIMING ? "" : " (report-only)"}`);
  assert.equal(
    r.stdout,
    [
      ...(STRICT_TIMING ? ["within the time bound: True"] : []),
      "random stream unchanged: True",
      "total: None",
      "milestones: True True",
      "conditions: True",
      "high_s null before 2b: True",
      "no time: ['quadratic sieve (SIQS) on a cofactor of 90 to 250 bits']",
      "95% work >= 50% work: True",
      "above 1024 bits: True None",
      "True",
      "",
    ].join("\n"),
  );
});

// A cofactor in the quadratic sieve's range (engine/classgroup/src/nf/factor.rs,
// split): the stages after rho are in the pipeline's order, the first curves of
// ECM's schedule (a bound: the row of ECM_BEFORE_SIQS for n's size, a smaller
// cofactor gets fewer), the sieve, then ECM's schedule if the sieve finds no
// factor.  A level's condition names the cofactors that get any of its curves,
// and its work counts its prime table with the curves.  The inputs: a 180-bit
// product of a 46-bit prime and a 134-bit one, which those curves split; 2^55
// times the square of a 91-bit semiprime, 237 bits, whose 91-bit root gets no
// curves; a 100-bit semiprime, below the first row; a 130-bit semiprime, which
// gets one curve (2188111 units, after a table of 454815).
test("estimate(factor, n) in the quadratic sieve's range: rho, the ECM curves before the sieve, the sieve, ECM's schedule", () => {
  const code = [
    "import sagebrush",
    "from sagebrush import records",
    "p, q = 63251524347899, 19301064408968898394999248048777355461029",
    "print(factor(p * q))",
    "for n in (p * q, 2^55 * (32014754474699 * 64954345941769)^2, (2^50 - 27) * (2^50 - 35)):",
    "    e = sagebrush.estimate(factor, n)",
    "    records.validate(dict(e))",
    "    names = [s['name'] for s in e['stages']]",
    "    i = names.index('Pollard-Brent rho, one attempt of 2^20 iterations')",
    "    j = names.index('quadratic sieve (SIQS) on a cofactor of 90 to 250 bits')",
    "    print(n.bit_length(), 'bits')",
    "    for s in e['stages'][i + 1:j + 2]:",
    "        print(' ', s['name'], '|', s['condition'], '|', s['work'] and s['work']['label'], '|', s['time'] is not None)",
    "    print(' ', *[a for a in e['assumptions'] if 'quadratic sieve' in a])",
    "e = sagebrush.estimate(factor, 991328032754415362369438676955359112517)",
    "print([(s['name'], s['work']) for s in e['stages'] if s['name'].startswith('ECM before')])",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", code], { encoding: "utf8", env: ENV });
  assert.equal(r.status, 0, r.stderr);
  // (the smallest cofactor that gets curves of each level)
  const from: Record<number, number> = { 2000: 130, 11000: 180, 50000: 230 };
  const before = (b1: number, b2: number, curves: number, first: boolean) =>
    `  ECM before the quadratic sieve, B1 = ${b1}, B2 = ${b2}: at most ${curves} curves | if ${first ? "rho" : "rho and the earlier curves"} found no factor and the cofactor has ${from[b1]} to 250 bits | bound | True`;
  const sieve = (curves: boolean) =>
    `  quadratic sieve (SIQS) on a cofactor of 90 to 250 bits | if ${curves ? "rho and any ECM curves before the sieve found no factor, and" : "rho found no factor and"} the cofactor has 90 to 250 bits | None | False`;
  const after = "  ECM level B1 = 2000, B2 = 100000: 25 curves | if rho found no factor, no earlier level did, and the quadratic sieve has not split the cofactor | known | True";
  const note =
    "  a composite cofactor of 90 to 250 bits is split by the quadratic sieve, after the first curves of ECM's schedule. The cofactor's size fixes how many: " +
    "none below 130 bits, and more for a larger cofactor, chosen to take about a quarter of the sieve's time on the machine they were timed on; the share " +
    "differs on another. The sieve's work is not modelled: unknown here. ECM's schedule then runs from its first level on such a cofactor only if the sieve " +
    "finds no factor";
  assert.equal(
    r.stdout,
    [
      "63251524347899 * 19301064408968898394999248048777355461029",
      "180 bits",
      before(2000, 100000, 25, true),
      before(11000, 550000, 4, false),
      sieve(true),
      after,
      note,
      "237 bits",
      before(2000, 100000, 25, true),
      before(11000, 550000, 90, false),
      before(50000, 2500000, 30, false),
      sieve(true),
      after,
      note,
      "100 bits",
      sieve(false),
      after,
      note,
      "[('ECM before the quadratic sieve, B1 = 2000, B2 = 100000: at most 1 curve', {'units': 2642926, 'label': 'bound'})]",
      "",
    ].join("\n"),
  );
});

// the correctness review of PR 2a, EST-BOUND: every count is exact or unknown, never
// clamped, at the first boundaries (where u64 saturated before, and where
// u128 ends), through the engine op and the record path.  The figures are
// CPython's, from the closed forms term by term (nf/cost.rs's tests check
// the same values).
test("estimates: exact counts or unknown at the first boundaries, through the engine op and the record path", () => {
  const code = [
    "import sagebrush",
    "from sagebrush import _estimates as E, records",
    "import sagebrush.nf",
    "for b in (8989697, 10000000, 6683713, 23753194114880, 23753194114881, 11375423353295, 11375423353296):",
    "    st = {s['phase']: s for s in E._call('factor_estimate', bits=b)['stages']}",
    "    print(b, st['prp']['units'], st['prp']['label'], st['roots']['units'], st['roots']['label'])",
    "r = E._factor_record_bits(23753194114881, 'factor_integer')",
    "records.validate(r)",
    "print([(s['work'] and s['work']['label'], s['time'] is None) for s in r['stages'][:4]])",
    "for n in (2**8989696 + 1, 2**(10**7) + 1):",
    "    r = sagebrush.estimate(sagebrush.nf.factor_integer, n)",
    "    records.validate(dict(r))",
    "    print(n.bit_length(), [s['work']['units'] for s in r['stages'] if s['name'].startswith('probable')])",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", env: ENV });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    [
      "8989697 18446793225993710240 bound 47513286619705088000 bound",
      "10000000 25390952929725000000 bound 66043789099680000000 bound",
      "6683713 7581294184231772928 bound 18447060781041159168 bound",
      "23753194114880 340282366919670981844554008132644298600 bound None unknown",
      "23753194114881 None unknown None unknown",
      "11375423353295 37374560726011974348278361498271622400 bound 340282366920657346910351792021376933888 bound",
      "11375423353296 37374560726015259901665276305702965632 bound None unknown",
      "[('bound', False), (None, True), (None, True), (None, True)]",
      "8989697 [18446793225993710240]",
      "10000001 [25391280472010000672]",
      "",
    ].join("\n"),
  );
});

// the correctness review of PR 2a, EST-PIPELINE: above 1024 bits a perfect power
// and a cofactor that trial division shrinks are factored by the real
// pipeline, and the estimate states those branches conditionally.
test("estimates: above 1024 bits, the branches the pipeline can take are conditional, not a failure", () => {
  const code = [
    "import sagebrush",
    "from sagebrush import records",
    "import sagebrush.nf",
    "q = 2**521 - 1",
    "n = 3**700 * 998244353 * 1000000007",
    "print(sagebrush.nf.factor_integer(q**4) == [(q, 4)], sagebrush.nf.factor_integer(n))",
    "for m in (q**4, n):",
    "    r = sagebrush.estimate(sagebrush.nf.factor_integer, m)",
    "    records.validate(dict(r))",
    "    last = r['stages'][-1]",
    "    print(m.bit_length(), last['name'], last['work'], last['memory']['label'], r['total_time'])",
    "    print(any('only if it is a perfect power' in a for a in r['assumptions']),",
    "          any('is not split' in a for a in r['assumptions']))",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", env: ENV });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    [
      "True [(3, 700), (998244353, 1), (1000000007, 1)]",
      "2084 Pollard-Brent rho, ECM and the quadratic sieve on a cofactor of at most 1024 bits None bound None",
      "True False",
      "1170 Pollard-Brent rho, ECM and the quadratic sieve on a cofactor of at most 1024 bits None bound None",
      "True False",
      "",
    ].join("\n"),
  );
});

test("%estimate: the outermost call with names or literals; anything else declined, never run", () => {
  const code = [
    "import _pyjs_magic as M",
    "from sagebrush.nf import factor_integer",
    "n = 2**200 + 1",
    "e = M.run_line_magic('estimate', 'factor_integer(n)')",
    "print(e['op'], e['args_summary'])",
    "for line in ('factor_integer(n + 1)', 'factor_integer(int(n))', 'n', 'factor_integer(n=n, n=1)'):",
    "    try:",
    "        M.run_line_magic('estimate', line)",
    "    except Exception as x:",
    "        print(type(x).__name__, str(x)[:40])",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", env: ENV });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    [
      "factor_integer an integer of 201 bits",
      "UsageError %estimate estimates only the outermost c",
      "UsageError %estimate estimates only the outermost c",
      "UsageError %estimate needs a call, f(args)",
      "UsageError %estimate: keyword argument repeated: n",
      "",
    ].join("\n"),
  );
});

test("Magma's Factorization (a wrapped intrinsic) has the integer estimator", () => {
  const code = [
    "import _magma",
    "import sagebrush",
    "e = sagebrush.estimate(_magma.Factorization, 2**200 + 1)",
    "f = sagebrush.estimate(sagebrush.nf.factor_integer, 2**200 + 1)",
    "print(e['op'], e['args_summary'], len(e['stages']) == len(f['stages']) + 1)",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", env: ENV });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "Factorization an integer of 201 bits True\n");
});
