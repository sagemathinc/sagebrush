import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_fn/text_formatted.py: formattedDisplayText, by its documentation page (the text is what disp prints)
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[], cwd?: string) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000, cwd });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const show = (args: string) => `fprintf('%s|\\n', formattedDisplayText(${args}))`;

test("formattedDisplayText: the text disp prints, for each kind of value", () => {
  const values = ["[3 8; 21 34]", "-7.25", "[NaN Inf -2]", "2-5i", "int8([1;-4])", "single(0.1)", "true", "'word'", "['ab';'cd']", '"text"',
    '["p" "qqq"]', "{6, 'z'; [1 2], {3}}", "struct('k', 5)", "struct('k', {5, 6})", "zeros(2, 2, 2)", "sparse([0 7; 1 0])", "@(t) t+1",
    "[]", "''", "{}", "zeros(0, 4)", "containers.Map({'u'}, {9})", "1:40"];
  // (one run: for each value the text, then what disp prints)
  const pair = (v: string) => `${show(v)}, disp(${v}), fprintf('|\\n')`;
  const parts = run(["loose", "compact"].flatMap((f) => [`format ${f}`, ...values.map(pair)])).split("|\n");
  assert.equal(parts.length, 4 * values.length + 1);
  for (let k = 0; k + 1 < parts.length; k += 2) assert.equal(parts[k], parts[k + 1], values[(k / 2) % values.length]);
  assert.equal(run([show("[3 8; 21 34]"), show("[]"), "disp(class(formattedDisplayText(1))), disp(size(formattedDisplayText('a')))"]),
    "     3     8\n    21    34\n|\n|\nstring\n     1     1\n");
});

test("formattedDisplayText: NumericFormat and LineSpacing are for the call only, after an error too", () => {
  assert.equal(run([
    show("0.2, NumericFormat='long'"), show("0.2, 'numericformat', \"shortE\""), show("2.5, NumericFormat='rational'"),
    show("[1 -1 0 3], NumericFormat='+'"), show("1, NumericFormat='hex'"),
    show("ones(1, 1, 2), LineSpacing='compact'"),
    "try, formattedDisplayText(1i, NumericFormat='+'); catch, end",
    "disp(0.2), disp(ones(1, 1, 2))",
    "format long", show("0.2, NumericFormat='short'"), show("0.2"),
  ]), "   0.200000000000000\n|\n   2.0000e-01\n|\n       5/2     \n|\n+- +\n|\n   3ff0000000000000\n|\n(:,:,1) =\n     1\n(:,:,2) =\n     1\n|\n" +
    "    0.2000\n(:,:,1) =\n\n     1\n\n(:,:,2) =\n\n     1\n\n    0.2000\n|\n   0.200000000000000\n|\n");
});

test("formattedDisplayText: a structure's logical fields as words, and what is refused", () => {
  assert.equal(run([
    "s = struct('up', true, 'row', [false true], 'grid', true(2), 'n', 1);",
    show("s, UseTrueFalseForLogical=true"), show("s, UseTrueFalseForLogical=false"),
    show("[1 0], UseTrueFalseForLogical=true"),
    "disp(class(s.up))",
  ]), "      up: true\n     row: [false true]\n    grid: [2×2 logical]\n       n: 1\n|\n      up: 1\n     row: [0 1]\n    grid: [2×2 logical]\n       n: 1\n|\n" +
    "     1     0\n|\nlogical\n");
  const refused = ["true", "[true false]", "sparse(true)", "{1, false}", "struct('c', {{true}})", "datetime(2021, 3, 4)"];
  const out = run(refused.map((v) => `try, formattedDisplayText(${v}, UseTrueFalseForLogical=true), catch e, disp(contains(e.message, 'not supported in Sagebrush')), end`));
  assert.equal(out, "   1\n".repeat(refused.length));
});

test("formattedDisplayText: links in the text stay, whatever SuppressMarkup says", () => {
  // (compared inside the program: what prints text to a terminal leaves the links out)
  assert.equal(run([
    `x = '<a href="u">v</a>';`,
    "disp(isequal(char(formattedDisplayText(x)), [x newline]))",
    "disp(isequal(char(formattedDisplayText(x, SuppressMarkup=true)), [x newline]))",
  ]), "   1\n   1\n");
});

test("formattedDisplayText: a class's own disp gives the text", () => {
  const dir = mkdtempSync(join(tmpdir(), "fdt-"));
  try {
    writeFileSync(join(dir, "Lamp.m"), "classdef Lamp\n  properties\n    w = 40\n  end\n  methods\n    function disp(o)\n      fprintf('lamp of %d W\\n', o.w);\n    end\n  end\nend\n");
    assert.equal(run(["x = formattedDisplayText(Lamp());", "disp('first')", "fprintf('%s', x)"], dir), "first\nlamp of 40 W\n");
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("formattedDisplayText: wrong arguments are errors", () => {
  const calls = ["", "1, 'NumericFormat'", "1, 'Width', 3", "1, 2, 3", "1, NumericFormat='rat'", "1, NumericFormat=5", "1, LineSpacing='wide'",
    "1, SuppressMarkup='on'", "1, UseTrueFalseForLogical=2"];
  assert.equal(run(calls.map((c) => `try, formattedDisplayText(${c}); disp('no error'), catch, disp('error'), end`)), "error\n".repeat(calls.length));
});
