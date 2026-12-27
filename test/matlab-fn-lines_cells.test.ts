import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_fn/files_lines.py: writelines, readlines, writecell, readcell.  Expected values are the rules of the
// functions' documentation pages, or the bytes and cells given here.
const CLI = join(__dirname, "..", "src", "cli.js");
const inDir = (f: (d: string, m: (lines: string[]) => string) => void) => {
  const d = mkdtempSync(join(tmpdir(), "sagebrush-lines-"));
  try {
    f(d, (lines) => {
      const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", cwd: d, encoding: "utf8", timeout: 120000 });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      return r.stdout;
    });
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
// a line for each statement: "ok", or the error it stops with
const tries = (codes: string[]) => codes.map((c) => `try, ${c}; disp('ok'), catch e, disp(e.message), end`);

test("writelines: line endings, the trailing one's rules, append and encodings, byte for byte", () => inDir((d, m) => {
  m([
    'writelines(["p" "r"; "q" ""], "a.txt")',
    'writelines("p" + newline, "b.txt")',
    'writelines("p" + newline, "c.txt", TrailingLineEndingRule="always")',
    'writelines({\'p\', \'q\'}, \'d.txt\', \'TrailingLineEndingRule\', \'never\', \'LineEnding\', \'\\r\\n\')',
    'writelines(\'r\', "d.txt", WriteMode="append")',
    'writelines("é", "e.txt"), writelines("é", "f.txt", Encoding="ISO-8859-1")',
    'writelines(\'\', "g.txt")',
  ]);
  const got = (n: string) => readFileSync(join(d, n + ".txt")).toString("latin1");
  assert.deepEqual("abcdefg".split("").map(got), ["p\nq\nr\n", "p\n", "p\n\n", "p\r\nqr\n", "\xc3\xa9\n", "\xe9\n", "\n"]);
}));

test("readlines: line endings, white space and empty lines", () => inDir((d, m) => {
  writeFileSync(join(d, "a.txt"), "\ufeffp \r\n\r\n\tq\rr\n");
  writeFileSync(join(d, "b.txt"), "x;y\nz");
  writeFileSync(join(d, "c.txt"), Buffer.from([0xe9, 10]));
  assert.equal(m([
    "s = readlines('a.txt'); disp(size(s)); disp(strlength(s)')",
    "disp(strlength(readlines('a.txt', WhitespaceRule='trim', EmptyLineRule='skip'))')",
    "disp(strlength(readlines('a.txt', WhitespaceRule='trimleading'))')",
    "disp(strlength(readlines('b.txt', LineEnding=';'))')",
    "disp(double(char(readlines('c.txt', Encoding='windows-1252', EmptyLineRule='skip'))))",
    ...tries(["readlines('c.txt')", "readlines('a.txt', EmptyLineRule='error')", "readlines('https://example.com/a.txt')", "readlines('none.txt')"]),
  ]), [
    "     5     1", "     2     0     2     1     0", "     1     1     1", "     2     0     1     1     0", "     1     3", "   233",
    "readlines: the file isn't UTF-8 text; name its encoding with 'Encoding'. Finding another encoding is not supported in Sagebrush.",
    "readlines: line 2 of 'a.txt' is empty.",
    "readlines: a file at a URL is not supported in Sagebrush.",
    "Unable to find or open 'none.txt'. Check the path and filename or file permissions.", "",
  ].join("\n"));
}));

test("writecell: a text file's numbers, quotes, dates, delimiters and dimensions", () => inDir((d, m) => {
  m([
    "writecell({1/3, single(1/3), int8(-7), true, -Inf; 'a b', \"c,d\", 'e\"f', [], string(missing)}, 'a.csv')",
    "writecell({datetime(2022, 5, 6), datetime(2022, 5, 6, 7, 8, 9), hours(3), 'a,b'}, 'b', 'Delimiter', 'bar')",
    "writecell({'x', 2}, 'b.txt', 'WriteMode', 'append', 'QuoteStrings', 'all')",
    "writecell(reshape({1, 2, 3, 4, 5, 6, 7, 8}, 2, 2, 2), 'c.dat', 'Delimiter', ';')",
    "writecell({'a,b'}, 'd.csv', 'QuoteStrings', 'none')",
  ]);
  const got = (n: string) => readFileSync(join(d, n), "utf8");
  assert.equal(got("a.csv"), '0.333333333333333,0.3333333,-7,1,-Inf\na b,"c,d","e""f",,\n');
  assert.equal(got("b.txt"), '06-May-2022|06-May-2022 07:08:09|3 hr|a,b\n"x",2\n');
  assert.equal(got("c.dat"), "1;3;5;7\n2;4;6;8\n");
  assert.equal(got("d.csv"), "a,b\n");
}));

test("readcell: a text file's fields", () => inDir((d, m) => {
  writeFileSync(join(d, "a.csv"), 'title\n1;-2.5e3; x y ;"p;""q"""\r\n\n;NaN;06-May-2022;"r\ns"\n');
  writeFileSync(join(d, "b.csv"), "Marketing 2020,3\n1.2.3,4\n");
  assert.equal(m([
    "C = readcell('a.csv', 'NumHeaderLines', 1);",
    "disp(size(C)), disp(isequaln(C([1 3 5 7 4]), {1, -2500, 'x y', 'p;\"q\"', NaN})), disp(class(C{2, 1}))",
    "disp(isequal(C{2, 3}, datetime(2022, 5, 6))), disp(isequal(C{2, 4}, ['r' newline 's']))",
    "D = readcell('a.csv', 'NumHeaderLines', 1, 'TextType', 'string', 'DatetimeType', 'text'); disp(D{2, 3} == \"06-May-2022\")",
    "disp(isequal(readcell('b.csv'), {'Marketing 2020', 3; '1.2.3', 4}))",
  ]), ["     2     4", "   1", "missing", "   1", "   1", "   1", "   1", ""].join("\n"));
}));

test("writecell and readcell: both spreadsheet formats keep each kind of value", () => inDir((_d, m) => {
  for (const ext of ["xls", "xlsx"])
    assert.equal(m([
      `f = 'a.${ext}'; long = [repmat('ab', 1, 9000) char(26085)];`,
      "C = {0.1, -1e-300, 'é <&> _x0041_'; datetime(2024, 2, 29, 23, 59, 58), true, long; \"s\", int16(-3), datetime(1999, 12, 31)};",
      "writecell(C, f); R = readcell(f); disp(isequal(R, {0.1, -1e-300, C{1, 3}; C{2, 1}, true, long; 's', -3, C{3, 3}})), disp(class(R{2, 2}))",
      "writecell({NaN, Inf, hours(2)}, f, 'Range', 'b2'); R = readcell(f); disp(class(R{2, 2})), disp(R{2, 3}), disp(R{2, 1} == C{2, 1})",
      "disp(size(R)), disp(R{2, 4 - 1})",
      "writecell({1, 2; 3, 4}, f, 'Sheet', 'New', 'Range', 'C2:C3'); writecell({9}, f, 'Sheet', 'New', 'WriteMode', 'overwritesheet')",
      "writecell({5, 6}, f, 'Sheet', 'new', 'WriteMode', 'append'); R = readcell(f, 'Sheet', 2); disp([R{[1 2 4]}]), disp(class(R{1, 2})), disp(size(readcell(f)))",
      "writecell({'only'}, f, 'WriteMode', 'replacefile'); disp(isequal(readcell(f), {'only'}))",
      ...tries(["readcell(f, 'Sheet', 2)"]),
      "s = num2cell(reshape(1:12, 4, 3)); writecell(s, f); disp(isequal(readcell(f, 'Range', 'B2:C3'), s(2:3, 2:3))), disp(size(readcell(f, 'Range', 'A3:C9'))), disp(size(readcell(f, 'Range', [2 2])))",
    ]), ["   1", "logical", "missing", "       65535", "   1", "     3     4", "       65535",
      "     9     5     6", "missing", "     3     4", "   1",
      `readcell: 'a.${ext}' has no sheet 2.`, "   1", "     2     3", "     3     2", ""].join("\n"));
}));

test("writecell and readcell: what is refused", () => inDir((d, m) => {
  writeFileSync(join(d, "iso.csv"), "a,2022-05-06\n");
  writeFileSync(join(d, "clock.csv"), "a,01:30:00\n");
  writeFileSync(join(d, "ragged.csv"), "a,b\nc\n");
  writeFileSync(join(d, "words.txt"), "New Orleans\nReno\n");
  writeFileSync(join(d, "two.txt"), "a,b;c\n");
  writeFileSync(join(d, "bad.xlsx"), "PK\x03\x04 no");
  const out = m(tries([
    "writecell({1})", "writecell({NaN}, 'z.csv')", "writecell({[1 2]}, 'z.csv')", "writecell({1i}, 'z.csv')", "writecell({{1}}, 'z.csv')",
    "writecell([1 2], 'z.csv')", "writecell({1}, 'z.xlsm')", "writecell({1}, 'z.csv', 'Sheet', 1)", "writecell({-Inf}, 'z.xls')",
    "readcell('iso.csv')", "readcell('clock.csv')", "readcell('ragged.csv')", "readcell('words.txt')", "readcell('two.txt')", "readcell('bad.xlsx')",
    "writecell({1}, 'bad.xlsx')", "writecell({1}, 'z.xls', 'Range', 'A1', 'WriteMode', 'append')", "writecell({1}, 'z.csv', 'Nope', 1)",
    "writecell(repmat({1}, 1, 257), 'z.xls')", "readcell('iso.csv', 'DatetimeType', 'text')", "readcell('words.txt', 'Delimiter', 'comma')",
  ])).trimEnd().split("\n");
  assert.equal(out.length, 21);
  assert.deepEqual(out.map((l) => l === "ok"), out.map((_, i) => i >= 19), out.join("\n"));
  assert.ok(out.slice(0, 19).every((l) => /^(writecell|readcell): /.test(l)), out.join("\n"));
}));
