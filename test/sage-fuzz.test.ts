import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("Sage fuzz: 50 deterministic programs cover the registry", { timeout: 900_000 }, () => {
  function generate() {
    const p = spawnSync("python3", ["sage-fuzz/gen.py", "--test"], { encoding: "utf8" });
    assert.equal(p.status, 0, p.stderr);
    return p.stdout;
  }
  const data = generate();
  assert.equal(generate(), data);
  const { programs, drawn, ops, fixtures } = JSON.parse(data);
  assert.equal(programs.length, 50);
  assert.deepEqual(ops.filter(op => !drawn.includes(op)), []);
  assert.ok(drawn.some(op => op.startsWith("fixture.")));
  assert.ok(new Set(fixtures).size > 2, "exercise multiple source fixtures");
  const dir = mkdtempSync(join(tmpdir(), "sage-fuzz-"));
  try {
    const file = join(dir, "case.sage");
    // Existing missing methods in seeds 100..149. New internal errors fail the test.
    const missing = new Set([
      "100.v3", "103.v3", "103.v4", "109.v15", "119.v2", "119.v16", "120.v5",
      "121.v2", "121.v15", "122.v11", "128.v7", "130.v8", "138.v0", "138.v3",
      "138.v6", "142.v1", "147.v10",
    ]);
    const digitList = /lambda: ZZ\(-?\d+\)\.digits\([^\[\]]*, \[[^\[\]]*\]\)\)$/;
    for (const [offset, code] of programs.entries()) {
      writeFileSync(file, code);
      const r = spawnSync(process.execPath, ["dist/src/cli.js", "--sage", file], { encoding: "utf8", timeout: 60_000 });
      assert.equal(r.status, 0, code + r.stderr);
      const lines = r.stdout.trimEnd().split("\n");
      const statements = code.match(/^v\d+ = show.*$/gm);
      const count = statements.length;
      assert.ok(count >= 5 && count <= 20);
      assert.equal(lines.length, count, code + r.stdout);
      // Agreement rows from the first Sage 10.10 run.
      if (offset === 1) assert.equal(lines[1], "v1 | 403.42879349273512260839 | exact=952569306307315986419059/2361183241434822606848 | Real Field with 80 bits of precision");
      if (offset === 2) assert.deepEqual(lines.slice(0, 2), ["v0 | 1 | Ring of integers modulo 8", "v1 | ERR ZeroDivisionError"]);
      lines.forEach((line, i) => {
        assert.ok(line.startsWith(`v${i} | `), line);
        assert.match(line, /^v\d+ \| (?:SKIP|ERR \w+|.* \| .+)$/);
        if (line.endsWith("| ERR AttributeError") && missing.has(`${100 + offset}.v${i}`)) return;
        // The fixture rows drawn change whenever a sage-tests/*.sage file is added. Sage 10.10 itself raises IndexError
        // for a digit list shorter than the digits need, such as ZZ(0).digits(2, []).
        if (line.endsWith("| ERR IndexError") && digitList.test(statements[i])) return;
        assert.doesNotMatch(line, /\| ERR (SyntaxError|NameError|RecursionError|IndexError|KeyError|AttributeError)$/);
      });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Sage fuzz: preserve the differing label, class and direction", () => {
  const checks = String.raw`
from gen import generate, render
from run import parse
from triage import actionable, classify, reduce_case, signature
from registry import Statement

p = generate(102)[1]
s = p['v0']
one = "1 | Integer Ring"
assert classify(s, one, one) is None
assert classify(s, one, "1 | Rational Field") == "Silent wrong (parent)"
assert classify(s, one, "2 | Integer Ring") == "Silent wrong (value)"
assert classify(s, "0.500000 | Real Field with 24 bits of precision", "0.500001 | Real Field with 24 bits of precision") == "Silent wrong (last digit)"
assert classify(s, one, "ERR AttributeError") == "Crash/hang"
assert classify(s, one, "ERR NotImplementedError", True) == "Refusal"
assert classify(s, one, "ERR NotImplementedError") == "Error vs value"
assert classify(s, "ERR ValueError", "ERR TypeError") == "Exception type"
assert not actionable("Error vs value", "ERR ValueError")
assert actionable("Error vs value", one)
known = Statement("fields.arccosh", "arccosh(1/2).n()", ())
assert classify(known, "NaN | RR", "1.04719755119660*I | CC") == "Known difference"
assert classify(known, "NaN | RR", "0 | CC") == "Silent wrong (value)"
from registry import Value
uses = Statement("poly.derivative", "({}).derivative()", (Value("ZZ['x']", "v1"),))
assert classify(uses, "4*x + 1 | ZZ['x']", "ERR AttributeError", False,
                {"v1": "2*x^2 + x | ZZ['x']"}, {"v1": "ERR TypeError"}) == "Cascade"
assert classify(uses, "4*x + 1 | ZZ['x']", "ERR AttributeError", False,
                {"v1": "ERR TypeError"}, {"v1": "ERR TypeError"}) == "Crash/hang"
assert not actionable("Cascade", one)
fac = ("1 | <class 'sage.structure.factorization_integer.IntegerFactorization'>", "1 | <class 'sage_all.Factorization'>")
efac = Statement("exact.factor", "factor({})", (Value("ZZ", "12"),))
# (integer factor is not allowlisted: Sagebrush's Factorization lacks .unit())
assert classify(efac, *fac) == "Silent wrong (parent)"
from run import regression
F, P, S = ("<class 'sage.structure.factorization.Factorization'>", "<class '_sage_poly.PolyFactorization'>",
           "<class 'sage_all.Factorization'>")
assert regression(f"3 | {F}", f"3 | {S}", f"3 | {P}", "poly.factor")  # left the allowlisted class
assert not regression(f"3 | {F}", f"3 | {P}", f"3 | {P}", "poly.factor")
assert regression("2 | equal | <class 'int'>", "1 | Integer Ring", "2 | Integer Ring", "fields.hash")
assert regression("2*x | ZZ", "ERR Timeout", "SKIP", "poly.add")
pfac = Statement("poly.factor", "({}).factor()", (Value("ZZ['x']", "ZZ['x']([3,0])"),))
assert classify(pfac, "3 | <class 'sage.structure.factorization.Factorization'>", "3 | <class '_sage_poly.PolyFactorization'>") == "Class name"
assert classify(pfac, "3 | <class 'sage.structure.factorization.Factorization'>", "3 | <class 'sage_all.Factorization'>") == "Silent wrong (parent)"
for fault in ("ERR Timeout", "ERR EnginePanic"):
    assert classify(uses, "4*x + 1 | ZZ['x']", fault, False, {"v1": "2*x^2 + x | ZZ['x']"}, {"v1": "ERR TypeError"}) == "Crash/hang"
assert classify(s, "(0, 0) | <class 'tuple'>", "(0, 0) | <class 'list'>") == "Silent wrong (parent)"
assert classify(s, "{1} | <class 'set'>", "{1} | <class 'frozenset'>") == "Silent wrong (parent)"
assert classify(s, "b'a' | <class 'bytes'>", "b'a' | <class 'bytearray'>") == "Silent wrong (parent)"
assert signature("A", p, one, "ERR X") == signature("A", p, "3 | Integer Ring", "ERR X")
assert signature("A", p, one, "ERR X") != signature("B", p, one, "ERR X")
assert parse(["noise", "v1 | ERR ValueError"], {"v1": s}) == {"v1": "ERR ValueError"}

row = dict(seed=102, sage={"v0": one}, brush={"v0": "ERR TypeError"}, refused=[])
task = reduce_case(row, p, "v0")
q = next(task)
assert list(q) == ["v0"]
q = task.send((row["sage"], row["brush"], []))
try:
    while True:
        # Neither a crash nor the reverse error direction is a valid reduction.
        q = task.send((row["sage"], {"v0": "ERR IndexError"}, []))
        q = task.send((row["brush"], row["sage"], []))
except StopIteration as stop:
    assert stop.value["program"] == render({"v0": s})

# A timeout in a shared trial file retries each CLI expression independently
# while charging just one oracle request per reduction.
import triage
requests = []
def oracle(p):
    requests.append(p)
    return dict.fromkeys(p, one)
def brush(p, tree):
    return ({"v0": "ERR Timeout"} if len(p) > 1 else dict.fromkeys(p, one)), []
triage.brush = brush
trials = [(None, {"v0": s}), (None, {"v4": s})]
assert all(a == b for a, b, _ in triage.evaluate(trials, oracle, None))
assert len(requests) == 2

# A partial last record must be retried. A complete one must not be reissued.
from tempfile import TemporaryDirectory
from pathlib import Path
from types import SimpleNamespace
with TemporaryDirectory() as tmp:
    out = Path(tmp)
    path = out / "cases.jsonl"
    path.write_bytes(b'{"seed": 1, "label": "v0"}\n{"seed":')
    args = SimpleNamespace(out=out, resume=True)
    def remaining(rows, args, pin):
        assert rows[0]["cases"] == ["v1"]
        yield {"seed": 1, "label": "v1"}
    triage.reduce_all = remaining
    rows = [{"seed": 1, "cases": ["v0", "v1"]}]
    cases = list(triage.reductions(rows, args, None))
    assert cases == list(triage.checkpoint(path)) and len(cases) == 2
`;
  const p = spawnSync("python3", ["-c", checks], { encoding: "utf8", cwd: "sage-fuzz" });
  assert.equal(p.status, 0, p.stderr);
});

function fuzzCheck(name: string, checks: string) {
  test("Sage fuzz regression: " + name, () => {
    const setup = `
from gen import generate, render
from registry import Statement, Value
from run import brush
from triage import classify
`;
    const p = spawnSync("python3", ["-c", setup + checks], { encoding: "utf8", cwd: "sage-fuzz" });
    assert.equal(p.status, 0, p.stderr);
  });
}

fuzzCheck("head value and crash behind a parent difference", String.raw`
from contextlib import nullcontext
import run, triage
s = generate(137)[1]["v10"]
assert s.expr == "len({RealField(53)(2), ComplexField(80)(2)})"
p = {"v10": s}
ref = "1 | <class 'int'>"
base = "1 | Integer Ring"
def oracle(q):
    return dict.fromkeys(q, ref)
def cli(q, tree=None):
    return dict.fromkeys(q, head if tree == "head" else base), []
run.generate = lambda *_: ("fields", p, None)
run.oracle = lambda _: nullcontext((None, oracle))
run.brush = triage.brush = cli
for head, expected in [(base, []), ("2 | Integer Ring", ["v10"]), ("ERR EnginePanic", ["v10"])]:
    row = run.compare(137, oracle, None, "head")
    assert row["cases"] == expected and not row["leaks"], row
    for n in (1, 2):
        for answer in triage.evaluate([(None, p)] * n, oracle, "head"):
            assert list(answer[1]) == expected, answer
`);

fuzzCheck("lossless real and complex rows", String.raw`
exprs = ["cosh(RealField(53)(9))", "RR(1/3)", "CC(1,2)", "ComplexField(80)(1/3,2/3)",
         "RDF(1)", "CDF(1,2)", "RR('NaN')", "RR('-0.0')"]
p = {f"v{i}": Statement("fields.literal", e, ()) for i,e in enumerate(exprs)}
rows, _ = brush(p)
# Sage 10.10 display and exact components. The CLI cosh differs by one ULP.
rr = " | Real Field with 53 bits of precision"
sage = "4051.54202549259 | exact=2227358783726117/549755813888" + rr
assert rows["v0"] == "4051.54202549259 | exact=8909435134904469/2199023255552" + rr, rows
assert classify(p["v0"], sage, rows["v0"]) == "Silent wrong (value)"
assert rows["v1"] == "0.333333333333333 | exact=6004799503160661/18014398509481984" + rr
assert rows["v2"] == "1.00000000000000 + 2.00000000000000*I | exact=1,2 | Complex Field with 53 bits of precision"
assert rows["v3"] == ("0.33333333333333333333333 + 0.66666666666666666666667*I | exact="
                      "805950546409752783137451/2417851639229258349412352,"
                      "805950546409752783137451/1208925819614629174706176 | Complex Field with 80 bits of precision")
assert rows["v4"] == "1.0 | exact=0x1.0000000000000p+0 | Real Double Field"
assert rows["v5"] == "1.0 + 2.0*I | exact=0x1.0000000000000p+0,0x1.0000000000000p+1 | Complex Double Field"
assert rows["v6"] == "NaN" + rr
assert rows["v7"] == "-0.000000000000000 | exact=-0" + rr
`);

fuzzCheck("hash exception requires verified equality", String.raw`
def pair(a, b):
    return Statement("fields.hash", "len({{{}, {}}})",
                     (Value("ComplexField(80)", a), Value("RealField(80)", b)))
s = pair("ComplexField(80)('-0.0', 1)", "RealField(80)('0.0')")
t = pair("ComplexField(80)(1/3)", "RealField(80)(1/3)")
assert classify(s, "2 | <class 'int'>", "1 | Integer Ring") == "Silent wrong (value)"
rows, _ = brush({"v0": s, "v1": t})
assert rows == {"v0": "2 | Integer Ring", "v1": "1 | equal | Integer Ring"}, rows
assert classify(t, "2 | equal | <class 'int'>", rows["v1"]) == "Known difference"
assert classify(t, "2 | <class 'int'>", rows["v1"]) == "Silent wrong (value)"
`);

fuzzCheck("failed typed binding skips transitive dependents", String.raw`
p = generate(6)[1]
assert p["v2"].expr == "ZZ((10, 9))"
q = {"v2": p["v2"], "v7": p["v7"], "v8": Statement("exact.literal", "ZZ(1)", ()),
     "v9": Statement("exact.+", "{} + 1", (Value("ZZ", "v7"),))}
rows, _ = brush(q)
assert rows == {"v2": "ERR TypeError", "v7": "SKIP", "v8": "1 | Integer Ring", "v9": "SKIP"}, rows
`);

fuzzCheck("double ULP and full precision MP adjacency", String.raw`
s = generate(137)[1]["v0"]
def check(a, b, parent, adjacent):
    group = classify(s, a + " | " + parent, b + " | " + parent)
    assert group == ("Silent wrong (last digit)" if adjacent else "Silent wrong (value)"), group
check("1.0", "1.1", "Real Double Field", False)
check("1.0", "1.0000000000000002", "Real Double Field", True)
check("1.0", "1.0000000000000004", "Real Double Field", False)
check("1.0", "1.1", "Real Field with 53 bits of precision", False)
check("1.00000000000000", "1.00000000000001", "Real Field with 53 bits of precision", True)
check("1.00000", "1.00001", "Real Field with 24 bits of precision", True)
check("1.0 | exact=0x1.0000000000000p+0", "1.0000000000000002 | exact=0x1.0000000000001p+0",
      "Real Double Field", True)
check("1.0 + 2.0*I | exact=0x1.0000000000000p+0,0x1.0000000000000p+1",
      "1.0 + 2.0000000000000004*I | exact=0x1.0000000000000p+0,0x1.0000000000001p+1",
      "Complex Double Field", True)
`);
