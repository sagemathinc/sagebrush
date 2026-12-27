import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// dlmread, dlmwrite, csvread, csvwrite, textread and strread (lib/_matlab_fn/files_delimited.py).  What is expected comes
// from the rules of the functions' reference pages, worked out by hand.
const CLI = __dirname + "/../src/cli.js";

/** the output of code in a folder of its own with these files; and what it leaves in them */
function matlab(code: string[], files: Record<string, string> = {}): { out: string; read: (f: string) => string } {
  const dir = mkdtempSync(join(tmpdir(), "delimited-"));
  try {
    for (const [f, s] of Object.entries(files)) writeFileSync(join(dir, f), s);
    const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: code.join("\n") + "\n", cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const kept: Record<string, string> = {};
    for (const m of code.join("\n").matchAll(/'(\w+\.out)'/g)) kept[m[1]] = readFileSync(join(dir, m[1]), "utf8");
    return { out: r.stdout, read: (f) => kept[f] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
/** each expression is true */
function holds(checks: string[], files: Record<string, string> = {}, before: string[] = []) {
  const { out } = matlab([...before, ...checks.map((c) => `disp(${c})`)], files);
  assert.deepEqual(out.trim().split(/\s+/), checks.map(() => "1"), checks.map((c, i) => `${out.trim().split(/\s+/)[i]}  ${c}`).join("\n"));
}
/** each statement stops with an error that has the words */
function stops(cases: [string, RegExp][], files: Record<string, string> = {}) {
  const { out } = matlab(cases.map(([c]) => `try, ${c}; disp('no error'), catch e, disp(e.message), end`), files);
  const lines = out.trim().split("\n");
  assert.equal(lines.length, cases.length, out);
  cases.forEach(([c, re], i) => assert.match(lines[i], re, c));
}

test("dlmwrite and csvwrite: delimiters, offsets, precision, line ends and appending", () => {
  const { read } = matlab([
    "csvwrite('a.out', [1.23456789 -20; 123456 0.5])",
    "csvwrite('b.out', int16([7 8; 9 10]), 2, 1)",
    "dlmwrite('c.out', [2 3], '\\t'); dlmwrite('c.out', [4; 5], '-append', 'delimiter', ';', 'roffset', 1, 'coffset', 2)",
    "dlmwrite('d.out', [pi NaN; Inf -Inf], 'precision', 8, 'newline', 'pc')",
    "dlmwrite('e.out', [1/3 2], 'precision', '%8.3f', 'delimiter', '|')",
    "dlmwrite('f.out', {1, 2.5; true, int8(-4)}, \" \")",
    "dlmwrite('g.out', [1+2i 3; 0.5-1i 4i])",
    "dlmwrite('h.out', [1 2; 3 4], '%', 1, 0)",
    "dlmwrite('i.out', 1); dlmwrite('i.out', [])",
    "dlmwrite('j.out', [3 40], 'precision', '%d')",
  ]);
  assert.equal(read("a.out"), "1.2346,-20\n1.2346e+05,0.5\n");
  assert.equal(read("b.out"), ",,\n,,\n,7,8\n,9,10\n");
  assert.equal(read("c.out"), "2\t3\n;;\n;;4\n;;5\n");
  assert.equal(read("d.out"), "3.1415927,NaN\r\nInf,-Inf\r\n");
  assert.equal(read("e.out"), "   0.333|   2.000\n");
  assert.equal(read("f.out"), "1 2.5\n1 -4\n");
  assert.equal(read("g.out"), "1+2i,3+0i\n0.5-1i,0+4i\n");
  assert.equal(read("h.out"), "%\n1%2\n3%4\n");
  assert.equal(read("i.out"), "");
  assert.equal(read("j.out"), "3,40\n");
});

test("dlmread and csvread: offsets, ranges, empty fields, the delimiter found in the file", () => {
  holds([
    "isequal(dlmread('head.txt', ' ', 1, 0), [5 6.5; 7 -8])",
    "isequal(dlmread('head.txt', '', 1, 1), [6.5; -8])",
    "isequal(dlmread('head.txt', ' ', [2 0 2 1]), [7 -8])",
    "isequal(dlmread('head.txt', ' ', 'B2..B3'), [6.5; -8])",
    "isequal(dlmread('semi.txt'), [1 0 3 0; 4 5 0 0])",
    "isequal(dlmread('semi.txt', ';'), [1 0 3 0; 4 5 0 0])",
    "isequal(dlmread('tabs.txt'), [1 2 0; 3 4 5])",
    "isequal(dlmread('tabs.txt', '\\t'), [1 0 2; 3 4 5])",
    "isequal(dlmread('gap.txt'), [1 2; 3 0])",
    "isequal(csvread('names.csv', 0, 1), [3 Inf; -4 100])",
    "isequal(csvread('zero.csv'), [1 5 7; 2 4 9; 8 10 12])",
    "isequal(csvread('zero.csv', 1, 0, [1 0 2 1]), [2 4; 8 10])",
    "isequal(csvread('zero.csv', 0, 1, 'B1..C2'), [5 7; 4 9])",
    "isequal(csvread(\"zero.csv\", int8(2), single(1)), [10 12])",
    "isequal(dlmread('complex.txt'), [1.5-2i 7i; 3 0])",
    // (white space within a complex number divides it)
    "isequal(csvread('split.txt'), [1.5 -2i 7i])",
    "isnan(csvread('nan.txt'))",
    "strcmp(class(dlmread('zero.csv')), 'double')",
  ], {
    "head.txt": "left right\n5 6.5\n7 -8  \n", "semi.txt": "1;;3;\n4;5;\n", "tabs.txt": "1\t\t2\r\n3\t4\t5\r\n", "gap.txt": "1 2\n   \n3\n",
    "names.csv": "New York,3,Inf\nRome,-4,1e2\n", "zero.csv": " 01, 05, 07\n 02, 04, 09\n 08, 10, 12\n", "complex.txt": "1.5-2i,7j\n3,\n",
    "split.txt": "1.5 -2i,7i", "nan.txt": "NaN",
  });
});

test("dlmwrite then dlmread: 17 digits give the same doubles", () => {
  holds(["isequal(csvread('big.csv'), A)", "isequal(dlmread('big.csv'), A)", "isequal(textread('big.csv', '', 'delimiter', ','), A)"], {},
    ["A = [pi exp(1) 1/3; realmin realmax -eps; 0.1 1e-300 -2/7]; A = repmat(A, 200, 3);", "dlmwrite('big.csv', A, 'precision', 17)"]);
});

test("strread: numbers, columns, text, literals, delimiters and the empty value", () => {
  holds([
    "isequal(strread('4 5.5 -6'), [4 5.5 -6])",
    "isequal(strread('4;5', 'delimiter', ';'), [4 5])",
    "isequal(strread('4;;5', '', 'delimiter', ';', 'emptyvalue', -1), [4 -1 5])",
    "isequal(strread('4 5.5 -6', '%f'), [4; 5.5; -6])",
    "isequal(strread('4 5.5 -6', '%f', 2), [4; 5.5])",
    "isequal(strread('4 5.5 -6', '%f', -1), [4; 5.5; -6])",
    "isequal(strread('1.2345 4.5678', '%4.2f %*2d'), [1.23; 4.56])",
    "isequal(strread('Row12 Row7', 'Row%d'), [12; 7])",
    "isequal(strread('ab \"c d\"', '%q'), {'ab'; 'c d'})",
    "isequal(strread('abcd', '%2c'), ['ab'; 'cd'])",
    "isequal(strread('1 2 # 3', '%f', 'commentstyle', 'shell'), [1; 2])",
    "isequal(strread('1 /* 9 */ 2', '%f', 'commentstyle', 'c'), [1; 2])",
    "strcmp(class(strread('3 4', '%d')), 'double')",
    "isequal(x, 7) && isequal(y, 8)",
    "isequal(k, {'x'; 'yy'}) && isequal(v, [1; 2])",
    "isequal(p, {'red ink'}) && isequal(q, {'blue'})",
    // (a newline at the end fills the columns up; without it they are shorter)
    "isequaln({a, b, c}, {[6; 3], [2; NaN], [8; NaN]})",
    "isequal({d, e, f}, {[6; 3], 2, 8})",
  ], {}, [
    "[x, y] = strread('7 8');",
    "[k, v] = strread('x=1, yy=2', '%[^=]=%d,');",
    "[p, q] = strread('red ink; blue', '%s %s', 'delimiter', ';');",
    "[a, b, c] = strread(sprintf('6,2,8,3\\n'), '%d%d%d', 'delimiter', ',', 'emptyvalue', NaN);",
    "[d, e, f] = strread('6,2,8,3', '%d%d%d', 'delimiter', ',', 'emptyvalue', NaN);",
  ]);
});

test("textread: columns, header lines, a count, white space kept, a matrix of numbers", () => {
  holds([
    "isequal(s, {'u'; 'w'}) && isequal(n, [3; 4]) && isequal(z, [0.5; 2])",
    "isequal(s1, {'u'}) && isequal(n1, 3)",
    "isequal(textread('m.csv', '', 'delimiter', ','), [1 0 3; 4 5 0])",
    "isequaln(textread('m.csv', '', 'delimiter', ',', 'emptyvalue', NaN), [1 NaN 3; 4 5 NaN])",
    "isequal(textread('lines.txt', '%s', 'delimiter', '\\n', 'whitespace', ''), {'one two'; ' three '})",
    "isequal(textread('lines.txt', '%s'), {'one'; 'two'; 'three'})",
  ], { "t.txt": "name n z\nu 3 .5\nw 4 2\n", "m.csv": "1,,3\n4,5,\n", "lines.txt": "one two\n three \n" }, [
    "[s, n, z] = textread('t.txt', '%s %d %f', 'headerlines', 1);",
    "[s1, n1] = textread('t.txt', '%s %d %*f', 1, 'headerlines', 1);",
  ]);
});

test("textread and strread: an empty last field without an end of line, and the format's last text missing at the end", () => {
  holds([
    "isequal(textread('one.csv', '', 'delimiter', ','), [1 0])",
    "isequal(textread('two.csv', '', 'delimiter', ',', 'emptyvalue', -1), [1 2; 3 -1])",
    "isequal(a, [1; 3]) && isequal(b, [2; 0])",
    "isequal(strread('4;5;', '', 'delimiter', ';', 'emptyvalue', 0), [4 5 0])",
    // (the documentation's own example, whose last number has no comma after it)
    "isequal(name, {'Section'; 'Page'; 'Line'}) && isequal(value, [4; 7; 26])",
    "isequal(strread('12', '%dkg'), 12)",
    "isequal(strread('12kg 13', '%dkg'), [12; 13])",
  ], { "one.csv": "1,", "two.csv": "1,2\n3," }, [
    "[a, b] = textread('two.csv', '%f%f', 'delimiter', ',');",
    "[name, value] = strread('Section 4, Page 7, Line 26', '%s %d,');",
  ]);
  stops([["strread('12k', '%dkg')", /'k', does not match/], ["strread('12 13kg', '%dkg')", /'13kg', does not match/], ["strread('4;5;', 'delimiter', ';')", /emptyvalue/]]);
});

test("the old text functions: what the pages leave open, and what doesn't fit, is refused in words", () => {
  stops([
    ["dlmread('none.txt')", /none\.txt/],
    ["dlmread('empty.txt')", /without data/],
    ["dlmread('t.txt')", /give the delimiter/],
    ["csvread('t.txt')", /'x 1' .* is not a number/],
    ["csvread('m.csv', 0, 0, [0 0 5 0])", /after the file's last row/],
    ["csvread('m.csv', 0, 0, [0 0 0 5])", /after the file's last column/],
    ["csvread('m.csv', 0, 0, [1 0 1 1])", /starts at other offsets/],
    ["csvread('m.csv', 2, 0)", /row offset 2/],
    ["csvread('m.csv', 0, 2)", /column offset 2/],
    ["csvread('m.csv', -1, 0)", /nonnegative integer/],
    ["csvread('m.csv', 1)", /column offset/],
    ["csvread('blank.csv')", /blank lines/],
    ["dlmread('blank.csv', '', 1, 0)", /blank lines/],
    ["dlmread('tab.txt', '\\t')", /end with a tab/],
    ["dlmread('m.csv', ', ')", /more than one character/],
    ["dlmwrite('x.txt', 'abc')", /numeric or logical/],
    ["dlmwrite('x.txt', {1, 'a'})", /cell array/],
    ["csvwrite('x.txt', {1})", /numeric or logical/],
    ["dlmwrite('x.txt', ones(2, 2, 2))", /two dimensions/],
    ["dlmwrite('x.txt', 1, 'precision', '5')", /numeric conversion/],
    ["dlmwrite('x.txt', 1, 'precision', 0)", /positive integer/],
    ["dlmwrite('x.txt', 1, 'colour', 0)", /more than one character/],
    ["dlmwrite('x.txt', 1i, 'precision', '%f')", /complex numbers/],
    ["dlmwrite('noend.txt', 1, '-append')", /no end of line/],
    ["strread('1.5', '%d')", /read as an integer/],
    ["strread('-1', '%u')", /negative number/],
    ["strread('1+2i', '%f')", /complex/],
    ["strread('1 b', '%f')", /does not match/],
    ["strread('', '%f')", /without any field/],
    ["strread('1,,2', '%f', 'delimiter', ',')", /emptyvalue/],
    ["strread(sprintf('1 2\\n3 4'))", /several lines/],
    ["strread('1 2', '%d8')", /textscan's/],
    ["[a, b] = strread('1 2', '%f')", /1 output, not 2/],
    ["[a, b] = strread('1 2 3 4', '%f %f', 1)", /several conversions/],
    ["[a, b] = strread('1 2 3')", /3 numbers, for 2 outputs/],
    ["[a, b] = textread('short.txt', '%f %f')", /fewer fields/],
  ], { "empty.txt": "", "t.txt": "x 1\n", "m.csv": "1,2\n3,4\n", "blank.csv": "1,2\n\n3,4\n", "tab.txt": "1\t2\t\n3\t4\t\n", "noend.txt": "1", "short.txt": "1 2\n3\n" });
});
