import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_fn/language_checkcode.py: the numbers are counted by hand from the documented table (1 for the function;
// while, for, parfor, if, elseif, try, &&, || 1 each; & and | in conditions; a switch by its cases, or as 1).
const CLI = __dirname + "/../src/cli.js";
async function run(files: Record<string, string>, code: string) {
  const d = mkdtempSync(join(tmpdir(), "checkcode-"));
  try {
    mkdirSync(join(d, "sub"));
    for (const [f, text] of Object.entries(files)) writeFileSync(join(d, f), text);
    const p = spawn(process.execPath, [CLI, "--matlab"], { cwd: d, timeout: 120000 });
    let out = "", err = "";
    p.stdout.setEncoding("utf8").on("data", (s) => (out += s));
    p.stderr.setEncoding("utf8").on("data", (s) => (err += s));
    p.stdin.end(code + "\n");
    const status = await new Promise((done) => p.on("close", done));
    assert.equal(status, 0, out + err);
    return { out, err };
  } finally {
    rmSync(d, { recursive: true });
  }
}
/** [McCabe, modified] of each function in a file with this text */
async function counts(text: string): Promise<number[][]> {
  const { out } = await run({ "f.m": text }, "checkcode('f','-cyc'), disp('--'), checkcode('f','-modcyc')");
  const [a, b] = out.split("--\n").map((s) => [...s.matchAll(/ is (\d+)\.$/gm)].map((m) => +m[1]));
  assert.equal(a.length, b.length, out);
  return a.map((x, i) => [x, b[i]]);
}

test("checkcode: the lines printed, and the note that nothing else is checked", async () => {
  const f = { "pick.m": "% first\nfunction [a, b] = pick(k, varargin)\nswitch k\n  case 1\n    a = 1;\n  case {2, 3}\n    a = 2;\n  otherwise\n    a = 0;\nend\nb = g(a);\nend\n\nfunction y = g(x)\ny = x;\nend\n" };
  const r = await run(f, "checkcode('pick', '-cyc')\ncheckcode pick.m -modcyc");
  assert.equal(r.out, [
    "L 2 (C 19-22): The McCabe cyclomatic complexity of 'pick' is 3.",
    "L 14 (C 14): The McCabe cyclomatic complexity of 'g' is 1.",
    "L 2 (C 19-22): The modified cyclomatic complexity of 'pick' is 2.",
    "L 14 (C 14): The modified cyclomatic complexity of 'g' is 1.", ""].join("\n"));
  assert.equal(r.err.match(/not searched for possible problems/g)?.length, 2);
});

test("checkcode: each construct of the table", async () => {
  const all: [string, number, number][] = [
    ["", 1, 1],
    ["while x, x = 0; break, end", 2, 2],
    ["for i = 1:3, continue, end", 2, 2],
    ["parfor i = 1:3\nend", 2, 2],
    ["if x\nelseif y\nelse\nend", 3, 3],
    ["try\n x = 1;\ncatch err\n return\nend", 2, 2],
    ["z = x && y || x;", 3, 3],
    ["z = x & y | x;", 1, 1],
    ["if x & y | x, z = x & y; end", 4, 4],
    ["if (x & y) z = x | y; end", 3, 3],
    ["if x z = x | y; end", 2, 2],
    ["while any(x | y)\n x = x & y;\nend", 3, 3],
    ["if x & ...\n   y\nend", 3, 3],
    ["switch x & y\n case 1\n case 2\n case 3\n case 4\nend", 5, 2],
  ];
  const text = "function f(x, y)\nend\n" + all.map(([b], i) => `function z = f${i}(x, y)\n${b}\nend\n`).join("");
  assert.deepEqual(await counts(text), [[1, 1], ...all.map(([, a, b]) => [a, b])]);
});

test("checkcode: words and signs that aren't code", async () => {
  const text = [
    "function f(x, s)",
    "arguments", "  x = 1", "  s = 2", "end",
    "% if a && b", "%{", "while x || y", "%}",
    "disp('if a && b'), disp(\"for || while\")",
    "disp if&&for",
    "t = x' ; u = [x' ' && ']; v = {x.', 'a''&&'};",
    "w = x(end)'; s.case_ = 1; z = x(1:end); % && ",
    "g = @(q) q + 1; h = @sin;",
    "q = x ... && y", "  + 1;",
    "end",
  ].join("\r\n");
  assert.deepEqual(await counts(text), [[1, 1]]);
});

test("checkcode: functions without an end of their own", async () => {
  assert.deepEqual(await counts("function f\nif 1\n for k = 1:2\n end\nend\nfunction g\nwhile 0\nend\n"), [[3, 3], [2, 2]]);
});

test("checkcode: what the documentation leaves open is refused", async () => {
  const cases: [string, RegExp][] = [
    ["function f\n g\n function g\n end\nend\n", /nested functions/],
    ["function f\nh = @(x) x > 1 && x < 3;\nend\n", /an anonymous function with && in it/],
    ["function f(x)\narguments\n x = 1 && 0\nend\nend\n", /an arguments block with && in it/],
    ["x = 1;\nif x, end\n", /a script/],
    ["x = 1;\nfunction g\nend\n", /a script/],
    ["", /a file without functions/],
    ["classdef f\nend\n", /a class definition/],
    ["function f\nx = (1;\nend\n", /a syntax error/],
  ];
  const files = Object.fromEntries(cases.map(([text], i) => [`r${i}.m`, text.replace(/\bf\b/, `r${i}`)]));
  const all = await run({ ...files, "f.m": "function f\nend\n" }, [
    ...cases.map((_, i) => `checkcode('r${i}', '-cyc')`),
    "checkcode('f')", "checkcode()", "checkcode('f', '-cyc', '-id')", "checkcode('f', '-cyc', '-modcyc')", "x = checkcode('f', '-cyc')",
    "checkcode('f', 'f', '-cyc')", "checkcode({'f'}, '-cyc')", "checkcode('nothere', '-cyc')", "checkcode(3, '-cyc')", "checkcode('f.mlx', '-cyc')",
  ].map((c) => `try, ${c}, disp('no error'), catch e, disp(e.message), end`).join("\n"));
  const out = all.out, lines = out.trimEnd().split("\n");
  assert.equal(lines.length, cases.length + 10, out);
  cases.forEach(([, want], i) => assert.match(lines[i], want));
  assert.ok(!out.includes("no error") && !out.includes("complexity of '"), out);
  assert.match(lines[cases.length], /the search for possible problems is not supported/);
  assert.match(lines[cases.length + 7], /no file nothere/);
});

test("checkcode: a file by its path, on the search path, and with -fullpath", async () => {
  const { out } = await run({ "sub/k.m": "\ufefffunction k\nend\n" }, "checkcode('sub/k','-cyc'), checkcode(\"sub/k.m\",'-cyc','-notok'), checkcode(fullfile(pwd,'sub','k.m'),'-fullpath','-cyc'), addpath sub\ncheckcode k -cyc");
  assert.equal(out, "L 1 (C 10): The McCabe cyclomatic complexity of 'k' is 1.\n".repeat(4));
});
