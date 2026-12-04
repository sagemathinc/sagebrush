import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// numpy.random's binomial and scipy.stats.bootstrap against NumPy 2.5 and SciPy 1.18 (test/stats-oracle.json,
// recorded by test/stats_oracle_gen.py from the cases in test/random_binomial_cases.py and
// test/scipy_bootstrap_cases.py).  The binomial draws, and the stream they leave, are NumPy's exactly.  The
// bootstrap's resamples are SciPy's exactly (the same draws: each case's distribution hash); its values agree
// to 1e-12 relative, the last bits being where SciPy's own arithmetic differs: ndtri and ndtr in the BCa
// interval, and NumPy's sums along a strided axis (the two cases of 2-d data, whose distributions are compared
// by value, not by hash), and np.corrcoef's (the paired BCa case, likewise).  The Generator's argument
// contracts (test/random_contract_cases.py) are NumPy's exactly: results, error types and messages.
const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const oracle = JSON.parse(readFileSync(join(ROOT, "test", "stats-oracle.json"), "utf8"));

function runCases(file: string): Record<string, any> {
  const C = readFileSync(join(ROOT, "test", file), "utf8");
  const program = `
import json, math
ns = {}
exec(${JSON.stringify(C)}, ns)
def plain(v):
    if isinstance(v, float) and math.isnan(v):
        return None
    if isinstance(v, float) and math.isinf(v):
        return "inf" if v > 0 else "-inf"
    if isinstance(v, (list, tuple)):
        return [plain(x) for x in v]
    return v
for cid, code in ns["CASES"]:
    g = {}
    try:
        exec(ns.get("PRELUDE", "") + ns.get("DATA", "") + code, g)
        print("@@" + json.dumps([cid, plain(g["out"])]))
    except Exception as e:
        print("@@" + json.dumps([cid, {"error": type(e).__name__, "message": str(e)}]))
`;
  const got: Record<string, any> = {};
  for (const line of execFileSync(process.execPath, [CLI, "-c", program], { encoding: "utf8", maxBuffer: 64 << 20 }).split("\n")) {
    if (line.startsWith("@@")) {
      const [cid, out] = JSON.parse(line.slice(2));
      got[cid] = out;
    }
  }
  return got;
}

test("numpy.random binomial: NumPy's draws exactly, the RandomState's and the Generator's, and the stream after", () => {
  const want = oracle["random_binomial_cases.py"];
  const got = runCases("random_binomial_cases.py");
  assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort());
  for (const cid of Object.keys(want)) assert.deepEqual(got[cid], want[cid], cid);
});

test("numpy.random.Generator's contracts as NumPy's: integers' dtype and bounds, uniform's interval, the axis of shuffle, permutation, permuted and choice", () => {
  const want = oracle["random_contract_cases.py"];
  const got = runCases("random_contract_cases.py");
  assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort());
  for (const cid of Object.keys(want)) assert.deepEqual(got[cid], want[cid], cid);
});

test("scipy.stats.bootstrap: SciPy's resamples exactly, its intervals and standard errors to 1e-12", () => {
  const want = oracle["scipy_bootstrap_cases.py"];
  const got = runCases("scipy_bootstrap_cases.py");
  assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort());
  const byValue = new Set(["axis-2d", "axis-0-columns", "bca-paired-two"]);
  const bad: string[] = [];
  const cmp = (w: any, g: any, path: string) => {
    if (Array.isArray(w) && Array.isArray(g) && w.length === g.length) { w.forEach((x, i) => cmp(x, g[i], `${path}[${i}]`)); return; }
    if (typeof w === "number" && typeof g === "number") {
      if (w === g || Math.abs(w - g) <= 1e-12 * Math.max(Math.abs(w), Math.abs(g))) return;
    } else if (typeof w === "string" && /^[0-9a-f]{16}$/.test(w) && byValue.has(path.split("[")[0])) return;
    else if (JSON.stringify(w) === JSON.stringify(g)) return;
    bad.push(`${path}: SciPy ${JSON.stringify(w)}, ours ${JSON.stringify(g)}`);
  };
  for (const cid of Object.keys(want)) cmp(want[cid], got[cid], cid);
  assert.deepEqual(bad, []);
});

test("numpy.random binomial: an array draw past 2**53 refused, never rounded (Sagebrush's int64 arrays are doubles), the stream left as it was", () => {
  // (NumPy returns these draws exactly; the next draws are NumPy's after the call that came before the refused one)
  const out = execFileSync(process.execPath, [CLI, "-c", `
import numpy as np
rs = np.random.RandomState(48)
print(rs.binomial(2**60, 1e-15, size=2).tolist())
try:
    rs.binomial(2**53 + 3, 1.0, size=2)
except NotImplementedError as e:
    print("refused:", e)
print(repr(rs.random()))
g = np.random.default_rng(0)
for f in [lambda: g.binomial(2**53 + 1, [0.0, 1.0]), lambda: g.binomial(2**53 + 1, 1.0, size=2)]:
    try:
        f()
    except NotImplementedError as e:
        print("refused:", e, repr(g.random()))
    g = np.random.default_rng(0)
`], { encoding: "utf8" });
  const no = "refused: int64 values beyond 2**53 are not supported yet";
  assert.equal(out, `[1092, 1158]\n${no}\n0.7920342606554294\n${no} 0.6369616873214543\n${no} 0.6369616873214543\n`);
});

test("numpy.random choice(replace=False) past 2**53: one draw exact, an array with an index past 2**53 refused, the stream left as it was", () => {
  // (NumPy returns [4860045374305909, 738113388524410, 11474481670680735] and then 0.8132702392002724; Sagebrush's
  // int64 arrays are doubles, so the array is refused rather than rounded, and the next draw is the first one)
  const out = execFileSync(process.execPath, [CLI, "-c", `
import numpy as np
g = np.random.default_rng(0)
print(g.choice(2**54, replace=False), repr(g.random()))
g = np.random.default_rng(0)
try:
    g.choice(2**54, size=3, replace=False)
except NotImplementedError as e:
    print("refused:", e, repr(g.random()))
`], { encoding: "utf8" });
  assert.equal(out, "11474481670680736 0.2697867137638703\nrefused: int64 values beyond 2**53 are not supported yet 0.6369616873214543\n");
});
