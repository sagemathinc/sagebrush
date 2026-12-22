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
      assert.ok(!out.timeout && out.status === 0, detail);
      assert.ok(out.startup > 0 && out.execution >= 0, detail);
      assert.ok(Math.abs(out.startup + out.execution - out.seconds) < 1e-6);
      assert.equal(row.first_difference.test, null);
      assert.ok(row.statements.test.every(s => ["Unchecked", "Refusal"].includes(s.cls)), detail);
      assert.doesNotMatch(out.stdout + out.stderr, /Traceback|internal error/i, detail);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Rill fuzz draws every operation and guards computed bindings across seeds 0 through 1999", () => {
  const missing = python("-c", `
from gen import generate, operations, REGISTRY, units, ATOMS, walk
from shrink import valid
drawn = set()
files = reused = 0
for seed in range(2000):
    body = generate(seed)
    ops = operations(body)
    assert valid(body)
    io = any(REGISTRY[n]["area"] == "File I/O" for n in ops)
    steps = list(units(body))
    assert 5 <= len(body) == len(steps) <= 25
    computed = set()
    attached = False
    for stmt, (op, line) in zip(body, steps):
        assert op == stmt["expr"]["op"]
        if REGISTRY[op]["area"] == "dplyr" and not attached:
            assert line.startswith("{ suppressPackageStartupMessages(library(dplyr)); "), (seed, line)
            attached = True
        uses = computed.intersection(n.get("var") for n in walk(stmt["expr"]))
        if uses:
            reused += 1
            guard = " && ".join(f'exists("{v}")' for v in sorted(uses))
            assert f"if ({guard}) " in line and " else invisible(NULL)" in line, (seed, line)
        if "bind" in stmt and op not in ATOMS:
            computed.add(stmt["bind"])
    files += io
    drawn.update(ops)
assert 400 < files < 600, files
assert reused / 2000 >= 3, reused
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
assert render(small).splitlines()[-1] == ".rf_stmt(1, quote(sort(3L)))", render(small)
assert 0 < attempts <= 300
assert minimize(body, lambda c: False, limit=2) == (body, 2)
assert minimize(body, lambda c: True, until=0) == (body, 0)
`);
});

test("Rill fuzz distinguishes refusal, missing files, failures and differences in values", () => {
  python("-c", String.raw`
from triage import action, classify, normalize, signature, refusal_op
from run import check_maps
from pathlib import Path
def side(code=0, err="", **fields):
    return dict(dict(status=code, stdout="", stderr=err, normalized=normalize(err),
                     files={}, timeout=False), **fields)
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

test("Rill fuzz counts statements downstream of a refusal as Dependent, and refused file writes as Refusal", () => {
  python("-c", String.raw`
from triage import compare, normalize
def run(blocks, files=None):
    out = "".join("\n#%d BEGIN\n%s\n#%d END\n" % (i, b, i) for i, b in enumerate(blocks, 1))
    err = "".join("\n#%d BEGIN\n%s\n#%d END\n" % (i, e, i) for i, e in enumerate(
        ['could not find function "xor" (R has it: not implemented in Sagebrush yet)' if "ERROR" in b else "" for b in blocks], 1))
    return dict(status=0, stdout=out, stderr=err, normalized=normalize(err), files=files or {}, timeout=False)
# 1: v0 <- xor(...) refused on Rill; 2: guarded v1 <- v0 (prints nothing on both, binds on R only);
# 3: guarded v1 + 1 (R prints, Rill skips); 4: unrelated 1 + 1 differs (a real silent wrong).
flow = [({"v0"}, set(), {"a.txt"}), ({"v1"}, {"v0"}, set()), (set(), {"v1"}, set()), (set(), set(), set())]
ops = ["xor", "assign", "+", "+"]
ref = run(["", "", "[1] 2", "[1] 2"])
rill = run(["\n#1 ERROR simpleError", "", "", "[1] 3"])
cls, first, view = compare(ref, rill, ops, flow)
assert [v["cls"] for v in view] == ["Refusal", "Match", "Dependent", "Silent wrong"], view
assert view[2]["action"] == "count" and view[3]["action"] == "bug" and cls == "Silent wrong"
# Without the dataflow, the guarded skip would be reported as a bug of "+".
assert [v["cls"] for v in compare(ref, rill, ops)[2]][2] == "Silent wrong"
# A file R wrote is missing because Rill refused the writer (statement 1 does
# file I/O): Refusal, not Data loss.
ref_f = run(["", "[1] 2", "", ""], {"a.txt": {"size": 2, "sha256": "x"}})
rill_f = run(["\n#1 ERROR simpleError", "[1] 2", "", ""])
assert compare(ref_f, rill_f, ops, flow)[0] == "Refusal"
# ...but an independent wrong result in the same program is still the program's class (Codex, #14680).
rill_fw = run(["\n#1 ERROR simpleError", "[1] 2", "", "[1] 3"])
assert compare(ref_f, rill_fw, ops, flow)[0] == "Silent wrong"
# A refusal that writes no file (file.exists, list.files, ...) doesn't excuse a
# missing file, nor does a refused writer of a different file (Codex, #14680).
nofile = [(b, r, set()) for b, r, _ in flow]
assert compare(ref_f, rill_f, ops, nofile)[0] == "Data loss"
def first(writes):
    return [(b, r, writes if i == 0 else w) for i, (b, r, w) in enumerate(flow)]
assert compare(ref_f, rill_f, ops, first({"b.txt"}))[0] == "Data loss"
# A refused writer that names the file, or names no literal path, excuses it;
# so does one naming the file's directory, but not a mere prefix.
for writes in ({"a.txt"}, {"*"}):
    assert compare(ref_f, rill_f, ops, first(writes))[0] == "Refusal", writes
from gen import file_writes
# Writers are found in the rendered statement, templated blocks included; readers write nothing.
assert file_writes('writeLines("a", "rows.csv")') == {"a", "rows.csv"}
assert file_writes('{ write.csv(d,".hidden",row.names=FALSE); read.csv(".hidden") }') == {".hidden"}
assert file_writes('cat(c(1, 2),file="o.txt")') == {"o.txt"} and file_writes('cat(c(1, 2), sep=" ")') == set()
assert file_writes('file.exists("data")') == set() == file_writes('readLines("data")') == file_writes('list.files()')
assert file_writes('writeLines(v1, con)') == {"*"}
ref_d = run(["", "[1] 2", "", ""], {"d/x.bin": {"size": 1, "sha256": "y"}})
assert compare(ref_d, rill_f, ops, first({"d"}))[0] == "Refusal"
assert compare(ref_d, rill_f, ops, first({"dx"}))[0] == "Data loss"
ref_ok = run(["", "[1] 2", "", ""], {"a.txt": {"size": 2, "sha256": "x"}})
assert compare(ref_ok, run(["", "[1] 2", "", ""]), ops, flow)[0] == "Data loss"
`);
});

test("Rill fuzz reports each independent statement difference, so a known one never hides a new one", () => {
  python("-c", String.raw`
import json, tempfile
from pathlib import Path
from triage import compare, normalize, reportable, triage
def run(blocks):
    out = "".join("\n#%d BEGIN\n%s\n#%d END\n" % (i, b, i) for i, b in enumerate(blocks, 1))
    err = "".join("\n#%d BEGIN\n\n#%d END\n" % (i, i) for i in range(1, len(blocks) + 1))
    return dict(status=0, stdout=out, stderr=err, normalized=normalize(err), files={}, timeout=False)
ops = ["%%", "/"]
ref, out = run(["[1] 2", "[1] 2.5"]), run(["[1] -1", "[1] 2"])
cls, first, view = compare(ref, out, ops, [(set(), set(), set())] * 2)
row = dict(seed=7, source="-7L %% 3L\n5L / 2L\n", ops=ops, body=None, reference=dict(ref, provenance=None),
           engines={"track": out}, diff={"track": cls}, first_difference={"track": first},
           statements={"track": view}, commits={}, maps_checked=False)
found = reportable(row, "track")
assert [f[1] for f in found] == ["Silent wrong", "Silent wrong"] and len({f[0] for f in found}) == 2, found
d = Path(tempfile.mkdtemp())
(d / "r.jsonl").write_text(json.dumps(row) + "\n")
triage(d / "r.jsonl", d / "out", {found[0][0]}, None)
drafts = sorted(p.stem for p in (d / "out" / "issues").glob("*.md"))
assert drafts == [found[1][0]], drafts
`);
});

test("Rill fuzz: a file() connection writes only when opened for writing; a reworded warning taints nothing", () => {
  python("-c", String.raw`
from gen import file_writes
from triage import compare, normalize
# #15184 (seed 1910): a read-only connection writes nothing, so it can't excuse a missing file.
assert file_writes('{ con <- file("data"); close(con) }') == set()
assert file_writes('readLines(file("data"))') == set()
assert "data" in file_writes('{ con <- file("data","a"); close(con) }')
assert "rows.csv" in file_writes('{ con <- file("rows.csv"); open(con,"a"); close(con) }')
assert "d" in file_writes('x <- file("d", open = "w")')
# An Error text producer (same value, reworded warning) binds the same value on both
# sides: a later wrong value that reads it is still Silent wrong, not Dependent.
def side(blocks, errs):
    out = "".join("\n#%d BEGIN\n%s\n#%d END\n" % (i, b, i) for i, b in enumerate(blocks, 1))
    err = "".join("\n#%d BEGIN\n%s\n#%d END\n" % (i, e, i) for i, e in enumerate(errs, 1))
    return dict(status=0, stdout=out, stderr=err, normalized=normalize(err), files={}, timeout=False)
ref = side(["\n#1 WARNING simpleWarning", "[1] 2"], ["NaNs produced", ""])
rill = side(["\n#1 WARNING simpleWarning", "[1] 3"], ["NaNs were produced", ""])
cls, first, view = compare(ref, rill, ["sqrt", "+"], [({"v0"}, set(), set()), (set(), {"v0"}, set())])
assert [v["cls"] for v in view] == ["Error text", "Silent wrong"], view
assert cls == "Silent wrong"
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

test("Rill fuzz keeps globals and autoprints after errors and muffled warnings", () => {
  python("-c", String.raw`
import json, os, sys
from pathlib import Path
from types import SimpleNamespace
from gen import literal
from run import evaluate
from triage import compare, statements
args = SimpleNamespace(engines={"test":sys.argv[1:]}, commits={}, provenance_check=False, oracle=None)
body = [{"expr":literal(line)} for line in [
    "v0 <- 41L", 'stop("top level failure")', "sqrt(-1)", "v0+1L", 'cat("tail")', "print(2L)"]]
row = evaluate(args, body, 0)
assert ".rf_stmt(2, quote(stop(\"top level failure\")))" in row["source"]
assert "withVisible(eval(expr, envir=.GlobalEnv))" in row["source"]
assert "withCallingHandlers(" in row["source"] and 'invokeRestart("muffleWarning")' in row["source"]
# R 4.5.3 recorded condition and value rows.
def recorded(area, name):
    data = json.loads((Path("../rill-tests") / area / "test_1.out.json").read_text())
    return next(case for case in data["cases"] if case["id"] == name)
error = recorded("heldout/a1", "cond-12")
warning = recorded("math", "math-sqrt-negative-warns")
def check(side):
    assert 0 < side["startup"] < side["seconds"] and side["execution"] > 0
    cells = statements(side)
    assert len(cells) == 6, side
    assert cells[1]["stdout"] == ""
    assert cells[2]["stdout"] == "\n#2 ERROR simpleError\n"
    assert error["stderr"] == "Error: " + cells[2]["stderr"] + "Execution halted\n"
    assert cells[3]["stdout"] == "\n#3 WARNING simpleWarning\n" + warning["stdout"]
    assert warning["stderr"] == "Warning message:\nIn sqrt(-1) : " + cells[3]["stderr"]
    assert cells[4]["stdout"] == "[1] 42\n"
    assert cells[5]["stdout"] == "tail" and cells[6]["stdout"] == "[1] 2\n"
    assert all(not cells[i]["stderr"] for i in [1,4,5,6])
actual = row["engines"]["test"]
check(actual)
# Change only the class on the two corpus-backed conditions.
specific = dict(actual, stdout=actual["stdout"].replace("simpleError", "customError")
                                             .replace("simpleWarning", "customWarning"))
cls, first, view = compare(specific, actual, ["assign","stop","sqrt","+","cat","print"])
assert cls == "Error text" and first == 2
assert [s["action"] for s in view[1:3]] == ["backlog", "backlog"]
if os.getenv("RILL_FUZZ_RSCRIPT"):
    args.oracle = [os.environ["RILL_FUZZ_RSCRIPT"], "--vanilla", "-"]
    row = evaluate(args, body, 0)
    check(row["reference"])
    assert row["diff"]["test"] == "Match", row
`, process.execPath, CLI, "--rill");
});

test("Rill fuzz maps anonymous and nested refusals to statements and preserves later bugs", () => {
  python("-c", String.raw`
import json, tempfile
from pathlib import Path
from triage import compare, decision, group_signature, triage
def side(values, messages):
    def frame(items):
        return "".join(f"\n#{i} BEGIN\n{s}\n#{i} END\n" for i,s in enumerate(items,1))
    return dict(stdout=frame(values), stderr=frame(messages), normalized=frame(messages),
                files={}, status=0, timeout=False, provenance={})
ops = ["integer","&&","rpois","stop","sort"]
ref = side(["", "TRUE", "1", "\n#4 ERROR simpleError\n", "2"], ["","","","bad\n",""])
out = side(["", "\n#2 ERROR simpleError\n", "\n#3 ERROR simpleError\n", "\n#4 ERROR simpleError\n", "3"],
           ["", "Sagebrush's R doesn't support this argument yet\n",
            'could not find function "set.seed" (R has it: not implemented in Sagebrush yet)\n', "other\n", ""])
cls, first, view = compare(ref, out, ops)
assert first == 2 and cls == "Silent wrong"
assert [s["cls"] for s in view] == ["Match","Refusal","Refusal","Error text","Silent wrong"]
assert view[3]["action"] == "backlog"
assert compare(ref, ref, ops)[:2] == ("Match", None)
assert compare(None, out, ops)[2][1]["cls"] == "Refusal"
assert compare(None, out, ops + ["sort"])[0] == "Crash"
error, value = side(["\n#1 ERROR simpleError\n"], ["bad"]), side(["1"], [""])
def condition(kind, cls, message="bad", printed=""):
    return side([f"\n#1 {kind} {cls}\n" + printed], [message])
for kind in ("ERROR", "WARNING"):
    custom = condition(kind, "custom")
    simple = "simple" + kind.title()
    for other in [condition(kind, simple), condition(kind, "custom", "other"), condition(kind, simple, "other")]:
        result, index, cells = compare(custom, other, ["stop"])
        assert (result, index, cells[0]["action"]) == ("Error text", 1, "backlog")
warn = condition("WARNING", "custom", printed="1")
assert compare(warn, condition("WARNING", "simpleWarning", printed="2"), ["sqrt"])[0] == "Silent wrong"
assert compare(warn, value, ["sqrt"])[0] == "Silent wrong"
missing = side(["\n#1 ERROR simpleError\n"], ['could not find function "left_join"\n'])
assert compare(value, missing, ["left_join"])[0] == "Refusal"
assert compare(value, missing, ["other"])[0] == "Error vs value"
for a,b,expected in [(error,value,"backlog"),(value,error,"bug")]:
    kind, _, details = compare(a,b,["stop"])
    assert kind == "Error vs value"
    assert decision(dict(diff={"t":kind}, statements={"t":details}, reference=a), "t") == expected
row = dict(seed=9, source="fixture", ops=ops, reference=ref, engines={"t":out}, diff={"t":cls},
           first_difference={"t":first}, statements={"t":view}, commits={}, maps_checked=False)
changed = dict(out, stdout=out["stdout"].replace("3\n#5 END","wrong\n#5 END"))
assert group_signature(row, "t") != group_signature(dict(row, engines={"t":changed}), "t")
with tempfile.TemporaryDirectory() as temp:
    dest = Path(temp)
    results = dest / "results.jsonl"
    results.write_text(json.dumps(row)+"\n")
    triage(results, dest, set(), None)
    report = (dest / "report.md").read_text()
    assert "3/5 (60.00%)" in report
    assert "unattributed" not in report
    assert all(f"t · \x60{op}\x60 · 1" in report for op in ("&&","rpois"))
    detail = json.loads((dest / "statements.jsonl").read_text())
    assert detail["first_difference"] == 2 and detail["statements"] == view
`);
});

test("Rill fuzz compares post-exit manifests and detects dropped, changed and extra files", () => {
  python("-c", String.raw`
import hashlib, json, os, sys
from pathlib import Path
from run import CELLS, execute
from triage import action, compare
from gen import literal, render
# Extend the recorded cat-file-effect case with a hidden binary file.
data = json.loads(Path("../rill-tests/core/test_2.out.json").read_text())
printed = next(c["stdout"] for c in data["cases"] if c["id"] == "cat-file-effect")
# Leave both writes buffered and open until the child exits.
def child(files):
    code = f"""
import sys
from pathlib import Path
Path("dir").mkdir()
print("\\n#1 BEGIN\\n" + {printed!r} + "\\n#1 END")
print("\\n#1 BEGIN\\n\\n#1 END", file=sys.stderr)
"""
    for i, (name, data) in enumerate(files):
        code += f"f{i} = open({name!r}, 'wb'); f{i}.write({data!r})\n"
    out = execute([sys.executable, "-"], code)
    assert out["status"] == 0, out
    return out
files = [("out.txt", b"2"), ("dir/.hidden", b"x\x00y")]
ref = child(files)
manifest = {name:dict(size=len(data), sha256=hashlib.sha256(data).hexdigest()) for name,data in files}
assert list(ref["files"]) == ["dir/.hidden", "out.txt"]
assert ref["files"] == manifest
assert compare(ref, child(reversed(files)), ["cat.file"])[0] == "Match"
program = '{ x <- 1; cat(x <- 2, file="out.txt"); dir.create("dir"); writeBin(as.raw(c(120,0,121)), "dir/.hidden"); x }'
if os.getenv("RILL_FUZZ_RSCRIPT"):
    ref = execute([os.environ["RILL_FUZZ_RSCRIPT"], "--vanilla", "-"], render([{"expr":literal(program)}]), True)
    assert ref["files"] == manifest
# Exercise the real Rill cell path too. Simulate an adapter that persists
# only the first write. The rest of the statement was refused, so the missing
# file is a refusal's effect (a coverage gap); a changed file is still Data loss.
script = "statements = " + json.dumps([program]) + "\n" + CELLS
script += '\nwith open("out.txt", "wb") as f:\n    f.write(b"2")\n'
dropped = execute(sys.argv[1:], script)
assert dropped["files"] == {"out.txt":manifest["out.txt"]}, dropped
assert compare(ref, dropped, ["cat.file"])[0] == "Refusal"
script2 = script.replace('f.write(b"2")', 'f.write(b"3")')
changed = execute(sys.argv[1:], script2)
assert compare(ref, changed, ["cat.file"])[0] == "Data loss", changed["files"]
extra = [("extra", b"")]
for mutant, expected in [(files[:1], "Data loss"), (files[:1]+extra, "Data loss"),
                         ([("out.txt", b"3"), files[1]], "Data loss"), (files+extra, "file-extra")]:
    cls, first, view = compare(ref, child(mutant), ["cat.file"])
    assert (cls, first, action(cls, ref)) == (expected, None, "bug")
    assert view[0]["cls"] == "Match"
`, process.execPath, CLI);
});

test("Rill fuzz skips failed bindings, reuses live values and loads dplyr before guarded verbs", () => {
  python("-c", String.raw`
import json, os, sys
from pathlib import Path
from types import SimpleNamespace
from gen import Generator, literal
from run import evaluate
from triage import statements
def recorded(area, name):
    data = json.loads((Path("../rill-tests") / area / "test_1.out.json").read_text())
    return next(case for case in data["cases"] if case["id"] == name)
g = Generator(0)
skip = g.draw("filter")
skip["args"][0] = {"var":"x", "type":"frame", "guard":True}
live = g.draw("filter")
live["args"] = [{"var":"y", "type":"frame", "guard":True}, literal("x > 1")]
body = [{"bind":"x", "expr":literal('stop("top level failure")')},
        {"bind":"y", "expr":literal('data.frame(x=c(3,1,2,NA),y=c("b","a","c","d"))')},
        {"expr":literal('exists("x")')}, {"expr":literal('exists("y")')},
        {"bind":"z", "expr":skip}, {"expr":literal('exists("z")')},
        {"expr":live}, {"expr":g.draw("left_join")}]
oracle = [os.environ["RILL_FUZZ_RSCRIPT"], "--vanilla", "-"] if os.getenv("RILL_FUZZ_RSCRIPT") else None
args = SimpleNamespace(engines={"test":sys.argv[1:]}, commits={}, provenance_check=False, oracle=oracle)
row = evaluate(args, body, 0)
assert row["source"].count("suppressPackageStartupMessages(library(dplyr))") == 1
assert 'if (exists("x")) z <- filter(x,' in row["source"]
flags = recorded("env", "env-ls-rm-exists")["stdout"].splitlines(keepends=True)
for side in [row["engines"]["test"]] + ([row["reference"]] if oracle else []):
    cells = statements(side)
    assert cells[1]["status"] == 1
    assert [cells[i]["stdout"] for i in [3,4,5,6]] == [flags[1],flags[2],"",flags[1]], cells
    assert cells[7]["stdout"] == recorded("dplyr", "filter-data-frame")["stdout"], cells
    assert not any(cells[i]["stderr"] for i in range(2,8))
last = row["statements"]["test"][-1]
if statements(row["engines"]["test"])[8]["stderr"].strip() == 'could not find function "left_join"':
    assert last["cls"] == "Refusal" and last["op"] == "left_join"
if oracle:
    assert statements(row["reference"])[8]["status"] == 0
`, process.execPath, CLI, "--rill");
});
