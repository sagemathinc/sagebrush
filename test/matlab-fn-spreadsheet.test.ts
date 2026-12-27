import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { inflateSync } from "node:zlib";

// Spreadsheet files (lib/_matlab_fn/files_spreadsheet.py, _spreadsheet.py): sheetnames, xlsfinfo, xlsread, xlswrite, and
// readmatrix and writematrix with .xlsx, .xlsm and .xls files.  Expected values: what was written, and the rules of the
// functions' MathWorks pages.  FIXTURES are workbooks that other programs made (openpyxl 3.1.5 the .xlsx one, without its
// theme, xlwt 1.3.0 the .xls one), deflated.

const CLI = join(__dirname, "..", "src", "cli.js");
const FIXTURES: Record<string, string> = {
  // sheets "Data & more": Item Mass Length; bolt 2.5 (bold) 30; nut 0.75 -; "washer" <M8> 0.125 2.  "Dates": 2021-03-04, 11.
  // "Formulas": 6; =A1*7 without a value; 8 in C1, merged with C1:D2
  "f.xlsx": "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",
  // sheets "Old": Item Mass; é bolt 2.5 (bold, 0.00); Ж -17.  "More": 2021-03-04; =1+1 without a value; -; 9, merged A4:B5
  "f.xls": "eNrtWE1oE0EU/mZ30/zYpkltC61YQtGqtT2IFy9tqqDFQ2r1ooigqclBmjaS9lIPWq05KoInxUuhHrxURfAHS9GbB6GiB0EQEsWD9CQoeGi7vvd2ImlaoQENVvfbzJuZN9/bfTvv7cxmX82Fc5P3m/MoQTdMLNl+VBXpFBV/oRMCjds2Nwu1j4rtYl3B76NAVnnwtOall2PI8c7DwD3rOUngA5UTOIu+9HAyUkHsEx/iin3oUhblnoFbVIJoEr/qRJ4WuVHkXeHOiOwRzRWRXcTNqeOYi/a179F5fMxolbEgSYVHYvNONLvQgBecxxeuKYfrwd7MmXjqbx5QNDBjrM2ixarGFCjWvcnhZIb7tbiNADBG6Bwa6kwkcqinPJjCNzsCfC088M8irr6yegXSf1+u9/5C75NMXqn3U3BL9dcNCxiHfUqxTRYbELN4xMShVCKLaoRl1bcQS2eSC9gCS3pSDo4mh6iKxUdGiPQ5MpBOjSqoRivAm4MsJqFli0mNOFZNMoFaaYflQQuRywt3vryODfRHT4pmXDYQZ5vZyi7CxkW2IOMgHAcZzG0XuVPkJTnrJmk3i6ynZKe6rb9BNw5MCOeyjLbRdXYL3kS3FbW3Uzs7f/hxS/ZjdAe1p3vz5+qn30Yn0UrTmCB7PibQoTrUzRuMJ9FCrfSC9F5k04rFyWeEtO+23ktrschPHSEs0unx7CjNV6vwlfD5jOeNgPhTh3nT4Rur8A3hm5rvzP4sLfvdRh0eyorRU7TBVyKGnnUfQ1U0xzyrEMbVB8bPqBUzqrBZR83JXlsPedGi+GeykVkSOj6tKUZtJGfpRkydGsy2StizFDhL2Mz4JGliikZBAo3VAu3ChQsXLly4+F+h9MuYqV/xPfqVz6u/6yxSWXI/k/yzOII0HaP0D3E/hqnOYKys/GmERxXOpdZoU/heyDhKV89gEAPix2DZ+Uuv7Kr4ftZsGPp9j1C5118qx88/fP0f4tAVDw==",
};

function run(lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-xls-"));
  for (const [n, b] of Object.entries(FIXTURES)) writeFileSync(join(dir, n), inflateSync(Buffer.from(b, "base64")));
  writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
  const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}
const fails = (code: string) => `try, ${code}; disp('no error'), catch e, disp(e.message), end`;
const each = (f: (x: string) => string[]) => ["xlsx", "xlsm", "xls"].flatMap(f);

test("writematrix and readmatrix: a matrix comes back, with a sheet, a range and the write modes", () => {
  assert.equal(run(["show = @(M) fprintf('%s\\n', mat2str(M));", ...each((x) => [
    `f = 'm.${x}'; A = [1 -2.5; 3e100 0; 1e-7 7]; writematrix(A, f); disp(isequal(readmatrix(f), A))`,
    // (in place: what is outside the data stays; NaN empties a cell, and Inf is 65535)
    "writematrix([NaN Inf], f, 'Range', 'B2'); show(readmatrix(f, 'Range', 'A2:C3'))",
    "writematrix([4 5 6; 7 8 9], f, 'Sheet', 'Two', 'Range', 'D9:C8'); show(readmatrix(f, 'Sheet', 'Two'))",
    "writematrix([10 11], f, 'Sheet', 2, 'WriteMode', 'overwritesheet'); writematrix([12 13 14], f, 'Sheet', 2, 'WriteMode', 'append')",
    "show(readmatrix(f, 'Sheet', 2)); fprintf('%s,', sheetnames(f)); fprintf('\\n')",
    "writematrix(5, f, 'WriteMode', 'replacefile', 'Sheet', 'Two'); fprintf('%s,', sheetnames(f)); show(readmatrix(f))",
  ])]), ("   1\n[3e+100 NaN 65535;1e-07 7 NaN]\n[4 5;7 8]\n[10 11 NaN;12 13 14]\nSheet1,Two,\nTwo,5\n").repeat(3));
});

test("writematrix: 15 significant digits, a single's 7, integers, N-d and empty arrays; numbers for sheets", () => {
  assert.equal(run([
    "writematrix(1/3, 'a.xls'); fprintf('%.17g\\n', readmatrix('a.xls') - 0.333333333333333)",
    "writematrix(single(1/3), 'a.xlsx'); fprintf('%.17g\\n', readmatrix('a.xlsx'))",
    "writematrix(int8([-128 127]), 'b.xlsx'); x = readmatrix('b.xlsx', 'OutputType', 'int8'); fprintf('%d %d %s\\n', x, class(x))",
    "writematrix(reshape(1:8, 2, 2, 2), 'c.xlsx'); disp(readmatrix('c.xlsx'))",
    "writematrix(zeros(0, 3), 'd.xlsx'); disp(size(readmatrix('d.xlsx')))",
    "warning('off', 'Sagebrush:spreadsheet:sheet_added'); writematrix(1, 'e.xlsx', 'Sheet', 3); fprintf('%s,', sheetnames('e.xlsx')); fprintf('\\n')",
    fails("writematrix(-Inf, 'g.xlsx')"), fails("writematrix(1, 'e.xlsx', 'WriteMode', 'append', 'Range', 'A1')"),
    fails("writematrix(zeros(1, 257), 'g.xls')"), fails("writematrix(1, 'g.xlsx', 'Sheet', 'a:b')"), "disp(exist('g.xlsx', 'file'))",
  ]), "0\n0.3333333\n-128 127 int8\n     1     3     5     7\n     2     4     6     8\n     0     0\nSheet1,Sheet2,Sheet3,\n" +
    "writematrix: -Inf can't be written to a spreadsheet file.\nwritematrix: 'Range' can't be used with the write mode 'append'.\n" +
    "The data don't fit: a worksheet of this file format has 65536 rows and 256 columns.\n" +
    "'a:b' can't be the name of a worksheet: a name has 1 to 31 characters, none of : \\ / ? * [ ], and no ' at its ends.\n     0\n");
});

test("xlswrite and xlsread: numbers, texts and all of it; ranges; #N/A in the rest of a larger one", () => {
  assert.equal(run(["show = @(M) fprintf('%s\\n', mat2str(M));", ...each((x) => [
    `f = 'c.${x}'; disp(xlswrite(f, {'T', 'P'; 20, 'low'; 30, 1.5}, 'Lab', 'B3'))`,
    "[n, t, r] = xlsread(f, 'Lab'); show(n), show(size(t)), fprintf('%s|', t{:}), disp(r{2, 1})",
    "show(xlsread(f, 'Lab', 'B4:C5')), show(xlsread(f, 'Lab', 'B:B'))",
    "xlswrite(f, magic(3), 1, 'A1:B2'); xlswrite(f, [5 6; 7 8], 'D1:F3'); show(xlsread(f))",
    "[s, sh] = xlsfinfo(f); disp(s), fprintf('%s,', sh{:}); fprintf('\\n')",
  ]), "[~, ~, r] = xlsread('c.xlsx'); show(size(r)), disp(r{3, 6})", fails("[~, t] = xlsread('c.xls')"),
    "[~, ~, m] = xlsfinfo('c.xlsx'); disp(m), [~, ~, m] = xlsfinfo('c.xls'); disp(m)"]),
  ("   1\n[20 NaN;30 1.5]\n[2 2]\nT||P|low|    20\n[20 NaN;30 1.5]\n[20;30]\n[8 1 NaN 5 6;3 5 NaN 7 8]\n" +
    "Microsoft Excel Spreadsheet\nSheet1,Sheet2,Sheet3,Lab,\n").repeat(3) + "[3 6]\n#N/A\n" +
    "xlsread: the text output of an .xls file with error values, or with columns of numbers before its texts, is not supported in Sagebrush: save the file as .xlsx.\n" +
    "xlOpenXMLWorkbook\nxlExcel8\n");
});

test("xlswrite: what it refuses, its status and message, and the extension it adds", () => {
  assert.equal(run([
    "warning('off', 'all'); [s, m] = xlswrite('a.xlsx', [1 2], 'New'); disp(s), disp(m.identifier)",
    "[s, m] = xlswrite('a.xlsx', [1 2], 'New'); disp(isempty(m.message))",
    "disp(xlswrite('none/a.xlsx', 1))",
    "xlswrite('b', 3); disp(exist('b.xls', 'file')), disp(xlsread('b'))",
    "xlswrite('a.xlsx', {[1 2], 'x'; '', NaN}); [~, t, r] = xlsread('a.xlsx'); disp(size(r)), disp(t{1})",
    fails("xlswrite('a.csv', 1)"), fails("xlswrite('z.xlsx', 'abc')"), fails("xlswrite('z.xlsx', true)"), fails("xlswrite('z.xlsx', [1 2], 1, 'A1:B2')"),
    fails("xlswrite('z.xlsx', 1i)"), fails("xlswrite('z.xlsx', [])"), fails("xlswrite('z.xlsx')"), fails("xlsread('a.xlsx', -1)"), "disp(exist('z.xlsx', 'file'))",
  ]), "   1\nSagebrush:spreadsheet:sheet_added\n   1\n   0\n     2\n     3\n     1     1\nx\n" +
    "xlswrite: '.csv' files are not supported in Sagebrush: use .xlsx, .xlsm or .xls; writematrix writes .csv files.\n" +
    "xlswrite: a char array is not supported in Sagebrush: write {'text'} to put a text into one cell.\n" +
    "xlswrite: logical arrays are not supported in Sagebrush: write double(A) for zeros and ones.\n" +
    "xlswrite: a range larger than a scalar or a vector is not supported in Sagebrush: give its first cell.\n" +
    "xlswrite: complex values are not supported in Sagebrush.\nxlswrite: there is nothing to write: the array is empty.\n" +
    "Not enough input arguments.\nxlsread: choosing the data in an Excel window needs Excel for Windows: it is not supported in Sagebrush.\n     0\n");
});

test("other programs' files: shared texts, formats, dates, formulas without a value, merged cells; and changes to them", () => {
  assert.equal(run([
    "fprintf('%s,', sheetnames('f.xlsx'), sheetnames('f.xls')); fprintf('\\n')",
    // (the row of names is no data, and a column of texts is NaN)
    "disp(readmatrix('f.xlsx')), disp(readmatrix('f.xlsx', 'Range', 'B2:C4')), disp(readmatrix('f.xls'))",
    "[n, t] = xlsread('f.xlsx'); disp(n), disp(t{4, 1}), [~, t] = xlsread('f.xls'); disp(double(t{3, 1})), disp(double(t{2, 1}(1)))",
    // (2021-03-04 is 44259 days after 1899-12-30)
    "disp(xlsread('f.xlsx', 'Dates')), disp(xlsread('f.xls', 'More', 'A1'))",
    fails("readmatrix('f.xlsx', 'Sheet', 'Dates')"), fails("readmatrix('f.xlsx', 'Sheet', 3)"),
    "disp(readmatrix('f.xlsx', 'Sheet', 3, 'Range', 'C1:D2'))",
    fails("writematrix(1, 'f.xlsx', 'Sheet', 3, 'Range', 'D2')"), fails("writematrix(1, 'f.xls', 'Sheet', 2, 'Range', 'B4')"),
    fails("readmatrix('f.xlsx', 'Sheet', 'dates')"), fails("sheetnames('main.m')"),
    // (a change keeps the rest, and texts are added to those there)
    "for f = {'f.xlsx', 'f.xls'}, xlswrite(f{1}, {'pin', 4; 'rod', 5}, 1, 'A4'); [n, t] = xlsread(f{1}); disp(n), fprintf('%s;', t{2:5, 1}); fprintf('\\n'), end",
    "disp(numel(sheetnames('f.xls'))), disp(xlsread('f.xls', 'More', 'A4'))",
  ]), "Data & more,Dates,Formulas,Old,More,\n" +
    "       NaN    2.5000   30.0000\n       NaN    0.7500       NaN\n       NaN    0.1250    2.0000\n" +
    "    2.5000   30.0000\n    0.7500       NaN\n    0.1250    2.0000\n       NaN    2.5000\n       NaN  -17.0000\n" +
    "    2.5000   30.0000\n    0.7500       NaN\n    0.1250    2.0000\n\"washer\" <M8>\n        1046\n   233\n" +
    "       44259          11\n       44259\n" +
    "readmatrix: dates in a spreadsheet are not supported in Sagebrush; xlsread gives Excel's serial date numbers.\n" +
    "readmatrix: there are formulas whose current values are not in the file: open it in a spreadsheet program and save it there.\n" +
    "     8   NaN\n   NaN   NaN\n" +
    "The cells C1:D2 are merged: writing to others of them than the first is not supported in Sagebrush.\n" +
    "The cells A4:B5 are merged: writing to others of them than the first is not supported in Sagebrush.\n" +
    "readmatrix: the file has no worksheet 'dates'; there is 'Dates'.\n" +
    "sheetnames: 'main.m' is not an Excel workbook (.xlsx, .xlsm or .xls).\n" +
    "    2.5000   30.0000\n    0.7500       NaN\n    4.0000    2.0000\n    5.0000       NaN\nbolt;nut;pin;rod;\n" +
    "    2.5000\n  -17.0000\n    4.0000\n    5.0000\né bolt;Ж;pin;rod;\n     2\n     9\n");
});

test("a change to a workbook with formulas: their old values are refused until a spreadsheet program has calculated them", () => {
  // (the value of A2 = A1*7 put into the file as a spreadsheet program does, then A1 changed)
  const py = [
    "import re, _matlab",
    "from _matlab_fn import _spreadsheet as s",
    "b = s.open_book(open('f.xlsx', 'rb').read())",
    "part = b.parts[2]",
    "t = b._text(part)",
    "t2 = re.sub(r'(<f>A1\\*7</f>)<v ?/>|(<f>A1\\*7</f>)<v></v>', '<f>A1*7</f><v>42</v>', t)",
    "assert t2 != t, t",
    "b._set(part, t2)",
    "b._formulas = lambda: b._set(b.wb, b._text(b.wb).replace(' fullCalcOnLoad=\"1\"', ''))",
    "open('g.xlsx', 'wb').write(b.save())",
  ].join("\n");
  const dir = mkdtempSync(join(tmpdir(), "sb-xls-"));
  writeFileSync(join(dir, "f.xlsx"), inflateSync(Buffer.from(FIXTURES["f.xlsx"], "base64")));
  writeFileSync(join(dir, "p.py"), py);
  writeFileSync(join(dir, "main.m"), [
    "disp(readmatrix('g.xlsx', 'Sheet', 3, 'Range', 'A1:A2')')",
    "writematrix(9, 'g.xlsx', 'Sheet', 3)",
    fails("readmatrix('g.xlsx', 'Sheet', 3, 'Range', 'A1:A2')"), "disp(readmatrix('g.xlsx', 'Sheet', 3, 'Range', 'A1:A1'))",
  ].join("\n"));
  const go = (a: string[]) => {
    const r = spawnSync(process.execPath, [CLI, ...a], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout;
  };
  go(["p.py"]);
  assert.equal(go(["--matlab", "main.m"]), "     6    42\nreadmatrix: there are formulas whose current values are not in the file: open it in a spreadsheet program and save it there.\n     9\n");
});

test("readmatrix: where the data begin, and what it leaves to the caller", () => {
  assert.equal(run([
    "xlswrite('a.xlsx', {'t', 'v'; 1, 2; 3, 'n/a'; 5, 6}, 1); disp(readmatrix('a.xlsx')), disp(readmatrix('a.xlsx', 'NumHeaderLines', 2))",
    "disp(readmatrix('a.xlsx', 'Range', 'A3')), disp(readmatrix('a.xlsx', 'Range', [2 1 3 1])), disp(readmatrix('a.xlsx', 'Range', 'B:B'))",
    fails("readmatrix('a.xlsx', 'Range', 'A1:B3')"), fails("readmatrix('a.xlsx', 'Range', 'A')"),
    "xlswrite('b.xlsx', {'t', 2001; 1, 2}, 1);", fails("readmatrix('b.xlsx')"),
    "xlswrite('c.xlsx', {'12', 3}, 1);", fails("readmatrix('c.xlsx')"),
    fails("readmatrix('c.xlsx', 'Sheet', 4)"), fails("readmatrix('d.xlsx')"),
  ]), "     1     2\n     3   NaN\n     5     6\n     3   NaN\n     5     6\n     3   NaN\n     5     6\n     1\n     3\n     2\n   NaN\n     6\n" +
    "readmatrix: the first row of the range has text and no number: begin the range at the data.\n" +
    "readmatrix: the range 'A' is not supported in Sagebrush: write it as 'B2:D9' (named ranges are not read).\n" +
    "readmatrix: the first row with a number also has text above other numbers: say with 'NumHeaderLines' or 'Range' where the data begin.\n" +
    "readmatrix: the cell A1 has the number '12' stored as text, which is not supported in Sagebrush.\n" +
    "readmatrix: there is no worksheet 4: the file has 3.\n" +
    "Unable to find or open 'd.xlsx'. Check the path and filename or file permissions.\n");
});

// Python that puts formulas into the workbooks a.xlsx and a.xls as a spreadsheet program does (with the values it calculated
// last), and shows a workbook's cells.  The formula's record is [MS-XLS]'s Formula, with a value of 8 bytes.
const PATCH = [
  "import re, struct",
  "from _matlab_fn import _spreadsheet as s",
  "rec = s._rec",
  "def load(n): return s.open_book(open(n, 'rb').read())",
  "def formula(kind, row, xml, value, more=()):",
  "    b = load('a.' + kind)",
  "    if kind == 'xlsx':",
  "        t = b._text(b.parts[0])",
  "        t = t.replace('</sheetData>', '<row r=\"%d\"><c r=\"A%d\"%s</c></row></sheetData>' % (row, row, xml))",
  "        b._set(b.parts[0], t)",
  "        b._formulas = lambda: None",
  "    else:",
  "        b.put(0, {(row - 1, 0): 0.0})",
  // (the formula is 1, PtgInt)
  "        new = [(6, struct.pack('<HHH', row - 1, 0, 15) + value + struct.pack('<HIH', 0, 0, 3) + b'\\x1e\\x01\\x00'), *more]",
  "        out = []",
  "        for k, d in b.sheets[0]: out += new if k == 0x203 and d[:2] == struct.pack('<H', row - 1) else [(k, d)]",
  "        b.sheets[0] = out",
  // (the values are right: no Uncalced record)
  "        s._rec = lambda k, d=b'': b'' if k == 0x5E else rec(k, d)",
  "    open('b.' + kind, 'wb').write(b.save())",
  "    s._rec = rec",
  "text = lambda k: b'%c\\0\\0\\0\\0\\0\\xff\\xff' % k",
  "def show(n):",
  "    b = load(n)",
  "    if n.endswith('x'): print(re.search('<sheetData>.*</sheetData>', b._text(b.parts[0]), re.S).group(0))",
  "    else: print([(k, struct.unpack('<HH', d[:4])) for k, d in b.sheets[0] if k in (6, 0x203)])",
];

/** programs (.py or .m by turns) in one new folder; each one's output */
function steps(programs: [string, string[]][]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-xls-"));
  return programs.map(([kind, lines], i) => {
    const name = `p${i}.${kind}`;
    writeFileSync(join(dir, name), (kind === "py" ? [...PATCH, ...lines] : lines).join("\n") + "\n");
    const r = spawnSync(process.execPath, [CLI, ...(kind === "py" ? [name] : ["--matlab", name])], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout;
  });
}
const F = "<f>IF(A1=1,\"\",A1)</f>";

test("append goes below the last formula, one that gives an empty text too, and keeps it", () => {
  const all = steps([["m", ["writematrix(1, 'a.xlsx'), writematrix(1, 'a.xls')"]],
    ["py", [`formula('xlsx', 2, ''' t="str">${F}<v></v>''', None)`, "formula('xls', 2, None, text(3))"]],
    ["m", ["for x = {'b.xlsx', 'b.xls'}, writematrix([3 4], x{1}, 'WriteMode', 'append'); disp(readmatrix(x{1}, 'Range', 'A3:B3')), end",
      // (and a written cell, not a formula, with an empty text)
      "writematrix(1, 'a.xlsx')"]],
    ["py", ["show('b.xlsx'); show('b.xls')", `formula('xlsx', 2, ''' t="inlineStr"><is><t></t></is>''', None)`]],
    ["m", [fails("writematrix(3, 'b.xlsx', 'WriteMode', 'append')"), "writematrix(3, 'b.xlsx', 'Range', 'A3'); disp(readmatrix('b.xlsx'))"]]]);
  assert.equal(all[2], "     3     4\n     3     4\n");
  assert.equal(all[3], `<sheetData><row r="1"><c r="A1"><v>1</v></c></row><row r="2"><c r="A2" t="str">${F}<v></v></c></row>` +
    `<row r="3"><c r="A3"><v>3</v></c><c r="B3"><v>4</v></c></row></sheetData>\n[(515, (0, 0)), (6, (1, 0)), (515, (2, 0)), (515, (2, 1))]\n`);
  assert.equal(all[4], "writematrix: the cell A2, at the edge of the data, has an empty text, and the documentation doesn't say whether it is part of " +
    "them: give the first cell of the new rows as the 'Range'.\n     1\n   NaN\n     3\n");
});

test("a formula without a value in the file is refused, whatever its cell looks like, and an empty text at the edge of the data", () => {
  const none = (f: string) => `${f}: there are formulas whose current values are not in the file: open it in a spreadsheet program and save it there.\n`;
  const read = ["for x = {'b.xlsx', 'b.xls'}", fails("disp(xlsread(x{1}))"), fails("disp(readmatrix(x{1}))"), fails("disp(readcell(x{1}))"), "end"];
  const got = steps([["m", ["writematrix(1, 'a.xlsx'), writematrix(1, 'a.xls')"]],
    // (no value: an empty v, one of a text's cell that isn't there; in .xls a text whose record isn't there)
    ["py", ["formula('xlsx', 2, '><f>A1*2</f><v></v>', None); formula('xls', 2, None, text(0))"]], ["m", read],
    ["py", ["formula('xlsx', 2, ' t=\"str\"><f>A1*2</f>', None)"]], ["m", [read[0].replace(", 'b.xls'", ""), ...read.slice(1)]],
    ["py", ["formula('xlsx', 2, ' t=\"str\"><f>A1*2</f><v></v>', None); formula('xls', 2, None, text(0), [(0x207, b'\\0\\0\\0')])"]],
    ["m", [...read, "disp(readmatrix('b.xlsx', 'Range', 'A1:A2')'), disp(readmatrix('b.xls', 'Range', 'A1:A2')')", "disp(readcell('b.xlsx', 'Range', 'A1:A1'))",
      fails("[n, t] = xlsread('b.xlsx')"), fails("[n, t, r] = xlsread('b.xls')")]],
    // (out of date once a cell is changed, for readcell too)
    ["py", ["formula('xlsx', 2, '><f>A1*2</f><v>2</v>', None); formula('xls', 2, None, struct.pack('<d', 2.0))"]],
    ["m", ["disp(readcell('b.xlsx')'), disp(readcell('b.xls')')", "writematrix(5, 'b.xlsx'), writematrix(5, 'b.xls')",
      fails("readcell('b.xlsx')"), fails("readcell('b.xls')"), "disp(readcell('b.xls', 'Range', 'A1:A1'))"]]]);
  const cell = "readcell: a formula whose current value isn't in the file, at A2, is not supported in Sagebrush.\n";
  const both = none("xlsread") + none("readmatrix") + cell;
  assert.equal(got[2], both + both);
  assert.equal(got[4], both);
  const edge = (f: string, what: string) => `${f}: the cell A2, at the edge of the data, has an empty text as its formula's result, and the documentation doesn't say whether it is part of them: ${what}.\n`;
  const blank = "     1\nno error\n" + edge("readmatrix", "give the data's range with its corners, as 'B2:D9'") +
    "readcell: an empty text (whether it is read as missing isn't documented), at A2, is not supported in Sagebrush.\n";
  assert.equal(got[6], blank + blank + "     1   NaN\n     1   NaN\n    {[1]}\n" + edge("xlsread", "give the texts' range, or ask for num only") +
    "xlsread: what raw has for a cell with an empty text (A2) is not documented: ask for num and txt only.\n");
  assert.equal(got[8], "    {[1]}    {[2]}\n    {[1]}    {[2]}\n" + cell + cell + "    {[5]}\n");
});

test("a finite number that a cell can't hold is refused, and the file stays as it was", () => {
  assert.equal(run([
    "for x = {'a.xlsx', 'a.xls'}, f = x{1}; writematrix(7, f)",
    fails("writematrix(realmax, f)"), fails("writematrix(-realmax, f)"), fails("writematrix([1 5e-324], f)"), fails("xlswrite(f, -1e-310)"),
    "disp(readmatrix(f)); writematrix([1.79769313486231e308 2.3e-308 -1e308], f); fprintf('%.15g ', readmatrix(f)); fprintf('\\n')",
    "xlswrite(f, [realmax -realmax]); disp(isequal(xlsread(f, 1, 'A1:B1'), [realmax -realmax])), writematrix(Inf, f, 'WriteMode', 'replacefile'); disp(readmatrix(f)), end",
    fails("writecell({1e-320}, 'c.xlsx')"), "disp(exist('c.xlsx', 'file'))",
  ]), ("writematrix: 1.7976931348623157e+308 can't be written: with the 15 significant digits of a spreadsheet's numbers it is beyond the largest number a cell holds; xlswrite writes all digits.\n" +
    "writematrix: -1.7976931348623157e+308 can't be written: with the 15 significant digits of a spreadsheet's numbers it is beyond the largest number a cell holds; xlswrite writes all digits.\n" +
    "writematrix: 4.94066e-324 is closer to 0 than the numbers a spreadsheet's cell holds (at least 2.2251e-308): write 0 instead of it.\n" +
    "xlswrite: -1e-310 is closer to 0 than the numbers a spreadsheet's cell holds (at least 2.2251e-308): write 0 instead of it.\n" +
    "     7\n1.79769313486231e+308 2.3e-308 -1e+308 \n   1\n       65535\n").repeat(2) +
    "writecell: a number closer to 0 than 2.2251e-308, the least a spreadsheet's cell holds, is not supported in Sagebrush.\n     0\n");
});

test("FileType: 'text' for a spreadsheet's name is refused, unknown types too; numbers as text above the first number", () => {
  assert.equal(run([
    fails("writematrix([1 2], 'a.xlsx', 'FileType', 'text')"), fails("writematrix(1, 'a.xls', FileType=\"txt\")"), "disp(exist('a.xlsx', 'file'))",
    "writematrix([1 2], 'a.xlsx', 'FileType', 'spreadsheet'); disp(readmatrix('a.xlsx', 'FileType', 'spreadsheet'))",
    fails("readmatrix('a.xlsx', 'FileType', 'text')"), fails("readmatrix('a.csv', 'FileType', 'sheet')"),
    "writematrix([3 4], 'a.csv', 'FileType', 'text'); disp(readmatrix('a.csv', 'FileType', 'text'))",
    "xlswrite('b.xlsx', {'12'; 34}), xlswrite('c.xls', {'a', 'NaN'; 1, 2}), xlswrite('d.xlsx', {'2024', 'v'; 1, 2})",
    ...["b.xlsx", "c.xls", "d.xlsx"].map((f) => fails(`readmatrix('${f}')`)), fails("readmatrix('b.xlsx', 'Range', 'A:A')"),
    "disp(readmatrix('d.xlsx', 'NumHeaderLines', 1)), disp(xlsread('b.xlsx'))",
  ]), "writematrix: 'FileType', 'text' for a file named 'a.xlsx' is not supported in Sagebrush: a text file's name ends in .txt, .dat or .csv.\n" +
    "writematrix: 'FileType' is 'spreadsheet' or 'text'.\n     0\n     1     2\n" +
    "readmatrix: 'FileType', 'text' for a file named 'a.xlsx' is not supported in Sagebrush: a text file's name ends in .txt, .dat or .csv.\n" +
    "readmatrix: 'FileType' is 'spreadsheet' or 'text'.\n     3     4\n" +
    [["A1", "12"], ["B1", "NaN"], ["A1", "2024"], ["A1", "12"]].map(([c, v]) => `readmatrix: the cell ${c}, above the first number, has the number '${v}' stored as text: say with 'NumHeaderLines' or 'Range' where the data begin.\n`).join("") +
    "     1     2\n    34\n");
});
