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
    for (const [offset, code] of programs.entries()) {
      writeFileSync(file, code);
      const r = spawnSync(process.execPath, ["dist/src/cli.js", "--sage", file], { encoding: "utf8", timeout: 60_000 });
      assert.equal(r.status, 0, code + r.stderr);
      const lines = r.stdout.trimEnd().split("\n");
      const count = code.match(/^v\d+ = show/gm).length;
      assert.ok(count >= 5 && count <= 20);
      assert.equal(lines.length, count, code + r.stdout);
      // Agreement rows from the first Sage 10.10 run.
      if (offset === 1) assert.equal(lines[1], "v1 | 403.42879349273512260839 | Real Field with 80 bits of precision");
      if (offset === 2) assert.deepEqual(lines.slice(0, 2), ["v0 | 1 | Ring of integers modulo 8", "v1 | ERR ZeroDivisionError"]);
      lines.forEach((line, i) => {
        assert.ok(line.startsWith(`v${i} | `), line);
        assert.match(line, /^v\d+ \| (?:ERR \w+|.* \| .+)$/);
        if (line.endsWith("| ERR AttributeError") && missing.has(`${100 + offset}.v${i}`)) return;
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
assert classify(s, "0.500 | RR", "0.501 | RR") == "Silent wrong (last digit)"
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
assert classify(s, *fac) == "Class name" and not actionable("Class name", fac[0])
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
