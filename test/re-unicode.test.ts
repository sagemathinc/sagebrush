import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// re's Unicode rules and complex arithmetic as CPython 3.14's
// (test/re_unicode_cases.py: the correctness review's round-2 hunt at 1c6184e8, PY-1C6-1..5):
// \b \w \s and . by Python's definitions, IGNORECASE's dotted and dotless I,
// \S \W \D inside classes, scoped flags; Annex G products and quotients, and
// mixed real and complex operands.
// The expected output is CPython 3.14.10's on x86-64, recorded (test/re_unicode_cases.out): aarch64's CPython
// rounds some complex quotients differently (its compiler fuses a multiply and an add), and CI's CPython is x86-64's.
const TEST = __dirname + "/../../test/";
test("re's \\b \\w \\s . and IGNORECASE, and complex products and quotients, as CPython 3.14 (PY-1C6-1..5)", () => {
  const want = readFileSync(TEST + "re_unicode_cases.out", "utf8");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + "re_unicode_cases.py"], { encoding: "utf8", maxBuffer: 1 << 26 });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `line ${i + 1}`);
});

// (the recording's provenance: CPython 3.14.10 on x86-64 prints the committed .out)
test("re_unicode_cases.out is what CPython 3.14.10 prints on x86-64", (t) => {
  const v = execFileSync("python3", ["-c", "import sys, platform; print('%d.%d.%d' % sys.version_info[:3], platform.machine())"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10 x86_64") return t.skip(`python3 is ${v}, not the recording's 3.14.10 x86_64`);
  assert.equal(execFileSync("python3", ["-I", TEST + "re_unicode_cases.py"], { encoding: "utf8", maxBuffer: 1 << 26 }), readFileSync(TEST + "re_unicode_cases.out", "utf8"));
});

// What the translation cannot do faithfully it refuses, rather than
// answering differently: scoped L and x flags (they were accepted and
// ignored; a scoped a is supported, test/re_scoped_ascii_cases.py), and IGNORECASE backreferences in ASCII or bytes patterns (no JS
// i flag there, CORR-BD8-1).
test("unsupported scoped flags and ASCII IGNORECASE backreferences are refused (NotImplementedError)", () => {
  const cases = [
    "re.fullmatch(r'(?x:a b)', 'ab')",
    "re.fullmatch(r'(?-x:a)', 'a', re.X)",
    "re.fullmatch(r'(a)\\1', 'aA', re.A | re.I)",
    "re.fullmatch(r'(?P<g>a)(?P=g)', 'aA', re.A | re.I)",
    "re.fullmatch(rb'(a)\\1', b'aA', re.I)",
    "re.fullmatch(r'(?u:\\w)', 'é', re.A)",
    "re.fullmatch(r'(?a)(?u:\\w)', 'é')",
  ];
  const code = ["import re"].concat(cases.map((e) => `try:\n    print(${e})\nexcept Exception as x:\n    print(type(x).__name__)`)).join("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" }).trimEnd().split("\n");
  cases.forEach((e, i) => assert.equal(got[i], "NotImplementedError", e));
  // (and what is supported still works: i, m, s scopes; backreferences with Unicode IGNORECASE)
  const ok = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", "import re\nprint(bool(re.fullmatch(r'(?i:a)(?s:.)(?m:^)?', 'A\\n')), bool(re.fullmatch(r'(a)\\1', 'aA', re.I)), bool(re.fullmatch(r'(?u:\\w)', 'é')))"], { encoding: "utf8" });
  assert.equal(ok, "True True True\n");
});
