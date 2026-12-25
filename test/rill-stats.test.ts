import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// median(), quantile(), IQR(), mad(), var(), sd(), cov() and cor() (lib/_rill/median.py, quantiles.py, mad.py and
// spread.py, written from public documentation; rill-tests/basis/ has the basis of each step): their authors' own tests, run in the engine on Rill's values and through stats.ENTRIES, with
// the reservations of statjoin.py (test/rill-stats/: rill_stub.py gives the tests their names); the recorded cases
// that need R's datasets, on Rill's own; and each function's measured peak within its reservation.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const DIR = join(ROOT, "test", "rill-stats");

for (const [file, lines] of [
  ["test_mad.py", ["CASES.md: 19 of 19 pass", "help page examples: 8 of 8 pass", "observed: plain results: 73 of 73 pass",
    "round 14: 99 of 99 pass", "round 15: 69 of 69 pass",
    "round 16: 197 of 197 pass", "second reading: 5 of 5 pass", "nearest double: 600 of 600 pass", "all: 1151 of 1151 pass"]],
  ["test_median.py", ["CASES.md: 54 of 54 pass", "case 20, modelled: 2 of 2 pass", "help page: 7 of 7 pass", "own choices: 38 of 38 pass",
    "second version: 37 of 37 pass", "round 11: 10 of 10 pass", "round 12: 35 of 35 pass", "round 13: 32 of 32 pass", "round 14: 164 of 164 pass",
    "round 15: 75 of 75 pass", "second reading: 7 of 7 pass"]],
  ["test_quantile.py", ["CASES.md: 28 of 28 checked cases pass", "Our own checks: 172 of 172 pass"]],
  ["test_spread.py", ["Recorded cases: 70. Pass 65, differ 0, to be run with Rill's own data 5.", "the rest of the program: 3 pass out of 3",
    "ANSWERS.md: 12 pass out of 12", "help pages: 15 pass out of 15", "own choices: 67 pass out of 67", "lists a to x: 33 pass out of 33",
    "types first: 23 pass out of 23", "round 13, list ra: 45 pass out of 45", "round 14, lists zd and ze: 114 pass out of 114",
    "round 15, lists zg to zj: 100 pass out of 100", "round 16, points 1 to 9: 1102 pass out of 1102",
    "round 17, rows 166 to 169: 646 pass out of 646", "round 18, row 170: 97 pass out of 97", "second reading: 32 pass out of 32", "odd values: 1 pass out of 1"]],
] as const) {
  test(`the authors' tests: ${file}`, { timeout: 400000 }, () => {
    const r = spawnSync(process.execPath, [CLI, join(DIR, file)], { encoding: "utf8", timeout: 380000, maxBuffer: 16 << 20 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.doesNotMatch(r.stdout, /FAIL|NOT EQUAL|, want /);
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
from _rill.eval import NotSupported, RError
import _rill.mad, _rill.median, _rill.packed, _rill.quantiles, _rill.spread, _rill.collate, _rill.access, decimal
N, rnd = 5000, random.Random(20261224)
wide_ = lambda: rnd.choice((1e308, 5e-324, 1.0)) * rnd.random()
fill = lambda f, n=N: [f() for _ in range(n)]
gauss, wide = V.dbl(fill(lambda: rnd.gauss(0, 1))), V.dbl(fill(wide_))
ints, some = V.int_(fill(lambda: rnd.randint(-10**9, 10**9))), V.dbl(fill(lambda: None if rnd.random() < 0.3 else rnd.gauss(0, 1)))
text = V.chr_(["%.6g" % rnd.gauss(0, 1) for _ in range(N)])
matrix = V.RVector("double", fill(wide_, 8000), {"dim": V.int_([1000, 8])})
flat = V.RVector("double", fill(rnd.random, 1000), {"dim": V.int_([5, 200])})
frame = V.RList([gauss, ints, some], {"names": V.chr_(["a", "b", "c"]), "class": V.chr_(["data.frame"]), "row.names": V.int_(list(range(1, N + 1)))})
T, one = V.lgl([True]), lambda s: V.chr_([s])
tiny = V.dbl(fill(lambda: rnd.uniform(1.7e308, 1.79e308)) + [5e-324])
letters = V.chr_(["".join(rnd.choice("abcdefgh") for _ in range(9)) for _ in range(N + 1)])
ties, zs = V.cplx([complex(1, rnd.gauss(0, 1)) for _ in range(N)]), V.cplx([complex(rnd.gauss(0, 1), rnd.gauss(0, 1)) for _ in range(N)])
packed = _rill.packed.pack(gauss)
row, column = V.RVector("double", fill(rnd.random, 3000), {"dim": V.int_([1, 3000])}), V.dbl([1.0])
pairs = V.RVector("double", fill(rnd.random, 4000), {"dim": V.int_([2, 2000])})
jobs = [(f, dict(x=x)) for f in ("quantile", "IQR", "mad", "var", "sd") for x in (gauss, wide, ints)]
jobs += [(f, {"x": some, "na.rm": T}) for f in ("quantile", "IQR", "mad", "var", "sd")]
jobs += [("quantile", {"x": text, "type": V.int_([1])}), ("var", dict(x=text)), ("sd", dict(x=text)), ("mad", dict(x=ints, center=V.dbl([0.1]))),
         ("quantile", dict(x=V.dbl([1.0, 2.0, 4.0]), probs=V.dbl(fill(rnd.random)))), ("quantile", dict(x=V.cplx([complex(v, 1) for v in gauss.data])))]
for m in ("pearson", "kendall", "spearman"):
    jobs += [("cor", dict(x=wide, y=gauss, method=one(m))), ("cov", dict(x=ints, y=wide, method=one(m)))]
    jobs += [("cor", dict(x=matrix, use=one(u), method=one(m))) for u in ("everything", "complete", "pairwise")]
jobs += [("cov", dict(x=flat)), ("var", {"x": frame, "na.rm": T}), ("cov", dict(x=frame, y=some, use=one("pairwise")))]
# (numbers of extreme range with a far centre; many columns beside one; packed vectors; ordered strings and complex
# numbers, whose equal keys median() tells apart by their text: refused when that is in the middle)
jobs += [("mad", dict(x=tiny)), ("mad", dict(x=tiny, center=V.dbl([-1.79e308]))), ("mad", dict(x=gauss, center=V.dbl([5e-324])))]
jobs += [("cov", dict(x=row, y=column)), ("cor", dict(x=pairs, y=V.dbl([1.0, 2.0]))), ("cov", dict(x=V.dbl([1.0, 2.0]), y=pairs))]
jobs += [("var", dict(x=zs)), ("sd", dict(x=zs))]
jobs += [("median", dict(x=x)) for x in (gauss, wide, ints, letters, zs, ties, V.dbl(fill(lambda: float(rnd.randint(0, 3)), 7999)))]
jobs += [("median", {"x": some, "na.rm": T})] + [(f, dict(x=packed)) for f in ("median", "quantile", "IQR", "mad", "var", "sd")]
# (lists: data frames, a broken-down time, versions; strings read as numbers or beside numbers; complex numbers; a centre
# as long as x, names with low, a change of units, and many percentages)
names = {"names": V.chr_(["n%d" % i for i in range(N)])}
clock = V.RList([V.dbl(fill(lambda: rnd.random() * 60))] + [V.int_(fill(lambda k=k: rnd.randint(1, k))) for k in (59, 23, 28, 11, 120)] + [V.int_([0])] * 3,
                {"names": V.chr_(["sec", "min", "hour", "mday", "mon", "year", "wday", "yday", "isdst"]), "class": V.chr_(["POSIXlt", "POSIXt"]), "tzone": V.chr_(["UTC"])})
versions = V.RList([V.int_([rnd.randint(1, 9) for _ in range(3)]) for _ in range(N + 1)], {"class": V.chr_(["numeric_version"])})
mixed = V.RList([gauss, text, ints], frame.attrs)
span = lambda x, unit: V.RVector("double", x.data, {"class": V.chr_(["difftime"]), "units": V.chr_([unit])})
jobs += [(f, {"x": frame, "na.rm": T}) for f in ("quantile", "mad")] + [(f, dict(x=clock)) for f in ("quantile", "IQR", "mad")]
jobs += [("median", dict(x=versions)), ("IQR", dict(x=text)), ("var", dict(x=mixed)), ("mad", dict(x=zs)), ("mad", dict(x=gauss, center=some, constant=gauss))]
jobs += [("mad", dict(x=V.RVector("double", gauss.data, names), low=T)), ("mad", {"x": span(some, "mins"), "center": span(gauss, "days"), "na.rm": T, "high": T})]
jobs += [("quantile", {"x": gauss, "probs": V.dbl([rnd.random() * 1e-9 for _ in range(N)]), "digits": V.dbl([15.0])}), ("quantile", {"x": zs, "probs": gauss.__class__("double", fill(rnd.random))}),
         ("quantile", {"x": letters, "type": V.int_([3]), "probs": V.dbl(fill(rnd.random))})]
# (a data frame's columns, many of them, empty or of one value; levels no value names, 30,000 of them; strings the order
# doesn't tell apart; complex numbers of extreme range; as many complex constants, each as.complex(NA))
flag = V.chr_(["data.frame"])
def columns(vectors, rows):
    return V.RList(vectors, {"names": V.chr_(["c%d" % i for i in range(len(vectors))]), "class": flag, "row.names": V.int_(list(range(1, rows + 1)))})
levels = V.chr_([str(i) for i in range(1, 30001)])
factor = lambda *codes: V.RVector("integer", list(codes), {"levels": levels, "class": V.chr_(["factor"])})
two, many = columns([factor(1, 2)], 2), columns([factor(i + 1, 30000 - i, 2 * i + 1) for i in range(300)], 3)
empty, single = columns([V.dbl([]) for _ in range(10000)], 0), columns([V.dbl([wide_()]) for _ in range(10000)], 1)
alike = V.chr_([rnd.choice("abcde") * 9 + chr(1) * rnd.randint(0, 3) for _ in range(N + 1)])
far = V.cplx([complex(wide_(), wide_()) / 2 for _ in range(N)])
jobs += [("var", dict(x=two)), ("var", dict(x=two, y=columns([factor(3, 9)], 2))), ("var", dict(x=many)), ("cor", dict(x=two))]
jobs += [("mad", {"x": empty, "na.rm": T}), ("mad", dict(x=empty)), ("mad", {"x": single, "na.rm": T}), ("mad", {"x": columns([V.cplx([z]) for z in far.data], 1), "na.rm": T})]
jobs += [("median", dict(x=alike)), ("quantile", {"x": alike, "type": V.int_([1])}), ("mad", dict(x=far)), ("mad", dict(x=far, center=gauss)),
         ("mad", dict(x=gauss, constant=V.cplx([V.cplx_of(None, 0.0)] * N)))]
# (few long strings; many centres beside two numbers; many complex numbers; many columns beside one; missing values beside
# a constant column; columns of strings only; two series; a factor itself, and what else median() ends in an error for)
jobs += [("median", dict(x=V.chr_(["".join(rnd.choice("abcdefgh") for _ in range(rnd.randint(950, 1050))) for _ in range(401)])))]
jobs += [("mad", dict(x=V.dbl([1.5, 2.5]), center=gauss)), ("mad", dict(x=V.dbl([wide_(), wide_()]), center=wide))]
jobs += [("quantile", dict(x=V.cplx([complex(rnd.gauss(0, 1), rnd.gauss(0, 1)) for _ in range(20000)])))]
broad, beside = V.RVector("double", fill(rnd.random, 200000), {"dim": V.int_([100, 2000])}), V.dbl(fill(rnd.random, 100))
jobs += [("var", dict(x=broad, y=beside)), ("var", dict(x=beside, y=broad))]
holes = V.RVector("double", fill(lambda: None if rnd.random() < 0.1 else rnd.gauss(0, 1), 3000) + [2.5] * 1000, {"dim": V.int_([1000, 4])})
jobs += [(f, dict(x=holes, use=one(u))) for f in ("var", "cor") for u in ("everything", "complete", "pairwise")]
jobs += [("var", dict(x=columns([V.chr_(["%.6g" % rnd.gauss(0, 1) for _ in range(rows)]) for _ in range(k)], rows))) for rows, k in ((1000, 5), (2, 500))]
def series(start): return V.RVector("double", fill(rnd.random), {"tsp": V.dbl([start, start + N - 1.0, 1.0]), "class": V.chr_(["ts"])})
jobs += [("var", dict(x=series(1.0), y=series(1.0))), ("var", dict(x=series(1.0), y=series(3.0)))]
jobs += [(f, dict(x=factor(1, 2, 3))) for f in ("median", "var", "sd")] + [("var", dict(x=factor(1, 2, 3), y=V.dbl([1.0, 2.0, 4.0]))), ("var", dict(x=V.dbl([1.0, 2.0, 4.0]), y=factor(1, 2, 3)))]
jobs += [("median", dict(x=x)) for x in (frame, V.RVector("raw", [1, 2]), V.dbl([1.0]), V.dbl([]), V.chr_(["a", "b"]), V.RVector("double", [1.0], {"class": one("foo")}))]
jobs += [("median", {"x": V.dbl([1.0]), "na.rm": V.lgl([True, True])}), ("median", {})]
# (percentages of very small probabilities, up to 751 digits and 370 places after the point; strings read as numbers of very
# different size, whose whole numbers have some 2,000 bits)
jobs += [("quantile", {"x": V.dbl([1.0, 2.0, 3.0]), "probs": V.dbl([1e-300 * i for i in range(1, 100)]), "digits": V.dbl([50.0])}),
         ("quantile", {"x": V.dbl([1.0, 2.0, 3.0]), "probs": V.dbl([5e-324] * 99), "digits": V.dbl([50.0])}),
         ("quantile", {"x": V.dbl([1.0, 2.0, 3.0]), "probs": V.dbl([1e-300 * i for i in range(1, 5001)])})]
uneven = lambda: V.chr_(["%.1fe%d" % (rnd.uniform(1, 9), rnd.choice((-1, 1)) * rnd.randint(285, 305)) for _ in range(1000)])
jobs += [("var", dict(x=columns([uneven() for _ in range(10)], 1000)))]
class Session:
    options = {"scipen": 0}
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
    except (NotSupported, RError):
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
  assert.equal(got.length, 127);
  for (const [name, how, peak, need, short, shortPeak, open] of got) {
    assert.equal(how, "ran", name);
    assert.ok(peak <= need, `${name}: held ${peak} bytes of ${need} reserved`);
    // (strings sort without their keys when those aren't admitted, collate.Sorting)
    if (/^quantile x, type/.test(name)) continue;
    assert.equal(short, "refused", name);
    assert.ok(shortPeak < Math.max(16384, peak / 2), `${name}: ${shortPeak} bytes allocated before the refusal`);
    assert.equal(open, 0, name);
  }
});

// (collate.Sorting: strings whose keys don't fit are compared without keys, each checked first for characters the order
// doesn't know; where the keys fit, making them is the check)
test("strings sorted without keys, for little memory: a character the order doesn't know is refused, a late difference counts", { timeout: 60000 }, () => {
  const r = spawnSync("python3", ["-I", "-c", `
import json, sys
sys.path.append("lib")
from _rill import collate, mem, stats, values as V
from _rill.eval import NotSupported
mem.SMALL_BYTES = 0
class Session:
    options = {"scipen": 0}
    def warn(self, message, call=None): pass
def middle(strings, room):
    mem._allowance = lambda: (room - mem.open_bytes(), None)
    kinds, enter = [], collate.Sorting.__enter__
    def spy(self):
        kinds.append(enter(self))
        return kinds[-1]
    collate.Sorting.__enter__ = spy
    try:
        got = stats.ENTRIES["quantile"](Session(), None, [("x", V.chr_(strings)), ("probs", V.dbl([0.5])), ("type", V.int_([1]))]).data[0][:3]
    except NotSupported as e:
        got = str(e)
    finally:
        collate.Sorting.__enter__ = enter
    return [got, [k is collate.key for k in kinds]]
long = [c + "a" * 5000 for c in "cba"]
other = long[:2] + ["a" * 5000 + chr(0x6f22)]
# (the first is after the second, a control character being ignored and an upper-case letter after its lower-case one:
# rill-tests/str/test_13.R, compare-ignored-controls and sort-order-long-distinct-strings; it shows after 100 equal letters)
late = [chr(1) + "b" * 100 + "C", "b" * 100 + "c"]
def late_order(room):
    mem._allowance = lambda: (room - mem.open_bytes(), None)
    with collate.Sorting(lambda extra: mem.reserve(2, "list", extra_bytes=extra), late) as k:
        return [k is collate.key, [len(s) for s in sorted(late, key=k)]]
print(json.dumps([middle(x, room) for x in (long, other) for room in (1 << 30, 120000)] + [late_order(1 << 30), late_order(3600)]))
`], { cwd: ROOT, encoding: "utf8", timeout: 50000 });
  assert.equal(r.status, 0, r.stderr);
  const no = "ordering strings with characters other than printable ASCII and Latin letters";
  assert.deepEqual(JSON.parse(r.stdout), [["baa", [true]], ["baa", [false]], [no, [true]], [no, [false]],
    [true, [101, 102]], [false, [101, 102]]]);
});

// The inputs of the reviews of the pull request, each in a program of its own; the values are R 4.5.3's unless the title
// says refused or kept (rill-tests/basis/<function>/DIFFERENCES.md names those)
const NO = (what: string) => `Error: Sagebrush's R doesn't support ${what} yet\n`;
const ROUNDS = (type: number, p: string, n: number) => NO(`quantile() of type ${type} for the probability ${p} and ${n} observations (whether it meets an observation's own probability depends on rounding, and the result differs)`);
const REVIEW: [name: string, programs: [src: string, stdout: string, stderr?: string][]][] = [
  ["var() and sd(): a complex number with a missing part is missing", [
    ["z <- complex(real=1:3, imaginary=c(NA,0,0)); c(var(z),sd(z),var(z,na.rm=TRUE),sd(z,na.rm=TRUE))", "[1]        NA        NA 0.5000000 0.7071068\n"],
    ["z <- complex(real=1:3, imaginary=c(NA,0,0)); tryCatch(var(z,use=\"all.obs\"), error = function(e) cat(\"an error\\n\"))", "an error\n"],
    ["var(complex(real=1:3,imaginary=c(NaN,0,0)))", "[1] NA\n"]]],
  ["quantile(): type 2 where rounding decides is refused", [["quantile(1:10,0.5-2^-51,type=2)", "", ROUNDS(2, "0.49999999999999956", 10)]]],
  // (R's recorded answers go both ways, 3 for the first call and Inf at 70% for the third, and no page says when it gives
  // which: types 4, 5, 6, 8 and 9, rill-tests/basis/quantile/BASIS.md, row 173)
  ["quantile(): a position just above an observation's own is refused beside an infinite or a huge value", [
    ["quantile(c(1,2,3,Inf),.75+2^-53,type=4)", "", ROUNDS(4, "0.7500000000000001", 4)],
    ["quantile(c(1,2,3,1e18),.75+2^-53,type=4)", "", ROUNDS(4, "0.7500000000000001", 4)],
    ["quantile(c(1:7, Inf, Inf, Inf), seq(0, 1, 0.1), type = 4)", "", ROUNDS(4, "0.7000000000000001", 10)],
    ["quantile(c(1:28, rep(Inf, 22)), 0.55, type = 5)", "", ROUNDS(5, "0.55", 50)],
    ["quantile(c(1:7, rep(Inf, 17)), 0.28, type = 6)", "", ROUNDS(6, "0.28", 24)],
    ["quantile(c(1:5, rep(Inf, 4)), 0.5 + 2^-53, type = 8)", "", ROUNDS(8, "0.5000000000000001", 9)],
    ["quantile(c(1:26, rep(Inf, 5)), 0.01 * 82, type = 9)", "", ROUNDS(9, "0.8200000000000001", 31)],
    ["quantile(c(1:7, Inf, Inf, Inf), 0.7, type = 4)", "70% \n  7 \n"]]],
  ["quantile() of type 8 at a position that is whole or rounds to a whole number, and IQR() of large numbers: ours, kept", [
    ["quantile(c(1:9, rep(Inf, 8)), 0.5, type = 8)", "50% \n  9 \n"],
    ["quantile(c(1:7, rep(Inf, 76)), 0.08, type = 8); quantile(c(1:7, rep(1e18, 76)), 0.08, type = 8)", "8% \n 7 \n8% \n 7 \n"],
    ["IQR(1e16 + c(0, 2, 4))", "[1] 2\n"]]],
  ["quantile(): large numbers that cancel, the exact value kept", [["quantile(c(-1e16,rep(1e16,5)),.1)", "      10% \n0.5551115 \n"]]],
  ["quantile(): a fuzz of the caller's own is refused", [
    ["quantile(1:1000,.5,type=2,fuzz=.002)", "", NO("quantile() with another 'fuzz' than the default of its type")],
    ["quantile(1:100,.55,fuzz=.02)", "", NO("quantile() with another 'fuzz' than the default of its type")]]],
  ["mad(): complex numbers near the largest double", [["mad(1e308+1i); mad(c(1e308+1i,1e308+2i,1e308+3i),constant=1)", "[1] 0\n[1] 1\n"]]],
  ["mad(): the constant as.complex(NA) gives NA", [["mad(1:3,constant=as.complex(NA))", "[1] NA\n"]]],
  ["quantile(): a complex number with an infinite part is refused", [
    ["quantile(complex(real=c(1,Inf),imaginary=c(1,2)),.5)", "", NO("quantiles of complex numbers with an infinite part")]]],
  ["quantile() and median(): strings the order doesn't tell apart stay as they came", [
    ['x <- c("a","a\\001","a"); nchar(quantile(x,.5,type=1,names=FALSE)); nchar(median(x))', "[1] 2\n[1] 2\n"],
    // (not the same backwards)
    ['x <- c("a\\001","a","a"); nchar(quantile(x,.5,type=1,names=FALSE)); nchar(median(x))', "[1] 1\n[1] 1\n"]]],
  // (what these two hold is measured in the test "§8.5: the measured peak ...": 'two', 'many', 'empty' and 'single' there)
  ["var(): a factor with 30,000 levels (its memory: the test of §8.5 above)", [["var(data.frame(x=factor(c(1,2),levels=1:30000)))", "    x\nx 0.5\n"]]],
  ["mad(): a data frame with 10,000 empty columns (its memory: the test of §8.5 above)", [["mad(data.frame(x=numeric(0))[rep(1,10000)],na.rm=TRUE)", "[1] NA\n"]]],
  ["quantile(): type 3 at an even rank reached only by rounding is refused, from below and from above", [
    ["quantile(1:50, 0.29, type = 3)", "", ROUNDS(3, "0.29", 50)],
    ["quantile(1:15, 0:10 * 0.1, type = 3)", "", ROUNDS(3, "0.30000000000000004", 15)],
    ["quantile(1:15, c(0.3, 0.7), type = 3, names = FALSE)", "[1]  4 10\n"]]],
  ["quantile(): type 7 where rounding decides beside an infinite or a huge value is refused", [
    ["quantile(c(1:16, rep(Inf, 10)), seq(0, 1, 0.1))", "", ROUNDS(7, "0.6000000000000001", 26)],
    ["quantile(c(1:16, rep(1e18, 10)), seq(0, 1, 0.1))", "", ROUNDS(7, "0.6000000000000001", 26)],
    ["quantile(c(1:16, rep(Inf, 10)), 0.6)", "60% \n 16 \n"],
    ["x <- c(1:16, rep(Inf, 10)); IQR(x); summary(x)", "[1] Inf\n   Min. 1st Qu.  Median    Mean 3rd Qu.    Max. \n   1.00    7.25   13.50     Inf     Inf     Inf \n"]]],
  ["quantile(): beside an observation of exactly 0 the exact interpolation is given, kept", [
    ["x <- quantile(-6:4, seq(0, 1, 0.1), names = FALSE); x[7]; x[-7] == c(-6:-1, 1:4)", "[1] 8.881784e-16\n [1] TRUE TRUE TRUE TRUE TRUE TRUE TRUE TRUE TRUE TRUE\n"],
    ["quantile(c(rep(0, 7), rep(1e18, 4)), seq(0, 1, 0.1), names = FALSE)[6:8]", "[1] 0.000000e+00 8.881784e+02 1.000000e+18\n"],
    ["quantile(c(rep(0, 7), rep(Inf, 4)), seq(0, 1, 0.1))", "", ROUNDS(7, "0.6000000000000001", 11)],
    ["x <- rep(c(0, 1, 2), c(16, 20, 15)); quantile(x, seq(0, 1, 0.1), names = FALSE)[4]", "[1] 2.220446e-15\n"],
    ["quantile(-15:10, seq(0, 1, 0.1), names = FALSE)[7]", "[1] 2.220446e-15\n"],
    ["x <- rep(c(0, 1), c(11, 10)); quantile(x, 0.5, type = 8)", "50% \n  0 \n"]]],
  ["mad() and sd(): the exact value where R's rounding or squares lose it, kept", [
    ["mad(c(100000000.81474401, 100000000.3668774, 100000000.23473506, 100000000.30513395))", "[1] 0.09795712\n"],
    ["sd(c(0.3, 1e300)); sd(c(1e-200, 2e-200))", "[1] 7.071068e+299\n[1] 7.071068e-201\n"]]],
  ["mad(), median(), cov(): NaN in a data frame, the largest whole number, a list with NA, very many columns", [
    ["mad(data.frame(a = c(1, NaN, 3, 8, 20)), na.rm = TRUE)", "[1] 5.1891\n"],
    ["mad(rep(-2147483647L, 3), center = 1L)", "[1] NA\n", "Warning message:\nIn mad(rep(-2147483647L, 3), center = 1L) :\n  a difference is too large for an integer and becomes NA\n"],
    ["median(list(NA_real_, 1), na.rm = TRUE)", "", "Error in median(list(NA_real_, 1), na.rm = TRUE) : \n  a list has no median; median() needs a vector\n"],
    ["cov(matrix(0, 1, 12000))", "", NO("so many columns (the result would not fit into memory)")]]],
  // (each for a fault that no other test noticed; the rows are those of rill-tests/basis/<function>/BASIS.md)
  ["the faults no test noticed: NaN in IQR(), complex numbers, the largest integer, na.rm as text, ties in names, warnings", [
    // quantile 19: a missing value in x is an error; page quantile, x and na.rm
    ["IQR(c(1, NaN, 3))", "", "Error in IQR(c(1, NaN, 3)) : \n  'x' has missing values; na.rm = TRUE leaves them out\n"],
    // mad 51: ordered by the real, then the imaginary part, so the centre is 1+4i
    ["mad(c(1+1i, 1+9i, 1+4i), constant = 1)", "[1] 3\n"],
    // mad 50 and 61: only what is beyond 2147483647 is NA
    ["mad(c(0L, 2147483647L, 2147483647L), center = 0L, constant = 1L)", "[1] 2147483647\n"],
    // mad 122: the root is the nearest double
    ['sprintf("%.17g", mad(c(0i, 1+1i, 2+2i), constant = 1))', '[1] "1.4142135623730951"\n'],
    // median 4: T, TRUE, true and True are true
    ['median(c(1, NA, 3), na.rm = "true")', "[1] 2\n"],
    // quantile 31, 96 and 155: 10.5 goes to the even digit, and from 100 probabilities on all have an exponent if that is narrower
    ["names(quantile(1:3, c(.105, rep(1e-6, 99)), digits = 2))[1]", '[1] "1e+01%"\n'],
    // mad 46 and 50, each with its warning, and 105: the warnings beside a value are all given
    ["mad(c(0L, 2147483647L, 1L), center = c(-2147483647L, 0L), constant = 1L)", "[1] NA\n",
      "Warning messages:\n1: In mad(c(0L, 2147483647L, 1L), center = c(-2147483647L, 0L), constant = 1L) :\n  'x' and 'center' differ in length, and some of the values are used once more than others\n2: In mad(c(0L, 2147483647L, 1L), center = c(-2147483647L, 0L), constant = 1L) :\n  a difference is too large for an integer and becomes NA\n"],
    // var 95 and 156: with x and y a constant beside missing values calls for no warning
    ["cor(c(1, NA, 3), c(2, 2, 2))", "[1] NA\n"]]],
];
for (const [name, programs] of REVIEW) {
  test(`review: ${name}`, { timeout: 100000 }, () => {
    for (const [src, stdout, stderr = ""] of programs) {
      const r = spawnSync(process.execPath, [CLI, "--rill", "-c", src], { encoding: "utf8", timeout: 90000 });
      assert.deepEqual([r.stdout, r.stderr], [stdout, stderr], src);
    }
  });
}
