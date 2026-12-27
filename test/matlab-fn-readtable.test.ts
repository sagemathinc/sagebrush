import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_fn/files_readtable.py and files_writetable.py: text files as tables, cells and lines. The expected values follow
// from the rules on the functions' pages, worked out by hand.
const CLI = __dirname + "/../src/cli.js";
/** what a program prints in a folder of its own, and the files it left there; files: those it finds */
const run = (lines: string[], files: Record<string, string | Buffer> = {}, left: string[] = []) => new Promise<{ out: string; err: string; left: Buffer[] }>((done, fail) => {
  const cwd = mkdtempSync(join(tmpdir(), "readtable-"));
  for (const [k, v] of Object.entries(files)) writeFileSync(join(cwd, k), v);
  const p = spawn(process.execPath, [CLI, "--matlab"], { cwd });
  let out = "", err = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (err += d));
  p.on("error", fail);
  p.on("close", (code) => {
    try {
      assert.equal(code, 0, out + err);
      done({ out, err, left: left.map((f) => readFileSync(join(cwd, f))) });
    } catch (e) { fail(e); } finally { rmSync(cwd, { recursive: true }); }
  });
  p.stdin.end(lines.join("\n") + "\n");
});
/** each pair is an expression and the one it must equal (isequaln), after its setup */
const same = async (files: Record<string, string | Buffer>, cases: [string, string, string][]) => {
  const { out } = await run([...cases.map(([s, a, b], i) => `try, ${s}\nif ~isequaln(${a}, ${b}), disp('${i}'), end, catch e, disp(['${i} ' e.message]), end`), "disp('end')"], files);
  assert.deepEqual(out.trim().split("\n").filter((l) => l !== "end").map((l) => [l, cases[parseInt(l)]]), []);
};
const errors = async (files: Record<string, string | Buffer>, cases: [string, RegExp][]) => {
  const { out } = await run(cases.map(([a]) => `try, ${a}; disp('no error'), catch e, disp(strrep(e.message, newline, ' ')), end`), files);
  const got = out.trimEnd().split("\n");
  cases.forEach(([a, r], i) => assert.match(got[i] ?? "", r, a));
};
const names = (t: string) => `${t}.Properties.VariableNames`;

describe("text files as tables, cells and lines", { concurrency: 4 }, () => {
test("readtable finds the delimiter, the names and the types", () => same({
  "a.csv": "id,name,when,took\n1,Ann,2021-03-04,01:02:03\n,\"Lee, Bo\",,\n3,\"say \"\"hi\"\"\",2021-03-06,00:00:10\n",
  "plain.txt": "4\t5\r\n6\t-7e1\r\n", "bar.dat": "k|v\nNaN|-Inf\n2|.5\n", "blank.txt": "p   q\n1  20\n 300 4\n", "one.csv": "w\n8\n9",
  "title.csv": "My data\nmore words\na,b\n1,2\n3\n", "hex.csv": "h,b\n0xFF,0b11\n0x1,0B0\n", "wide.csv": "h\n0x100\n0x1\n",
  "row.csv": "Ann,5\nBo,6\n", "us.csv": "d\n12/25/2020\n01/02/2021\n", "end.csv": "a,b,\n1,2,\n",
}, [
  ["T = readtable('a.csv');", "T.id", "[1; NaN; 3]"], ["", "T.name", "{'Ann'; 'Lee, Bo'; 'say \"hi\"'}"], ["", "T.when", "[datetime(2021, 3, 4); NaT; datetime(2021, 3, 6)]"],
  ["", "T.took", "seconds([3723; NaN; 10])"], ["", names("T"), "{'id', 'name', 'when', 'took'}"], ["", "char(T.when(1))", "'2021-03-04'"],
  ["T = readtable('plain.txt');", "T{:, :}", "[4 5; 6 -70]"], ["", names("T"), "{'Var1', 'Var2'}"], ["T = readtable('bar.dat');", "[T.k T.v]", "[NaN -Inf; 2 0.5]"],
  ["T = readtable('blank.txt');", "[T.p T.q]", "[1 20; 300 4]"], ["T = readtable('one.csv');", "T.w", "[8; 9]"], ["T = readtable('title.csv');", "[T.a T.b]", "[1 2; 3 NaN]"],
  ["T = readtable('hex.csv');", "T.h", "uint8([255; 1])"], ["", "T.b", "uint8([3; 0])"], ["T = readtable('wide.csv');", "class(T.h)", "'uint16'"],
  ["T = readtable('row.csv');", "T.Var1", "{'Ann'; 'Bo'}"], ["", "T.Var2", "[5; 6]"], ["T = readtable('us.csv');", "T.d", "[datetime(2020, 12, 25); datetime(2021, 1, 2)]"],
  ["T = readtable('end.csv');", "size(T)", "[1 2]"],
]));

test("readtable's arguments", () => same({
  "t.csv": "a,b\nx,1\ny,2\n", "na.csv": "a,b\n1,none\n-,4\n", "eu.csv": "p;q\n1.234,5;1\n0,25;2\n", "h.csv": "junk,\n1;2\nu v,w\n3,4\n", "c.csv": "# one\na,b\n # two\n5,6\n",
  "u.csv": "a,b\nm,kg\n1,2\n", "money.csv": "v\n$5\n$1.5\n", "rows.csv": "key,n\nr1,7\nr2,8\n", "x.csv": "a,b\n1,2,3,4\n5,6\n", "latin.csv": Buffer.from([0x61, 0x2c, 0x62, 10, 0xe9, 0x2c, 0x31, 10]),
}, [
  ["T = readtable('t.csv', 'ReadVariableNames', false, 'Delimiter', ';');", "T.Var1", "{'a,b'; 'x,1'; 'y,2'}"], ["T = readtable('t.csv', TextType=\"string\");", "T.a", "[\"x\"; \"y\"]"],
  ["T = readtable('na.csv', TreatAsMissing=[\"none\" \"-\"]);", "[T.a T.b]", "[1 NaN; NaN 4]"], ["T = readtable('na.csv', TreatAsMissing=[\"none\" \"-\"], MissingRule=\"omitrow\");", "height(T)", "0"],
  ["T = readtable('eu.csv', DecimalSeparator=\",\", ThousandsSeparator=\".\");", "T.p", "[1234.5; 0.25]"],
  ["T = readtable('h.csv', NumHeaderLines=2, VariableNamingRule=\"preserve\");", names("T"), "{'u v', 'w'}"], ["", "T.(1)", "3"],
  ["T = readtable('c.csv', CommentStyle=\"#\");", "[T.a T.b]", "[5 6]"],
  ["T = readtable('u.csv', VariableNamesLine=1, VariableUnitsLine=2);", "T.Properties.VariableUnits", "{'m', 'kg'}"], ["", "T.b", "2"],
  ["T = readtable('rows.csv', ReadRowNames=true);", "T.Properties.RowNames", "{'r1'; 'r2'}"], ["", "T.Properties.DimensionNames{1}", "'key'"], ["", names("T"), "{'n'}"],
  ["T = readtable('x.csv', ExtraColumnsRule=\"addvars\");", names("T"), "{'a', 'b', 'ExtraVar1', 'ExtraVar2'}"], ["", "T.ExtraVar2", "{'4'; ''}"],
  ["T = readtable('x.csv', ExtraColumnsRule=\"wrap\");", "[T.a T.b]", "[1 2; 3 4; 5 6]"], ["T = readtable('x.csv', ExtraColumnsRule=\"ignore\");", "[T.a T.b]", "[1 2; 5 6]"],
  ["T = readtable('latin.csv', Encoding=\"ISO-8859-1\");", "double(T.a{1})", "233"],
]));

test("a header that is no identifier: VariableNamingRule", async () => {
  const { out, err } = await run(["T = readtable('n.csv'); disp(T.Properties.VariableNames), disp(T.Properties.VariableDescriptions)", "[~, id] = lastwarn; disp(id)"], { "n.csv": "unit price,2x,,for\n1,2,3,4\n" });
  assert.equal(out, "    {'unitPrice'}    {'x2x'}    {'Var3'}    {'xFor'}\n    {'unit price'}    {'2x'}    {0×0 char}    {'for'}\nMATLAB:table:ModifiedAndSavedVarnames\n");
  assert.match(err, /Warning: /);
});

test("readtable refuses what a file leaves open, and says which argument decides", () => errors({
  "text.csv": "a,b\nc,d\n", "mixed.csv": "a,b\n1,2\nx,3\n", "days.csv": "d\n03/04/2020\n05/06/2020\n", "empty.csv": "a,b\n1,\n2,\n", "long.csv": "a,b\n1,2,3\n", "nothing.csv": "", "clock.csv": "t\n12:30\n",
  "sep.txt": "1,5;2,5\n3,5;4,5\n", "open.csv": "a,b\n1,\"x\ny\",2\n", "z.csv": "z\n1+2i\n", "latin.csv": Buffer.from([0x61, 10, 0xe9, 10]), "two.csv": "a,b\nm,s\n1,2\n", "utf16.csv": Buffer.from([0xff, 0xfe, 0x31, 0]),
}, [
  ["readtable('text.csv')", /ReadVariableNames/], ["readtable('mixed.csv')", /column 1 has numbers in line 2 and text in line 3.*TreatAsMissing/], ["readtable('days.csv')", /month from the day/],
  ["readtable('empty.csv')", /column 2 is empty/], ["readtable('long.csv')", /line 2 has 3 fields.*ExtraColumnsRule/], ["readtable('nothing.csv')", /no lines/], ["readtable('clock.csv')", /DurationType/],
  ["readtable('sep.txt')", /delimiter/], ["readtable('open.csv')", /closing quote/], ["readtable('z.csv')", /complex/], ["readtable('latin.csv')", /Encoding/], ["readtable('two.csv')", /NumHeaderLines/],
  ["readtable('utf16.csv')", /UTF-16/], ["readtable('gone.csv')", /Unable to find or open 'gone.csv'/], ["readtable('a.xlsx')", /spreadsheet/], ["readtable('a.log')", /FileType/], ["readtable(\"https://example.com/a.csv\")", /internet/],
  ["readtable('text.csv', Range=\"A1\")", /'Range' is not supported/], ["readtable()", /Not enough input/], ["readtable(5)", /file name/], ["readtable('text.csv', 'Delimiter')", /pairs/],
]));

test("import options: types, fill values, rules, selections", () => same({
  "m.csv": "1,01:02:03,true\nx,5,0\n,,\n", "f.txt": "Name    Age  OK\nAnn      31  true\nBo       7\n\nCid     x9   falsezz\n", "q.csv": "\"a\"b\"c,1\n \"The\" x ,2\n\"\"abc\"\",3\nThe \"b\",4\n",
  "p.csv": "<$5>,1a2,FF,yes\n<7>,2,10,no\n", "d.csv": "d\n5.3.2020\n17.4.2021\n", "g.csv": "h1,h2\n1,2\n3,4\n5,6\n7,8\n", "i.csv": "2.5\n-Inf\nNaN\n300\n",
}, [
  ["o = delimitedTextImportOptions('VariableTypes', {'double', 'duration', 'logical'}); T = readtable('m.csv', o);", "T.Var1", "[1; NaN; NaN]"], ["", "T.Var2", "seconds([3723; NaN; NaN])"], ["", "T.Var3", "[true; false; false]"],
  ["o.ImportErrorRule = 'omitrow'; T = readtable('m.csv', o);", "height(T)", "2"], ["o.MissingRule = 'omitrow'; T = readtable('m.csv', o);", "T.Var1", "1"],
  ["o.MissingRule = 'omitvar'; o.ImportErrorRule = 'fill'; T = readtable('m.csv', o);", "size(T, 2)", "0"],
  ["o = fixedWidthImportOptions('VariableWidths', [8 5 5], 'VariableNames', {'N', 'A', 'L'}, 'VariableTypes', {'char', 'double', 'logical'}, 'DataLines', 2); T = readtable('f.txt', o);", "T.N", "{'Ann'; 'Bo'; 'Cid'}"],
  ["", "T.A", "[31; 7; NaN]"], ["", "T.L", "[true; false; false]"], ["", "T.ExtraVar1", "{''; ''; 'zz'}"],
  ["o.EmptyLineRule = 'read'; o.ExtraColumnsRule = 'ignore'; T = readtable('f.txt', o);", "T.A", "[31; 7; NaN; NaN]"], ["", "size(T)", "[4 3]"],
  ["o.VariableNames(2) = {'Age'}; o = setvaropts(o, 'Age', 'Type', 'int16', 'FillValue', -1); T = readtable('f.txt', o);", "T.Age", "int16([31; 7; -1; -1])"],
  ["o = delimitedTextImportOptions('VariableTypes', {'string', 'double'}); T = readtable('q.csv', o);", "T.Var1", "[\"abc\"; \"The x\"; \"abc\"\"\"\"\"; \"The \"\"b\"\"\"]"],
  ["o = setvaropts(o, 1, 'QuoteRule', 'keep', 'WhitespaceRule', 'trimtrailing'); T = readtable('q.csv', o);", "T.Var1(2)", "\" \"\"The\"\" x\""],
  ["o = delimitedTextImportOptions('VariableTypes', {'double', 'double', 'int32', 'logical'}); o = setvaropts(o, 1, 'Prefixes', '<', 'Suffixes', '>', 'TrimNonNumeric', true); o = setvaropts(o, 2, 'ExponentCharacter', 'a'); o = setvaropts(o, 3, 'NumberSystem', 'hex'); o = setvaropts(o, 4, 'TrueSymbols', 'YES', 'FalseSymbols', 'no'); T = readtable('p.csv', o);", "T.Var1", "[5; 7]"],
  ["", "T.Var2", "[100; 2]"], ["", "T.Var3", "int32([255; 16])"], ["", "T.Var4", "[true; false]"],
  ["o = delimitedTextImportOptions('VariableNamesLine', 1, 'DataLines', 2, 'VariableTypes', {'datetime'}); o = setvaropts(o, 1, 'InputFormat', 'd.M.yyyy'); T = readtable('d.csv', o);", "T.d", "datetime(2020, [3; 16], [5; 17])"],
  ["o = detectImportOptions('g.csv'); o.SelectedVariableNames = {'h2', 'h1'}; o.DataLines = [2 3; 5 Inf]; T = readtable('g.csv', o);", "T{:, :}", "[2 1; 4 3; 8 7]"], ["", names("T"), "{'h2', 'h1'}"], ["", "o.DataLines", "[2 3; 5 Inf]"],
  ["T = readtable('i.csv', delimitedTextImportOptions('VariableTypes', 'uint8'));", "T.Var1", "uint8([3; 0; 0; 255])"], ["o = delimitedTextImportOptions('NumVariables', 2); o = o.setvartype(\"Var2\", 'single');", "o.VariableTypes", "{'char', 'single'}"],
  ["v = getvaropts(o, 2);", "{v.Name, v.Type, v.FillValue}", "{'Var2', 'single', single(NaN)}"], ["", "o.VariableOptions(1).Type", "'char'"],
]));

test("import options: preview, display and wrong values", async () => {
  const { out } = await run(["o = delimitedTextImportOptions('VariableTypes', 'double', 'DataLines', [2 3; 5 Inf]);", "T = preview('n.txt', o); disp(T.Var1')", "o.VariableNames = 'x'", "getvaropts(o, 'x')"], { "n.txt": Array.from({ length: 30 }, (_, i) => i + 1).join("\n") });
  assert.ok(out.startsWith("     2     3     5     6     7     8     9    10\n"), out);
  assert.match(out, /\n    DelimitedTextImportOptions with properties:|\n  DelimitedTextImportOptions with properties:\n\n   Format Properties:\n                    Delimiter: \{','\}\n/);
  assert.match(out, /\n                    DataLines: \[2 3; 5 Inf\]\n/);
  assert.match(out, /\n  NumericVariableImportOptions with properties:\n\n   Variable Properties:\n                  Name: 'x'\n                  Type: 'double'\n             FillValue: NaN\n/);
  await errors({ "n.txt": "1\n" }, [
    ["setvartype(delimitedTextImportOptions, 'categorical')", /categorical/], ["setvartype(delimitedTextImportOptions, 'Z', 'double')", /no variable 'Z'/], ["setvaropts(delimitedTextImportOptions, 'TrimNonNumeric', true)", /not an option/],
    ["delimitedTextImportOptions('DataLines', [3 2])", /DataLines/], ["delimitedTextImportOptions('MissingRule', 'zap')", /'omitvar'/], ["fixedWidthImportOptions('NumVariables', 2, 'VariableWidths', [1 2 3])", /each of the 2/],
    ["readtable('n.txt', fixedWidthImportOptions)", /VariableWidths/], ["o = delimitedTextImportOptions; o.Foo = 1", /Foo/], ["preview(3)", /preview/],
  ]);
});

test("writetable", async () => {
  const { left } = await run([
    "T = table([0.1; NaN], {'a b'; 'x,\"y\"'}, [1 2; 3 4], [true; false], datetime(2021, [3; 12], [1; 2], 'Format', 'dd MMMM uuuu'), 'VariableNames', {'n', 't', 'm', 'l', 'd'}, 'RowNames', {'r', 's'});",
    "writetable(T, 'a.csv', 'WriteRowNames', true)", "writetable(T(:, 1:2), 'b', 'Delimiter', 'tab', 'QuoteStrings', 'all', 'WriteVariableNames', false)",
    "writetable(T(1, 5), 'c.txt', 'DateLocale', 'de_DE')", "writetable(T(2, 5), 'c.txt', 'DateLocale', 'fr_FR', 'WriteMode', 'append', 'WriteVariableNames', false)",
    "writetable(table({[1 2]; [3 4]}, reshape(1:8, 2, 2, 2), single([0.1; 1e10]), int8([5; -5])), 'd.dat', 'Delimiter', ';', 'LineEnding', '\\r\\n')",
    "writetable(table([\"a<b\"; \"c\"], [2; 3], [true; false], 'VariableNames', {'s', 'kAttribute', 'ok'}), 'e.xml', 'RowNodeName', 'item')", "writetable(T([], 1:2), 'f.csv')",
  ], {}, ["a.csv", "b.txt", "c.txt", "d.dat", "e.xml", "f.csv"]);
  assert.deepEqual(left.map(String), [
    "Row,n,t,m_1,m_2,l,d\nr,0.1,a b,1,2,1,01 March 2021\ns,NaN,\"x,\"\"y\"\"\",3,4,0,02 December 2021\n", "0.1\t\"a b\"\nNaN\t\"x,\"\"y\"\"\"\n", "d\n01 März 2021\n02 décembre 2021\n",
    "Var1_1;Var1_2;Var2_1;Var2_2;Var2_3;Var2_4;Var3;Var4\r\n1;2;1;3;5;7;0.1;5\r\n3;4;2;4;6;8;1e+10;-5\r\n",
    '<?xml version="1.0" encoding="UTF-8"?>\n<table>\n    <item k="2">\n        <s>a&lt;b</s>\n        <ok>true</ok>\n    </item>\n    <item k="3">\n        <s>c</s>\n        <ok>false</ok>\n    </item>\n</table>\n', "n,t\n",
  ]);
  await errors({}, [
    ["writetable(table(1))", /name the file/], ["writetable(3, 'a.csv')", /must be a table/], ["writetable(table(1), 'a.xlsx')", /spreadsheet/], ["writetable(table(1), 'a.json')", /JSON/], ["writetable(table(1), 'a.csv', 'WriteMode', 'append')", /WriteVariableNames/],
    ["writetable(table(1i), 'a.csv')", /complex/], ["writetable(table([\"a\"; missing]), 'a.csv')", /missing strings/], ["writetable(table(table(1)), 'a.csv')", /splitvars/], ["writetable(table(1), 'no/a.csv')", /cannot write/],
    ["writetable(table(datetime(2020, 1, 1)), 'a.csv', 'DateLocale', 'de_DE')", /full names/], ["writetable(table(1), 'a.csv', 'Delimiter', 'x')", /Delimiter/],
  ]);
});

test("readcell and writecell", async () => {
  const { left } = await run(["writecell({1.5, 'a b'; hours(2), \"q,r\"; [], datetime(2020, 3, 4)}, 'w.csv')", "writecell({1, 2, 7}, 'v.txt', 'Delimiter', ' ')"], {}, ["w.csv", "v.txt"]);
  assert.deepEqual(left.map(String), ["1.5,a b\n2 hr,\"q,r\"\n,04-Mar-2020\n", "1 2 7\n"]);
  await same({ "c.csv": "head,2\n03-Feb-2020,a b\nNaN,\n3,x y\n", "s.csv": "1,2,3\n4,5,6\n" }, [
    ["C = readcell('c.csv');", "C(:, 1)", "{'head'; datetime(2020, 2, 3); NaN; 3}"], ["", "{C{[1 2 4], 2}}", "{2, 'a b', 'x y'}"], ["", "class(C{3, 2})", "'missing'"], ["C = readcell('s.csv', Delimiter=',');", "size(C)", "[2 3]"],
    ["C = readcell('c.csv', NumHeaderLines=3);", "C", "{3, 'x y'}"], ["o = detectImportOptions('s.csv'); o.SelectedVariableNames = 2; C = readcell('s.csv', o);", "C{1}", "2"],
  ]);
  await errors({ "t.csv": "title\n1,2\n" }, [["writecell({1})", /the file's name/], ["writecell(1, 'a.txt')", /must be a cell array/], ["writecell({magic(3)}, 'a.txt')", /more than one element/], ["writecell({[1; 2]}, 'a.txt')", /more than one element/], ["readcell('t.csv')", /NumHeaderLines/]]);
});

test("readlines and writelines", async () => {
  const { left } = await run([
    "writelines([\"a\" \"b\"; \"c\" \"\"], 'a.txt')", "writelines('one', 'b.txt', LineEnding=\"\\r\\n\")", "writelines({'two', 'x'}, 'b.txt', WriteMode=\"append\", TrailingLineEndingRule=\"never\")",
    "writelines(\"e\" + newline, 'c.txt')", "writelines(\"e\" + newline, 'd.txt', TrailingLineEndingRule=\"always\")", "writelines(string(char(233)), 'e.txt', Encoding=\"windows-1252\")",
  ], {}, ["a.txt", "b.txt", "c.txt", "d.txt", "e.txt"]);
  // (a last element that is empty ends the file as a line end does, so that writelines(readlines(f), f) changes nothing)
  assert.deepEqual(left.map((b) => b.toString("latin1")), ["a\nc\nb\n", "one\r\ntwo\nx", "e\n", "e\n\n", "\xe9\n"]);
  await same({ "l.txt": " a\t\n\n_b \r\nc\rd\n", "none.txt": "", "bom.txt": Buffer.from([0xef, 0xbb, 0xbf, 0x7a]) }, [
    ["S = readlines('l.txt');", "S", "[\" a\" + char(9); \"\"; \"_b \"; \"c\"; \"d\"; \"\"]"], ["S = readlines('l.txt', EmptyLineRule=\"skip\", WhitespaceRule=\"trim\");", "S", "[\"a\"; \"_b\"; \"c\"; \"d\"]"],
    ["S = readlines('l.txt', 'Whitespace', ' _', 'WhitespaceRule', 'trimleading');", "S(3)", "\"b \""], ["S = readlines('l.txt', LineEnding='\\r');", "numel(S)", "3"], ["", "readlines('none.txt')", "\"\""], ["", "readlines('bom.txt')", "\"z\""],
  ]);
  await errors({ "l.txt": "a\n\nb\n" }, [["readlines('gone')", /Unable to find/], ["readlines('l.txt', EmptyLineRule=\"error\")", /line 2 of 'l\.txt' is empty/], ["writelines(3, 'a.txt')", /lines must be/], ["writelines(['ab'; 'cd'], 'a.txt')", /lines must be/], ["writelines(\"a\")", /Not enough input/]]);
});

test("importdata", async () => {
  await same({ "h.txt": "  D1 D2\n  1.5   2\n -3  4e1\n", "m.csv": "1;2\n3;NaN\n" }, [
    ["[A, d, n] = importdata('h.txt');", "A", "struct('data', [1.5 2; -3 40], 'textdata', {{'D1', 'D2'}}, 'colheaders', {{'D1', 'D2'}})"], ["", "{d, n}", "{' ', 1}"], ["", "importdata('h.txt', ' ', 1)", "A"],
    ["[A, d, n] = importdata('m.csv');", "A", "[1 2; 3 NaN]"], ["", "{d, n}", "{';', 0}"], ["x = 5; y = 'z'; save('v.mat', 'x', 'y')", "importdata('v.mat')", "struct('x', 5, 'y', 'z')"],
  ]);
  await errors({ "r.csv": "a,1,2\nb,3,4\n", "g.csv": "1,2\n3\n", "t.csv": "p\nq,r\n1,2\n" }, [["importdata('-pastespecial')", /clipboard/], ["importdata('r.csv')", /numbers only/], ["importdata('g.csv')", /line 2/], ["importdata('t.csv')", /header lines/], ["importdata('a.jpg')", /extension/]]);
});
test("separators in numbers are no delimiters, HexType and BinaryType each for their own columns, rows of empty fields", () => same({
  "dec.txt": "1,5\n2,5\n", "tho.txt": "1,000\n2,000\n", "two.txt": "1,5;a\n2,5;b\n", "hex.csv": "h,b\n0xFF,0b11\n0x1,0B0\n", "gap.txt": "1\t2\n\t\n3\t4\n",
}, [
  ["T = readtable('dec.txt', DecimalSeparator=',', ReadVariableNames=false);", "T{:, :}", "[1.5; 2.5]"],
  ["T = readtable('tho.txt', ThousandsSeparator=',', ReadVariableNames=false);", "T{:, :}", "[1000; 2000]"],
  ["T = readtable('two.txt', DecimalSeparator=',', ReadVariableNames=false);", "T.Var1", "[1.5; 2.5]"],
  ["T = readtable('hex.csv', HexType='text');", "{T.h, T.b}", "{{'0xFF'; '0x1'}, uint8([3; 0])}"],
  ["T = readtable('hex.csv', BinaryType='text');", "{T.h, T.b}", "{uint8([255; 1]), {'0b11'; '0B0'}}"],
  ["T = readtable('hex.csv', HexType='uint16', BinaryType='text');", "{T.h, T.b}", "{uint16([255; 1]), {'0b11'; '0B0'}}"],
  ["C = readcell('gap.txt', Delimiter='tab');", "{size(C), ismissing(C{2, 1}), ismissing(C{2, 2}), C{3, 2}}", "{[3 2], true, true, 4}"],
  ["", "readmatrix('gap.txt', Delimiter='tab')", "[1 2; NaN NaN; 3 4]"],
  ["writecell({1, 2; [], []; 3, 4}, 'w.txt', Delimiter='tab');", "size(readcell('w.txt', Delimiter='tab'))", "[3 2]"],
]));

test("writetable: the row names and a variable can't be one attribute of an XML node", () => errors({}, [
  ["writetable(table(1, 2, VariableNames=[\"RowAttribute\", \"x\"], RowNames=\"a\"), 'a.xml', WriteRowNames=true)", /would both be the attribute 'Row'/],
  ["writetable(table(1, 2, VariableNames=[\"RowAttribute\", \"x\"]), 'a.xml')", /no error/],
]));

});
