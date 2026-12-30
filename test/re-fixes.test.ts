import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// python-re-fixes (the correctness review's A22-A26): CPython's answers, compared with
// CPython 3.14 itself; and the patterns refused where JS's RegExp and sre
// would answer differently
const TEST = __dirname + "/../../test/";
const run = (file: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + file], { encoding: "utf8" }).split("\n");

test("re as CPython's: parse errors and their positions, fix_flags, repeats that can match nothing, must_advance, lastindex (re_fixes_cases.py)", () => {
  const want = execFileSync("python3", [TEST + "re_fixes_cases.py"], { encoding: "utf8" }).split("\n");
  const got = run("re_fixes_cases.py");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `re_fixes_cases.py line ${i + 1}`);
});

test("re refuses, saying what, the patterns JS's RegExp would answer otherwise than CPython (re_fixes_refusals.py)", () => {
  const REF = (g: number) => `a reference to group ${g}, which may not have matched at that point, is not supported yet (CPython's match fails there, JavaScript's matches the empty string)`;
  const IN = (g: number) => `group ${g} may not match in every repetition of the repeated part of the pattern around it, and Sagebrush cannot keep its earlier match as CPython does: such a group is not supported yet`;
  const EMPTY = "repeating a part of the pattern that can match the empty string before it tries to match text (such as (?:|a)* or (a*?)*) is not supported yet";
  assert.deepEqual(run("re_fixes_refusals.py"), [
    `(a)?b\\1 NotImplementedError: ${REF(1)}`,
    `(a|(b))\\2 NotImplementedError: ${REF(2)}`,
    `(a|(b))+ NotImplementedError: ${IN(2)}`,
    `(?:(a)|b)* NotImplementedError: ${IN(1)}`,
    `(?:|a)* NotImplementedError: ${EMPTY}`,
    `(a*?)* NotImplementedError: ${EMPTY}`,
    "(a?){1,3} NotImplementedError: a group inside a part of the pattern that can match the empty string and repeats a bounded number of times ({m,n} with n > m + 1) is not supported yet",
    "(a?)*\\1 NotImplementedError: a reference to group 1, which is inside a repeated part of the pattern that can match the empty string, is not supported yet",
    "(?<=(\\b)*)a NotImplementedError: inside a look-behind, repeating a part of the pattern that can match the empty string is not supported yet",
    "",
  ]);
});

// The analysis is linear in the pattern and never expands a repeat's
// count (the hardening review's HARD-079-1): in a small heap, at once.
// The heap is what a program that does nothing keeps (measured here, after
// a full collection) and 36 MB more. When this test was made the heap was
// 48 MB and such a program kept 11.6 MB; it has grown since (18.6 MB on
// Dec 27), and that growth isn't what this test is about: the analysis has
// the same 36 MB as it had then
const ANALYSIS_MB = 36;
test("re's analysis of a pattern is linear in it, whatever its repeat counts (HARD-079-1)", () => {
  const { spawnSync } = require("node:child_process");
  const code = [
    "import re, time",
    "t = time.perf_counter()",
    "for p in ['(?:a?){4294967294}', '(?:a?){4294967294,}', '(?:a?b?){1000000000,}', '(?:){0,1}' * 20000, '(?:' * 200 + '(a)' + ')+' * 200 + r'\\1', '(?:(x)|y)?' * 3000, '|'.join('w%d' % i for i in range(100000)), ''.join('(a)' for i in range(20000)) + r'\\20000']:",
    "    print(re.compile(p).groups)",
    "print(time.perf_counter() - t < 20)",
    // (a nest of rewritten repeats, each doubling: refused as it is
    // written, not after; references deep in optional parts, O(1) each)
    "p = '(a?)'",
    "for _ in range(60): p = '(?:' + p + '){1,2}'",
    "try: re.compile(p)",
    "except NotImplementedError as e: print('NotImplementedError', e)",
    "print(re.compile('(a)' + '(?:' * 200 + r'\\1' * 20000 + ')?' * 200).groups)",
    "print(time.perf_counter() - t < 20)",
  ].join("\n");
  const cli = __dirname + "/../src/cli.js";
  const atExit = "data:text/javascript," + encodeURIComponent('process.on("exit", () => { gc(); gc(); process.stderr.write("KEPT " + process.memoryUsage().heapUsed); });');
  const idle = spawnSync(process.execPath, ["--expose-gc", "--import", atExit, cli, "-c", "1"], { encoding: "utf8", timeout: 60000 });
  const kept = /^KEPT (\d+)$/m.exec(idle.stderr);
  assert.ok(idle.status === 0 && kept, `the start wasn't measured (status ${idle.status}): ${idle.stderr}`);
  const heap = Math.ceil(Number(kept[1]) / 2 ** 20) + ANALYSIS_MB;
  const r = spawnSync(process.execPath, [`--max-old-space-size=${heap}`, cli, "-c", code], { encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, `in a heap of ${heap} MB: ${r.stderr}`);
  assert.equal(r.stdout, "0\n0\n0\n0\n1\n3000\n0\n20000\nTrue\nNotImplementedError the pattern nests too many repeats of parts that can match the empty string\n1\nTrue\n");
});
