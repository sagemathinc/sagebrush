import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// R's operator table in Rill's parser (lib/_rill/parse.py BINARY): the comparisons don't associate, so a < b < c is a
// syntax error at the second one (#25499); a `?` after a keyword's body takes the whole construct; the pipe refuses an
// operator or keyword on its right side.  rill-parse-operators.json holds what R 4.5.3 printed for each program
// (Rscript's final "Execution halted" left out): "programs" are [program, stdout, stderr, status]; "groupings" are
// [expression, value] under "preamble", whose operators write down their operands, so the value shows the grouping.

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-"], { input: src, encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};
const R = JSON.parse(readFileSync(join(__dirname, "..", "..", "test", "rill-parse-operators.json"), "utf8")) as
  { preamble: string; groupings: [string, string][]; programs: [string, string, string, number][] };

test("each of the 36 pairs of comparisons is R's syntax error at the second one", { timeout: 300000 }, () => {
  const ops = ["==", "!=", "<", ">", "<=", ">="];
  const pairs = ops.flatMap((p) => ops.map((q) => [p, q]));
  for (const [i, got] of run(pairs.map(([p, q]) => `a <- 1; b <- 2; c <- 3\na ${p} b ${q} c\n`)).entries()) {
    const [p, q] = pairs[i];
    assert.deepEqual(got, ["", `Error: unexpected '${q}' in "a ${p} b ${q}"\n`, 1]);
  }
});

test("comparisons in arguments, bodies, conditions, over lines and at random print what R prints", { timeout: 300000 }, () => {
  for (const [i, got] of run(R.programs.map(([src]) => src)).entries()) {
    assert.deepEqual(got, R.programs[i].slice(1), R.programs[i][0]);
  }
});

test("operators and keywords group as in R", { timeout: 300000 }, () => {
  for (const [i, got] of run(R.groupings.map(([e]) => `${R.preamble}show(${e})\n`)).entries()) {
    assert.deepEqual(got, [R.groupings[i][1] + " \n", "", 0], R.groupings[i][0]);
  }
});

test("the pipe refuses an operator, an index or a keyword on its right side, and takes other calls", { timeout: 300000 }, () => {
  // (R's messages; the call in "Error in <call> : " is ours)
  const refused: [string, string][] = [["1 |> f():3", ":"], ["1 |> f()^2", "^"], ["1 |> -2", "-"], ["1 |> !f()", "!"], ["1 |> ?f", "?"],
    ["1 |> ~f()", "~"], ["1 |> (f)", "("], ["1 |> {2}", "{"], ["1 |> x$f", "$"], ["1 |> x[1]", "["], ["1 |> x[[1]]", "[["], ["1 |> a::b", "::"],
    ["1 |> function(x) x", "function"], ["1 |> if (a) b", "if"], ["1 |> break", "break"], ['1 |> "+"(x)', "+"], ["1 |> `[`(2)", "["],
    ["1 |> f(x = _):3", ":"], ["1 |> _[1]:3", ":"]];
  for (const [i, [out, err, status]] of run(refused.map(([src]) => src + "\n")).entries()) {
    assert.deepEqual([out, status], ["", 1], refused[i][0]);
    assert.ok(err.endsWith(`function '${refused[i][1]}' not supported in RHS call of a pipe (<input>:1:6)\n`), refused[i][0] + ": " + err);
  }
  assert.deepEqual(run(["5 |> `-`(e2 = _, 7)\n", "5 |> (function(x) x + 1)()\n", "5 |> sum(2) == 7\n"]).map((r) => r[0] + r[1]),
    ["[1] -2\n", "[1] 6\n", "[1] TRUE\n"]);
});

test("a syntax error whose quoted text would be cut inside a character leaves the prompt running", { timeout: 300000 }, () => {
  // (the error quotes the last 256 bytes of the statement, 192 of a line: 96 and 130 two-byte letters put a cut inside one)
  const e = (n: number) => `"${"é".repeat(n)}"`;
  for (const line of [e(95) + " == 1 == 2", e(96) + " == 1 == 2", e(130) + " == 1 == 2", e(130) + " 5", e(96) + " )",
    `f(${e(130)}, ${e(130)} ${e(130)})`, `"${"漢".repeat(100)}" == 1 == 2`, `"${"\u{1F600}".repeat(101)}" < 1 < 2`]) {
    const r = spawnSync(process.execPath, [CLI, "--r", "-i", "-q"], { input: line + "\nprint(42)\nq(status = 3)\n", encoding: "utf8", timeout: 240000 });
    assert.match(r.stdout, /\[1\] 42/, line + ": " + r.stderr);
    assert.match(r.stdout + r.stderr, /Error: /, line);
    assert.equal(r.status, 3, line + ": " + r.stderr);
  }
  const text = JSON.stringify(`"${"é".repeat(130)}" == 1 == 2`);
  const r = spawnSync(process.execPath, [CLI, "-"], { input: `import _rill\nprint(_rill.is_incomplete(${text}), _rill.quit_status(${text}))\n`, encoding: "utf8" });
  assert.equal(r.stdout, "False None\n", r.stderr);
});
