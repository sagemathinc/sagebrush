import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The SyntaxWarning for an invalid escape sequence in a str or bytes literal ("\z", an octal escape past \377), as
// CPython 3.14.10 gives it from compile(), exec(), eval(), ast.literal_eval and an imported module (issue #6535): its
// message, filename and line, once per literal, and the SyntaxError in its place under an "error" filter.
// test/syntax_warning_escapes_cases.py; its .out is CPython 3.14.10's (python3 -I).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/syntax_warning_escapes_cases.py");
const OUT = join(ROOT, "test/syntax_warning_escapes_cases.out");

test("invalid escape sequences warn as CPython 3.14.10's", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 100, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `syntax_warning_escapes_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("syntax_warning_escapes_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// (a script's own literal: shown on stderr at its line before the script runs, as `python3 -c` shows it)
test("a script's invalid escape is shown on stderr at its line", () => {
  const p = spawnSync(process.execPath, [CLI, "-c", "x = 1\nprint('\\d+')"], { encoding: "utf8" });
  assert.equal(p.status, 0);
  assert.equal(p.stdout, "\\d+\n");
  assert.equal(p.stderr, `<string>:2: SyntaxWarning: "\\d" is an invalid escape sequence. Such sequences will not work in the future. Did you mean "\\\\d"? A raw string is also an option.\n`);
});

// (review of #11101) a program's own `warnings` module beside the script, without warn_explicit: the script still
// compiles, its warning shown on stderr by the default filters, as CPython's compiler shows it through its C _warnings
test("a script beside its own warnings module still compiles and warns", () => {
  const dir = mkdtempSync(join(tmpdir(), "sbx-6535-"));
  try {
    writeFileSync(join(dir, "warnings.py"), "CHECK = 42\n");
    writeFileSync(join(dir, "s.py"), "print('\\d+')\n");
    const p = spawnSync(process.execPath, [CLI, join(dir, "s.py")], { encoding: "utf8", cwd: dir });
    assert.equal(p.status, 0, p.stderr);
    assert.equal(p.stdout, "\\d+\n");
    assert.equal(p.stderr, `${join(dir, "s.py")}:1: SyntaxWarning: "\\d" is an invalid escape sequence. Such sequences will not work in the future. Did you mean "\\\\d"? A raw string is also an option.\n`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (review of #11101) each warning costs the same however long the source: four times the literals, ignored, take
// about four times as long to compile (each warning had split the whole source into its lines)
test("ignored invalid-escape warnings compile in time linear in their number", () => {
  const src = String.raw`
import time, warnings
warnings.simplefilter("ignore", SyntaxWarning)
def t(n):
    s = "x = '\\d'\n" * n
    a = time.perf_counter()
    compile(s, "big", "exec")
    return time.perf_counter() - a
t(2000)
small = min(t(3000) for _ in range(3))
big = min(t(12000) for _ in range(3))
print(big / small < 9, round(big / small, 1))
`;
  const out = execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" });
  assert.match(out, /^True /, out);
});

// (review of #11101, round 2) the same on one long line, and for f-string parts' "\{": a warning's text and offsets
// are found only if it is made an error (each had read the whole line)
test("ignored invalid-escape warnings on one line, and f-string brace escapes, compile in linear time", () => {
  const src = String.raw`
import time, warnings
warnings.simplefilter("ignore", SyntaxWarning)
def t(n, brace):
    s = "f'" + "\\{{a" * n + "'" if brace else "x='\\z';" * n
    a = time.perf_counter()
    compile(s, "big", "exec")
    return time.perf_counter() - a
for brace in (False, True):
    t(2000, brace)
    small = min(t(3000, brace) for _ in range(3))
    big = min(t(12000, brace) for _ in range(3))
    print(big / small < 9, round(big / small, 1))
`;
  const out = execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" });
  assert.match(out, /^True .*\nTrue /, out);
});

// (review of #11101, round 2) "single" mode: an error past the first statement (a later statement's, which CPython's
// parser never reads) doesn't release that statement's warnings, nor is one of them made the error; CPython 3.14.10
// gives no warning here (its error, "multiple statements" on line 1, isn't Sagebrush's yet: it was "invalid syntax"
// on line 3 before these warnings too)
test("single mode: a later statement's error releases no warning of a later statement", () => {
  const src = String.raw`
import warnings
for f in ("always", "error"):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter(f, SyntaxWarning)
        try:
            compile("pass\n'\\z'\n1 +\n", "<input>", "single")
        except SyntaxError as e:
            print(f, "escape" in e.msg, e.lineno != 2, [x.lineno for x in w])
`;
  const out = execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" });
  assert.equal(out, "always False True []\nerror False True []\n");
});
