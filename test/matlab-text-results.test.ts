import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's text functions where a wrong result came without an error: regular expressions' defaults, anchors and
// replacement operators, char, strcat, deblank, compose, string, format + and display, each as its MathWorks page
// describes it.

const CLI = join(__dirname, "..", "src", "cli.js");

function run(code: string): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-text-"));
  try {
    writeFileSync(join(dir, "main.m"), code + "\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** each expression's value (a line of text, or an error's message) against what is expected, all in one run */
function values(rows: [string, string][]): void {
  const code = rows.map(([e]) => `try, v = ${e}; if isstring(v), v = char(v); end; if ischar(v), v = strjoin(cellstr(strcat({'|'}, num2cell2(v), {'|'})), ''); else, v = mat2str(v); end; catch err, v = err.message; end; disp(strrep(v, newline, '~'))`);
  const helper = "function c = num2cell2(v)\nc = cell(size(v, 1), 1);\nfor k = 1:size(v, 1), c{k} = v(k, :); end\nend\nfunction s = gap()\ns = \"a\"; s(3) = \"c\"; s = s(2);\nend";
  const out = run(code.join("\n") + "\n" + helper).split("\n").slice(0, -1);
  assert.deepEqual(rows.map(([e], k) => [e, out[k]]), rows);
}

test("regexprep: zero-length matches are left alone unless 'emptymatch', and . matches a newline unless 'dotexceptnewline'", () => {
  values([
    ["regexprep('a', '^', 'x')", "|a|"],
    ["regexprep('abc', '^', '__', 'emptymatch')", "|__abc|"],
    ["regexprep('abc', 'x*', '-')", "|abc|"],
    ["regexprep('abxd', 'x*', '-')", "|ab-d|"],
    ["regexprep('abxdx', 'x*', '-', 'once')", "|ab-dx|"],
    ["regexprep(\"a\", '$', 'x')", "|a|"],
    ["regexprep(sprintf('a\\nb'), 'a.b', 'x')", "|x|"],
    ["regexprep(sprintf('a\\nb'), 'a.b', 'x', 'dotexceptnewline')", "|a~b|"],
    ["regexprep(sprintf('a\\nab'), '^a', 'x')", "|x~ab|"],
    ["regexprep(sprintf('a\\nab'), '^a', 'x', 'lineanchors')", "|x~xb|"],
    ["regexprep('aaa', 'a', 'x', 2)", "|axa|"],
    ["regexprep('a b', 'a b', 'x', 'freespacing')", "|a b|"],
    ["regexprep(['ab';'cd'], 'b', 'x')", "regexprep: character matrices are not supported; use a cell array of character vectors."],
  ]);
});

test("regular expressions: \\< and \\> are a word's ends and \\b a backspace, in regexp and regexprep alike; octal and hexadecimal codes; \\k<name>", () => {
  values([
    ["regexprep('a', '\\<a\\>', 'x')", "|x|"],
    ["regexprep('cat concat cat2', '\\<cat\\>', 'x')", "|x concat cat2|"],
    ["regexp('new nine tan', '\\<n\\w*')", "[1 5]"],
    ["regexp('the tree be', '\\w*e\\>', 'match', 'once')", "|the|"],
    ["regexpi('A ab', '\\<a')", "[1 3]"],
    ["regexprep('a<b>', '[\\<\\>]', '')", "|ab|"],
    ["regexprep('a\\<b', '\\\\<', '-')", "|a-b|"],
    ["regexprep(['a' 8 'b a'], '\\b', '-')", "|a-b a|"],
    ["regexp('a b,c', '[\\o{40}\\x{2C}]')", "[2 4]"],
    ["regexp('a b', '\\o40')", "2"],
    ["regexprep('aab', '(?<n>a)\\k<n>', 'x')", "|xb|"],
  ]);
});

test("regexprep's replacement operators: the match, the text before and after it, tokens by number and by name", () => {
  values([
    ["regexprep('abc', 'b', '[$&]')", "|a[b]c|"],
    ["regexprep('abc', 'b', '[$0]')", "|a[b]c|"],
    ["regexprep('abc', 'b', '[$`]')", "|a[a]c|"],
    ["regexprep('abc', 'b', '[$'']')", "|a[c]c|"],
    ["regexprep('2024-01', '(?<y>\\d+)-(?<m>\\d+)', '$<m>/$<y>')", "|01/2024|"],
    ["regexprep('ab', '(a)|(b)', '<$2>')", "|<><b>|"],
    ["regexprep('abc', 'b', '\\$&')", "|a$&c|"],
    ["regexprep('abc', 'b', '\\\\$&')", "|a\\bc|"],
    ["regexprep('abc', 'b', '$x$')", "|a$x$c|"],
    ["regexprep(\"abc\", 'b', '$&$&')", "|abbc|"],
    ["char(regexprep([\"ab\" \"cb\"], 'b', '$&!'))", "|ab!||cb!|"],
    ["char(regexprep({'ab','cb'}, 'b', '$&!'))", "|ab!||cb!|"],
    ["regexprep('abc', 'b', '$<z>')", "regexprep: the replacement refers to the token $<z>, which the expression does not have."],
    ["regexprep('abc', 'b', '$1')", "regexprep: the replacement refers to the token $1, which the expression does not have."],
  ]);
});

test("char: codes are integers from 0 to 65535, a character matrix gives its rows, and an empty input a blank row", () => {
  values([
    ["double(char([65.9;-1;65536]))", "[65;0;65535]"],
    ["double(char(-0.5, 66.7))", "[0;66]"],
    ["size(char([65.5 66; 67 68]))", "[2 2]"],
    ["char(int8([65 66]))", "|AB|"],
    ["char(NaN)", "char of NaN is not supported in Sagebrush yet."],
    ["char([\"a\";['b';'c']])", "|a||b||c|"],
    ["char(gap())", "char of a missing string is not supported in Sagebrush yet."],
    ["char('a', gap())", "char of a missing string is not supported in Sagebrush yet."],
    ["char([\"a\";'';'b'])", "|a|| ||b|"],
    ["size([\"a\", '', \"b\"])", "[1 3]"],
    ["size([\"a\", [], \"b\"])", "[1 2]"],
    ["char({['a';'b'],'cd'})", "|a ||b ||cd|"],
    ["char('ab', '', [67 68; 69 70])", "|ab||  ||CD||EF|"],
  ]);
});

test("strcat of character matrices with cells and strings works row by row; deblank keeps a matrix a matrix", () => {
  values([
    ["char(strcat(['a';'b'], {'x';'y'}))", "|ax||by|"],
    ["char(strcat(['a ';'bc'], {'x'}))", "|ax ||bcx|"],
    ["char(strcat({'x'}, ['a';'b']))", "|xa||xb|"],
    ["char(strcat({'a ','b'}, 'x '))", "|a x||bx |"],
    ["char(strcat(['a';'b'], \"!\"))", "|a!||b!|"],
    ["class(strcat({'a'}, \"b\"))", "|string|"],
    ["double(strcat(['a' 0], 'b'))", "[97 0 98]"],
    ["strcat(['a';'b'], {'x','y'})", "strcat: the inputs must be the same size, or scalars; a character array counts as a column of its rows."],
    ["deblank(['ab';'c '])", "|ab||c |"],
    ["deblank(['a ';'bc'])", "|a ||bc|"],
    ["deblank(['a  ';'bc '])", "|a ||bc|"],
    ["size(deblank(['  ';'  ']))", "[2 0]"],
  ]);
});

test("compose of a text alone keeps %% and \\\\ beside conversions; the # flag's octal and zero; string of complex numbers", () => {
  values([
    ["compose(\"%d%%\")", "|%d%%|"],
    ["compose(\"%d\\t\\\\\")", "|%d\t\\\\|"],
    ["compose(\"100%%\")", "|100%|"],
    ["compose(\"%#o\", 8)", "|010|"],
    ["sprintf('%#o %#o %#6o %#-6o| %#x %#X %#x', 8, 0, 8, uint8(8), 255, 255, 0)", "|010 0    010 010   | 0xff 0XFF 0|"],
    ["string(1+2i)", "|1+2i|"],
    ["string(1+2i) == string(1)", "false"],
    ["string([1.5-2i; 3])", "|1.5-2i||3+0i  |"],
  ]);
});

test("format + shows signs, as a command and as a function", () => {
  assert.equal(run("format +\ndisp(1:14)\nx = [1 -2; 0 3.5]\nformat('+'); disp(single(-2)); y = pi\ntry, disp([1 NaN]), catch e, disp(e.message), end\nformat\ndisp(1)"),
    "++++++++++++++\n\nx =\n\n+-\n +\n\n-\n\ny =\n\n+\n\nformat + of complex numbers and NaN is not supported in Sagebrush yet.\n     1\n");
});

test("display(X) shows the name of a variable, and no name for an expression", () => {
  assert.equal(run("X = 1:3; display(X)\nC = ['a';'b']; display(C)\ndisplay(X(2))\ndisplay(['a';'b'])\nf(5)\nfunction f(q)\ndisplay(q)\nend"),
    "\nX =\n\n     1     2     3\n\n\nC =\n\n  2×1 char array\n\n    'a'\n    'b'\n\n     2\n\n  2×1 char array\n\n    'a'\n    'b'\n\n\nq =\n\n     5\n\n");
});

test("save keeps a string variable as the character vector it holds", () => {
  const out = run("s = \"two words\"; t = [\"a\"; \"bcd\"]; save strs.mat s t; clear; load strs.mat; disp(class(s)); disp(s); disp(mat2str(size(t))); disp(t(2, :))");
  assert.deepEqual(out.trimEnd().split("\n").slice(-4).map(s => s.trim()), ["char", "two words", "[2 3]", "bcd"]);
});
