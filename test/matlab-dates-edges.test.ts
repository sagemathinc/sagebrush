import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Dates beside midnight, date text and text functions at the cases MathWorks' pages settle: datetime, datevec, datestr,
// datenum, "Converting Date Vector Returns Unexpected Output", strcat, compose, regexprep and Tokens in Regular
// Expressions.
const cli = join(__dirname, "..", "src", "cli.js");

const SECOND = "\nfunction r = out(k, n, f)\nc = cell(1, n); [c{:}] = f(); r = c{k};\nend\n" +
  "function r = saved(v)\nsave('s.mat', 'v'); q = load('s.mat'); r = isequal(q.v, char(v)) && isequal(size(q.v), size(char(v)));\nend\n";

function run(lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-dates-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n") + SECOND);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** a script of one check a line; the checks that were not true, and the script's errors */
function checks(lines: string[]) {
  assert.equal(run(lines.map((l) =>
    `try, r = ${l}; catch e, r = false; disp(e.message), end, if ~isequal(r, true), disp('${l.replace(/'/g, "''")}'), end`)), "");
}

/** each expression stops with an error whose message contains the text */
function errors(rows: [string, string][]) {
  const out = run(rows.map(([l]) => `try, r = ${l}; disp('no error'), catch e, disp(e.message), end`)).trimEnd().split("\n");
  assert.equal(out.length, rows.length, out.join("\n"));
  rows.forEach(([l, text], i) => assert.ok(out[i].includes(text), `${l}: ${out[i]}`));
}

// (a microsecond before the midnight after 29 February 2024, and as a date number)
const Z = "datetime(2024, 2, 29, 23, 59, 59.999999)";
const N = "datenum(2024, 2, 29, 23, 59, 59.9999)";

test("isequal compares a missing date with itself", () => {
  checks([
    "feval(@(t) ~isequal(t, t, t) && isequaln(t, t, t), NaT) && feval(@(d) ~isequal(d, d, d) && isequaln(d, d, d), seconds(NaN))",
    "feval(@(t) isequal(t, t, t), datetime(2020, 1, 1))",
  ]);
});

test("ranges of durations and datetimes: rounding in the step keeps the end, a time before midnight is not midnight", () => {
  checks([
    "numel(hours(.1):hours(1.1):hours(2.3)) == 3 && numel(hours(2.3):-hours(1.1):hours(.1)) == 3",
    "numel(seconds(0):seconds(.1):seconds(1)) == 11 && numel(days(0):hours(.1):days(1)) == 241",
    "feval(@(t, z) numel(t:hours(1):z) == 24 && numel(z:-hours(1):t) == 24, datetime(2120, 1, 1), datetime(2120, 1, 1, 23, 59, 59.999999))",
    "feval(@(t, d) numel(t:d:t+7*d) == 8 && numel(t:d:t+1000*d) == 1001, datetime(2020, 1, 1), hours(1/7))",
  ]);
});

test("a range made again from its own times keeps its last one, in both directions", () => {
  const again = (t: string, d: string, n: number) => `isequal(feval(@(x, d) [numel(x) numel(x(2):d:x(end)) numel(x(end):-d:x(2))], ${t}:${d}:${t}+${n}*${d}, ${d}), [${n + 1} ${n} ${n}])`;
  checks([
    again("datetime(2024, 1, 1)", "milliseconds(0.1)", 12),
    again("datetime(2024, 1, 1)", "seconds(1/60)", 5),
    again("datetime(2024, 3, 5, 1, 2, 3.4567)", "milliseconds(0.1)", 12),
    again("datetime(2024, 3, 5, 1, 2, 3.4567)", "seconds(2^-16)", 9),
  ]);
  // (every part of a range, for dates whose times are stored in steps of 2^-13 to 2^-5 ms)
  assert.deepEqual(run([
    "bad = 0; for y = [1995 2024 2040 2200 9999], for s = [1/60 1/44100 2^-16 1e-3/3 .7 1 3600/7]",
    "  d = seconds(s); if y == 9999 && s < .01, continue, end",
    "  x = datetime(y, 3, 5, 1, 2, 3.4567) + (0:15)*d;",
    "  for i = 1:3:13, for j = i+1:4:16",
    "    bad = bad + (numel(x(i):d:x(j)) ~= j-i+1) + (numel(x(j):-d:x(i)) ~= j-i+1);",
    "  end, end",
    "end, end, disp(bad)",
    "t = datetime(2120, 1, 1); z = datetime(2120, 1, 1, 23, 59, 59.999999); disp([numel(t:hours(1/7):z) numel(z:-hours(1):t)])",
  ]).trim().split(/\s*\n\s*/), ["0", "168    24"]);
});

test("a time just before midnight stays in its day", () => {
  checks([
    `strcmp(datestr(${Z}, 'ddd yyyy-mm-dd'), 'Thu 2024-02-29') && weekday(${Z}) == 5`,
    `isequal(calendar(${N}), calendar(2024, 2)) && isequal(day(${Z}), 29) && strcmp(datestr(${N}), '29-Feb-2024 23:59:59')`,
    `isequal(out(3, 6, @() datevec(${N})), 29) && isequal(out(4, 6, @() datevec(${N})), 23) && weekday(${N}) == 5`,
    "all(hour(datetime(2109, 1, 1):days(1):datetime(2115, 1, 1) - milliseconds(2^-10)) == 0)",
  ]);
});

test("datetime text: y with a pivot year, the day of the year, preserveinput's fraction", () => {
  checks([
    "year(datetime('3/4/80', 'InputFormat', 'M/d/y', 'PivotYear', 2000)) == 2080 && year(datetime('3/4/1980', 'InputFormat', 'M/d/y')) == 1980",
    "strcmp(char(datetime('2024-060', 'InputFormat', 'uuuu-DDD')), '29-Feb-2024')",
    "strcmp(char(datetime('2024-02-29 12:34:56.789', 'Format', 'preserveinput')), '2024-02-29 12:34:56.789')",
  ]);
  errors([
    ["datetime('03/04/20')", "tell the month from the day"],
    ["datetime('2023-366', 'InputFormat', 'uuuu-DDD')", "Unable to convert"],
    ["datetime('2024-3-6', 'InputFormat', 'uuuu-D-d')", "day of the year"],
  ]);
});

test("datestr, datevec and datenum: date vectors or numbers, one format for all, quarters, t's shape", () => {
  checks([
    "isequal(datestr([3000 11 05 10 32 56]), ['18-Mar-0008'; '11-Jan-0000'; '05-Jan-0000'; '10-Jan-0000'; '01-Feb-0000'; '25-Feb-0000'])",
    "strcmp(datestr([2020 06 21 10 51 00]), '21-Jun-2020 10:51:00') && size(datestr([2020 06 2110 10 51 00]), 1) == 6",
    "isequal(datevec({'13/04/05', '01/02/03'}), [2013 4 5 0 0 0; 2001 2 3 0 0 0]) && isequal(datevec({'03/04/05', '01/02/03'}), [2005 3 4 0 0 0; 2003 1 2 0 0 0])",
    "datenum('Q1-2020', 'QQ-yyyy') == datenum(2020, 1, 1) && datenum('Q3-2020', 'QQ-yyyy') == datenum(2020, 7, 1)",
    "isequal(out(1, 6, @() datevec(datetime([2020 2021], 1, 1))), [2020 2021]) && isequal(out(1, 6, @() datevec([737791; 737792])), [2020; 2020])",
  ]);
});

test("strcat trims each row, and compose takes text of any size", () => {
  checks([
    "isequal(strcat(['a ';'b '], ['x';'y']), ['ax';'by']) && isequal(strcat(['a ';'bb'], ['x';'y']), ['ax ';'bby'])",
    "isequal(compose([\"%d%%\" \"%f%%\"]), [\"%d%%\" \"%f%%\"]) && isequal(compose([\"a\\tb\"; \"%d\\t\"]), [\"a\"+char(9)+\"b\"; \"%d\"+char(9)])",
    "isequal(compose({'a\\tb', 'c'}), {['a' 9 'b'], 'c'})",
  ]);
});

test("save writes characters past U+FFFF as UTF-16, and load reads them back", () => {
  checks([
    "saved(\"😀\") && saved([\"a😀b\" \"xy\"]) && saved(['😀😀';'xy']) && saved(['a😀 ';'xyz']) && saved(['ab  ';'x   '])",
  ]);
});

// (a Level 5 MAT-file by hand, in either byte order: char arrays of UTF-16 code units, given as their size and units)
function matFile(big: boolean, vars: [string, number[], number[] | string][]): Buffer {
  const u = (size: 2 | 4, v: number[]) => {
    const b = Buffer.alloc(size * v.length);
    v.forEach((x, k) => size === 2 ? (big ? b.writeUInt16BE(x, 2 * k) : b.writeUInt16LE(x, 2 * k)) : big ? b.writeUInt32BE(x, 4 * k) : b.writeUInt32LE(x, 4 * k));
    return b;
  };
  // (up to four bytes of data go beside the type and size, in one word)
  const el = (type: number, d: Buffer) => d.length && d.length <= 4 ? Buffer.concat([u(4, [d.length * 65536 + type]), d, Buffer.alloc(4 - d.length)]) : Buffer.concat([u(4, [type, d.length]), d, Buffer.alloc((8 - (d.length % 8)) % 8)]);
  // (code units, or UTF-8 text)
  const char = (name: string, dims: number[], units: number[] | string) =>
    el(14, Buffer.concat([el(6, u(4, [4, 0])), el(5, u(4, dims)), el(1, Buffer.from(name)), typeof units === "string" ? el(16, Buffer.from(units)) : el(4, u(2, units))]));
  const head = Buffer.alloc(128, " ");
  head.write("MATLAB 5.0 MAT-file"); head.fill(0, 116, 124);
  u(2, [0x0100, 0x4d49]).copy(head, 124);
  return Buffer.concat([head, ...vars.map((v) => char(...v)),
    el(14, Buffer.concat([el(6, u(4, [1, 0])), el(5, u(4, [1, 1])), el(1, Buffer.from("c")), char("", vars[0][1], vars[0][2])]))]);
}

test("save -append leaves the other variables as they are, characters past U+FFFF in matrices too", () => {
  // (a 2-by-2 matrix whose first row is one character, two code units; one of three pages; one in a cell)
  const vars: [string, number[], number[]][] = [["m", [2, 2], [0xd83d, 120, 0xde00, 121]], ["p", [1, 2, 2], [0xd83d, 0xde00, 97, 98]], ["t", [1, 2], [97, 98]]];
  const little = matFile(false, vars);
  for (const big of [false, true]) {
    const dir = mkdtempSync(join(tmpdir(), "sb-append-"));
    try {
      writeFileSync(join(dir, "s.mat"), matFile(big, vars));
      writeFileSync(join(dir, "main.m"), "x = 1; save('s.mat', 'x', '-append', '-v6'); x = 2; save('s.mat', 'x', '-append', '-v6'); s = load('s.mat'); disp([s.x size(s.m)])\n");
      const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      // (its one character and a blank, as Sagebrush shows it)
      assert.equal(r.stdout.trim().replace(/ +/g, " "), "2 2 2");
      const after = readFileSync(join(dir, "s.mat"));
      assert.deepEqual(after.subarray(128, little.length), little.subarray(128));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("load keeps the size of text that SciPy wrote, which counts characters", () => {
  // (savemat("s.mat", {"v": "a😀", "w": ["a😀", "bcd"], "o": "😀"}): UTF-8, by columns; and MATLAB's own size, of code units)
  const dir = mkdtempSync(join(tmpdir(), "sb-scipy-"));
  try {
    writeFileSync(join(dir, "s.mat"), matFile(false, [["v", [1, 2], "a😀"], ["w", [2, 3], "ab😀c d"], ["o", [1, 1], "😀"], ["m", [1, 3], "a😀"]]));
    const show = "s = load('s.mat'); disp([size(s.v) size(s.w) size(s.o) size(s.m)]), disp([double(s.v) double(s.o) double(s.m)]), disp(s.w)";
    writeFileSync(join(dir, "main.m"), `${show}\nx = 1; save('s.mat', 'x', '-append', '-v6')\n${show}\n`);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const once = ["1 2 2 3 1 1 1 2", "97 128512 128512 97 128512", "a😀", "bcd"];
    assert.deepEqual(r.stdout.trim().split("\n").map((l) => l.trim().replace(/ +/g, " ")), [...once, ...once]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("tokens are the outermost groups', and regexprep takes several expressions", () => {
  checks([
    "strcmp(regexprep('abc', '(a(b))(c)', '$2'), 'c') && strcmp(regexprep('abc', '(?<q>a(b))(c)', '$<q>$2'), 'abc')",
    "isequal(out(1, 1, @() regexp('andrew', '(and(y|rew))', 'tokens')), {{'andrew'}})",
    "strcmp(regexprep('abc', {'a', 'c'}, 'x'), 'xbx') && strcmp(regexprep('abc', {'a', 'c'}, {'x', 'y'}), 'xby')",
    "isequal(regexprep([\"abc\" \"cab\"], [\"a\" \"c\"], [\"c\" \"y\"]), [\"yby\" \"yyb\"])",
  ]);
  errors([
    ["regexprep('abc', 'a', {'x', 'y'})", "as many expressions"],
  ]);
});

test("intersect of 64-bit integers with complex numbers", () => {
  checks([
    "isequal(intersect(int64([1 2]), [2 3i]), int64(2)) && isa(intersect(int64([1 2]), [2 3i]), 'int64') && isequal(intersect([2 3i], uint64([1 2])), uint64(2))",
    "isequal(out(3, 3, @() intersect(int64([1 2]), [3i 2])), 2) && isequal(intersect(int64([1 2; 3 4]), [3 4; 1 2i], 'rows'), int64([3 4]))",
  ]);
});
