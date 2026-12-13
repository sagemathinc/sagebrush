import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const CLI = join(__dirname, "..", "src", "cli.js");
const FUZZ = join(__dirname, "..", "..", "rill-fuzz");

function python(...args: string[]) {
  const r = spawnSync("python3", args, { cwd: FUZZ, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr || String(r.error));
  return r.stdout;
}

test("Rill fuzz replays 50 fixed seeds byte for byte and each runs in a fresh CLI", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-fuzz-"));
  try {
    const first = join(dir, "first");
    const second = join(dir, "second");
    for (const out of [first, second]) python("gen.py", "--seed", "0", "--count", "50", "--out", out);
    for (let i = 0; i < 50; i++) {
      for (const suffix of ["R", "ast.json", "ops.json"]) {
        const name = `0-${i}.${suffix}`;
        assert.deepEqual(readFileSync(join(first, name)), readFileSync(join(second, name)), name);
      }
    }
    python("run.py", first, "--out", dir, "--rill-only", "--rill",
      `test="${process.execPath}" "${CLI}" --rill`, "-j", "2");
    const lines = readFileSync(join(dir, "results.jsonl"), "utf8").trim().split("\n");
    assert.equal(lines.length, 50);
    for (const line of lines) {
      const row = JSON.parse(line);
      const out = row.engines.test;
      const detail = `seed ${row.seed}\n${row.source}\n${out.stderr}`;
      assert.equal(row.diff.test, "Unchecked", detail);
      assert.equal(row.reference, null);
      assert.ok(!out.timeout && [0, 1].includes(out.status), detail);
      assert.doesNotMatch(out.stdout + out.stderr, /Traceback|internal error/i, detail);
      if (out.status) assert.match(out.stderr, /Error/, detail);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Rill fuzz draws every registered operation across seeds 0 through 1999", () => {
  const missing = python("-c", `
from gen import generate, operations, REGISTRY, render, EPILOGUE
from shrink import valid
drawn = set()
files = 0
for seed in range(2000):
    body = generate(seed)
    ops = operations(body)
    assert valid(body)
    io = any(REGISTRY[n]["area"] == "File I/O" for n in ops)
    assert 5 <= len(body) + io <= 25
    assert render(body).rstrip().endswith(EPILOGUE) == io
    files += io
    drawn.update(ops)
assert 400 < files < 600, files
print(", ".join(sorted(set(REGISTRY) - drawn)))
`).trim();
  assert.equal(missing, "", `never drawn: ${missing}`);
});

test("Rill fuzz minimizes a planted predicate through bindings, vectors and optional arguments", () => {
  python("-c", `
from gen import Generator, literal, render
from shrink import minimize
g = Generator(11)
source = g.draw("integer")
source["args"][0]["vector"] = [literal(n, "integer") for n in ["5L", "3L", "2L"]]
call = g.draw("sort")
call["args"] = [{"var":"v", "type":"integer"}]
call["options"] = {"decreasing":literal("TRUE")}
body = [{"expr":g.draw("print")}, {"expr":source, "bind":"v"}, {"expr":call}]
def planted(candidate):
    code = render(candidate)
    return "sort(" in code and "3L" in code
small, attempts = minimize(body, planted)
assert render(small) == "sort(3L)\\n", render(small)
assert 0 < attempts <= 300
assert minimize(body, lambda c: False, limit=2) == (body, 2)
`);
});

test("Rill fuzz distinguishes refusal, missing files, failures and differences in values", () => {
  python("-c", String.raw`
from triage import action, classify, normalize, signature, refusal_op
from run import check_maps
from pathlib import Path
def side(code=0, err="", **fields):
    return dict(dict(status=code, stdout="", stderr=err, normalized=normalize(err),
                     files={}, listing=None, timeout=False), **fields)
ok = side()
err = side(1, "Error in f(1) : bad\nExecution halted\n")
assert classify(err, side(1, "Error in g() : \n  bad\n")) == "Match"
assert classify(err, side(1, "Error: other\n")) == "Error text"
assert normalize("Warning message:\nIn f() : bad\n") == "Warning message:\nWarning: bad\n"
for text in ["Error: Sagebrush's R doesn't support split yet",
             'Error in split(x) : \n  could not find function "split" (R has it: not implemented in Sagebrush yet)']:
    assert classify(ok, side(1, text)) == "Refusal"
    assert refusal_op(["split","print"], text) == "split"
assert classify(ok, side(1, "Error: not supported")) == "Error vs value"
assert action(classify(err, ok), err) == "backlog"
assert classify(side(files={"a":"x"}), ok) == "Data loss"
assert classify(ok, side(timeout=True)) == "Crash"
assert classify(ok, side(1, "Traceback (most recent call last):")) == "Crash"
assert classify(ok, side(1, "Internal error")) == "Crash"
def sig(n, ops):
    out = side(stdout=str(n))
    assert classify(ok, out) == "Silent wrong"
    return signature("Silent wrong", ops, ok, out)
assert sig(1, ["a","b","a"]) == sig(45, ["b","a"]) != sig(1, ["a"])
prefix = Path.cwd() / "pin"
maps = ["0 r--p 0 0 1 " + str(prefix / n) for n in ["libc.so.6","libm.so.6","LC_CTYPE"]]
check_maps("\n".join(maps), prefix)
for broken in [maps[:-1], maps+[maps[0].replace("pin/", "pins/")]]:
    try:
        check_maps("\n".join(broken), prefix)
    except ValueError:
        continue
    raise AssertionError("accepted unpinned mappings")
`);
});

test("Rill fuzz records file changes, groups repeats and suppresses known drafts", () => {
  python("-c", String.raw`
import json, sys, tempfile
from pathlib import Path
from run import execute
from triage import classify, triage
def file_result(data):
    script = "from pathlib import Path; p=Path('a'); assert not p.exists(); p.write_text(" + repr(data) + ")"
    return execute([sys.executable, "-c", script], "")
a, b = file_result("abc"), file_result("abd")
assert a["status"] == b["status"] == 0 and a["files"]["a"]["size"] == 3
assert a["files"]["a"]["sha256"] != b["files"]["a"]["sha256"]
a["provenance"] = {"fixture":True}
row = dict(reference=a, engines={"track":b}, diff={"track":classify(a,b)}, source="1L\n",
           commits={"track":"fixture"}, maps_checked=False, ops=["integer"])
with tempfile.TemporaryDirectory() as d:
    root = Path(d)
    results = root / "results.jsonl"
    results.write_text("".join(json.dumps(dict(row,seed=n))+"\n" for n in (1,2)))
    triage(results, root, set(), .25)
    draft, = (root / "issues").glob("*.md")
    assert "Seen 2" in draft.read_text()
    summary = (root / "summary.txt").read_text().splitlines()
    assert len(summary) == 1 and "Data loss 1" in summary[0] and "$0.25" in summary[0]
    again = root / "again"
    triage(results, again, {draft.stem}, None)
    assert not list((again / "issues").glob("*.md"))
    assert "seen again" in (again / "report.md").read_text()
`);
});
