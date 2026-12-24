import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// quantile(), IQR(), mad(), var(), sd(), cov() and cor() (lib/_rill/quantiles.py, mad.py and spread.py, written from
// public documentation): their authors' own tests, run in the engine on Rill's values and through stats.ENTRIES, with
// the reservations of statjoin.py (test/rill-stats/: rill_stub.py gives the tests their names); the recorded cases
// that need R's datasets, on Rill's own; and each function's measured peak within its reservation.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const DIR = join(ROOT, "test", "rill-stats");

for (const [file, lines] of [
  ["test_mad.py", ["CASES.md: 19 of 19 pass", "help page examples: 8 of 8 pass", "own choices: 48 of 48 pass", "nearest double: 600 of 600 pass"]],
  ["test_quantile.py", ["CASES.md: 28 of 28 checked cases pass", "Our own checks: 95 of 95 pass"]],
  ["test_spread.py", ["Recorded cases: 70. Pass 65, differ 0, to be run with Rill's own data 5.", "the rest of the program: 3 pass out of 3",
    "help pages: 15 pass out of 15", "own choices: 79 pass out of 79"]],
] as const) {
  test(`the authors' tests: ${file}`, { timeout: 400000 }, () => {
    const r = spawnSync(process.execPath, [CLI, join(DIR, file)], { encoding: "utf8", timeout: 380000, maxBuffer: 16 << 20 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.doesNotMatch(r.stdout, /FAIL|NOT EQUAL/);
    for (const line of lines) assert.ok(r.stdout.includes(line), `${line}\n${r.stdout}`);
  });
}

test("the recorded cases that need R's datasets, on Rill's own", { timeout: 120000 }, () => {
  const src = `round(var(mtcars$mpg), 3)
cor(mtcars$mpg, mtcars$hp)
cor(mtcars[, 1:3])
var(mtcars[1:2])
cor(airquality[1:4], use = "pairwise.complete.obs"); cov(airquality[1:4], use = "pairwise.complete.obs")
cor(airquality[1:4], use = "pairwise.complete.obs", method = "spearman")
cor(airquality[1:20, 1:4], use = "pairwise.complete.obs", method = "kendall")
`;
  const r = spawnSync(process.execPath, [CLI, "--rill", "-c", src], { encoding: "utf8", timeout: 100000 });
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, `[1] 36.324
[1] -0.7761684
            mpg        cyl       disp
mpg   1.0000000 -0.8521620 -0.8475514
cyl  -0.8521620  1.0000000  0.9020329
disp -0.8475514  0.9020329  1.0000000
          mpg       cyl
mpg 36.324103 -9.172379
cyl -9.172379  3.189516
             Ozone     Solar.R        Wind       Temp
Ozone    1.0000000  0.34834169 -0.60154653  0.6983603
Solar.R  0.3483417  1.00000000 -0.05679167  0.2758403
Wind    -0.6015465 -0.05679167  1.00000000 -0.4579879
Temp     0.6983603  0.27584027 -0.45798788  1.0000000
             Ozone    Solar.R      Wind      Temp
Ozone   1088.20052 1056.58346 -70.93853 218.52121
Solar.R 1056.58346 8110.51941 -17.94597 229.15975
Wind     -70.93853  -17.94597  12.41154 -15.27214
Temp     218.52121  229.15975 -15.27214  89.59133
             Ozone       Solar.R          Wind       Temp
Ozone    1.0000000  0.3481864700 -0.5901551241  0.7740430
Solar.R  0.3481865  1.0000000000 -0.0009773325  0.2074275
Wind    -0.5901551 -0.0009773325  1.0000000000 -0.4465408
Temp     0.7740430  0.2074275160 -0.4465407773  1.0000000
             Ozone    Solar.R       Wind       Temp
Ozone    1.0000000  0.2616243 -0.1070240  0.1885618
Solar.R  0.2616243  1.0000000 -0.1723149  0.1044893
Wind    -0.1070240 -0.1723149  1.0000000 -0.4891377
Temp     0.1885618  0.1044893 -0.4891377  1.0000000
`);
});

// (§8.5, measured with tracemalloc on the host's CPython: numbers of every size, a wide mix of exponents, whose exact
// integers have about 2,100 bits, missing values, strings, matrices and data frames)
test("§8.5: the measured peak of each function stays within its reservation, and one byte short is refused before it runs", { timeout: 300000 }, () => {
  const r = spawnSync("python3", ["-I", "-c", `
import json, random, sys, tracemalloc
# (after the host's own library: lib/decimal.py runs on the engine only)
sys.path.append("lib")
import _memguard
from _rill import mem, stats, values as V
import _rill.mad, _rill.quantiles, _rill.spread, _rill.collate, _rill.access, decimal
N, rnd = 5000, random.Random(20261224)
wide_ = lambda: rnd.choice((1e308, 5e-324, 1.0)) * rnd.random()
fill = lambda f, n=N: [f() for _ in range(n)]
gauss, wide = V.dbl(fill(lambda: rnd.gauss(0, 1))), V.dbl(fill(wide_))
ints, some = V.int_(fill(lambda: rnd.randint(-10**9, 10**9))), V.dbl(fill(lambda: None if rnd.random() < 0.3 else rnd.gauss(0, 1)))
text = V.chr_(["%.6g" % rnd.gauss(0, 1) for _ in range(N)])
matrix = V.RVector("double", fill(wide_, 8000), {"dim": V.int_([1000, 8])})
flat = V.RVector("double", fill(rnd.random, 1000), {"dim": V.int_([5, 200])})
frame = V.RList([gauss, ints, some], {"names": V.chr_(["a", "b", "c"]), "class": V.chr_(["data.frame"])})
T, one = V.lgl([True]), lambda s: V.chr_([s])
jobs = [(f, dict(x=x)) for f in ("quantile", "IQR", "mad", "var", "sd") for x in (gauss, wide, ints)]
jobs += [(f, {"x": some, "na.rm": T}) for f in ("quantile", "IQR", "mad", "var", "sd")]
jobs += [("quantile", {"x": text, "type": V.int_([1])}), ("var", dict(x=text)), ("sd", dict(x=text)), ("mad", dict(x=ints, center=V.dbl([0.1]))),
         ("quantile", dict(x=V.dbl([1.0, 2.0, 4.0]), probs=V.dbl(fill(rnd.random)))), ("quantile", dict(x=V.cplx([complex(v, 1) for v in gauss.data])))]
for m in ("pearson", "kendall", "spearman"):
    jobs += [("cor", dict(x=wide, y=gauss, method=one(m))), ("cov", dict(x=ints, y=wide, method=one(m)))]
    jobs += [("cor", dict(x=matrix, use=one(u), method=one(m))) for u in ("everything", "complete", "pairwise")]
jobs += [("cov", dict(x=flat)), ("var", {"x": frame, "na.rm": T}), ("cov", dict(x=frame, y=some, use=one("pairwise")))]
class Session:
    def warn(self, message, call=None): pass
mem.SMALL_BYTES = 0
mem._allowance = lambda: (1 << 40, None)
reserved, enter = [0], mem.Reservation.__enter__
def spy(self):
    r = enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r
mem.Reservation.__enter__ = spy
def call(f, args):
    reserved[0] = 0
    tracemalloc.start()
    try:
        stats.ENTRIES[f](Session(), None, list(args.items()))
        return "ran", tracemalloc.get_traced_memory()[1], reserved[0]
    except _memguard.SagebrushMemoryError:
        return "refused", tracemalloc.get_traced_memory()[1], reserved[0]
    finally:
        tracemalloc.stop()
out = []
for f, args in jobs:
    mem._allowance = lambda: (1 << 40, None)
    how, peak, need = call(f, args)
    mem._allowance = lambda: (need - 1 - mem.open_bytes(), None)
    out.append([f + " " + ", ".join(args), how, peak, need, *call(f, args)[:2], mem.open_bytes()])
print(json.dumps(out))
`], { cwd: ROOT, encoding: "utf8", timeout: 280000 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.equal(got.length, 44);
  for (const [name, how, peak, need, short, shortPeak, open] of got) {
    assert.equal(how, "ran", name);
    assert.ok(peak <= need, `${name}: held ${peak} bytes of ${need} reserved`);
    // (strings sort without their keys when those aren't admitted, collate.Sorting)
    if (name === "quantile x, type") continue;
    assert.equal(short, "refused", name);
    assert.ok(shortPeak < Math.max(16384, peak / 2), `${name}: ${shortPeak} bytes allocated before the refusal`);
    assert.equal(open, 0, name);
  }
});
