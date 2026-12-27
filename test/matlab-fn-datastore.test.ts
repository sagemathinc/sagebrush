import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// lib/_matlab_fn/files_datastore.py: datastores of arrays and files. The expected values follow from the rules on the
// functions' pages, worked out by hand.
const CLI = __dirname + "/../src/cli.js";
type Files = Record<string, string>;
/** what a program prints in a folder of its own with these files; DIR in the result stands for that folder */
const run = (lines: string[], files: Files = {}) => new Promise<string>((done, fail) => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "datastore-")));
  for (const [k, v] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, k)), { recursive: true });
    writeFileSync(join(cwd, k), v);
  }
  const p = spawn(process.execPath, [CLI, "--matlab"], { cwd });
  let out = "", err = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (err += d));
  p.on("error", fail);
  p.on("close", (code) => {
    try {
      assert.equal(code, 0, out + err);
      done(out.replaceAll(cwd, "DIR"));
    } catch (e) { fail(e); } finally { rmSync(cwd, { recursive: true }); }
  });
  p.stdin.end(lines.join("\n") + "\n");
});
/** each case: a setup, an expression, and the one it must equal (isequaln) */
const same = async (cases: [string, string, string][], files: Files = {}) => {
  const out = await run([...cases.map(([s, a, b], i) => `try, ${s}\nif ~isequaln(${a}, ${b}), disp('${i}'), end, catch e, disp(['${i} ' e.message]), end`), "disp('end')"], files);
  assert.deepEqual(out.trim().split("\n").filter((l) => l !== "end").map((l) => [l, cases[parseInt(l)]]), []);
};
const errors = async (cases: [string, RegExp][], files: Files = {}) => {
  const out = await run(cases.map(([a]) => `try, ${a}; disp('no error'), catch e, disp(strrep(e.message, newline, ' ')), end`), files);
  const got = out.trimEnd().split("\n");
  cases.forEach(([a, r], i) => assert.match(got[i] ?? "", r, a));
};
const TWO = { "t/a.csv": "k,s,v\n1,u,1.5\n2,NA,NA\n3,w,\n", "t/b.csv": "k,s,v\n4,x,-2\n", "t/notes.md": "no table\n" };
const PICS = { "im/x/1.png": "a", "im/x/2.jpg": "bcd", "im/y/3.tif": "ef", "im/readme.md": "-" };
const IMDS = "d = imageDatastore('im', IncludeSubfolders=true, ReadFcn=@(f) numel(fileread(f)) * [1 1]);";

describe("datastores", { concurrency: 2 }, () => {
test("arrayDatastore: rows, dimensions, classes, and one position for all variables that hold it", () => same([
  ["d = arrayDatastore([11 12; 21 22; 31 32]);", "readall(d)", "{[11 12]; [21 22]; [31 32]}"],
  ["e = d; read(e);", "read(d)", "{[21 22]}"], ["d.ReadSize = 9;", "read(e)", "{[31 32]}"], ["", "hasdata(d)", "false"], ["reset(e);", "hasdata(d)", "true"],
  ["", "size(d.read())", "[3 1]"], ["", "isequal(d, e)", "true"], ["reset(e); d.ReadSize = 2; read(e); d.ReadSize = 9; d.OutputType = 'same';", "read(d)", "[11 12; 21 22; 31 32]"],
  ["d = arrayDatastore(reshape(1:8, 2, 2, 2), IterationDimension=3);", "readall(d)", "{[1 3; 2 4]; [5 7; 6 8]}"],
  ["read(d); d.IterationDimension = 2;", "read(d)", "{cat(3, [1; 2], [5; 6])}"], ["d = arrayDatastore([1 2], IterationDimension=4);", "readall(d)", "{[1 2]}"],
  ["", "size(readall(arrayDatastore([])))", "[0 1]"], ["", "hasdata(arrayDatastore(zeros(0, 3)))", "false"], ["", "readall(arrayDatastore([NaN; Inf]))", "{NaN; Inf}"],
  ["", "class(readall(arrayDatastore(int8([1; 2]), OutputType='same')))", "'int8'"], ["", "readall(arrayDatastore(single(7)))", "{single(7)}"],
  ["", "readall(arrayDatastore([1+2i; 3]))", "{1+2i; 3}"], ["", "readall(arrayDatastore({5; 'a'}))", "{{5}; {'a'}}"], ["", "readall(arrayDatastore(\"ab\"))", "{\"ab\"}"],
  ["t = table([1; 2; 3]); d = arrayDatastore(t, OutputType=\"same\");", "read(d)", "t(1, :)"], ["", "preview(d)", "t"], ["", "read(d)", "t(2, :)"],
  ["d = arrayDatastore((1:20)', OutputType='same');", "preview(d)", "(1:8)'"],
  ["a = [1; 2]; d = arrayDatastore(a); a(1) = 5;", "read(d)", "{1}"],
]));

test("tabularTextDatastore: files with one format as one table", () => same([
  ["d = tabularTextDatastore('t'); d.TreatAsMissing = 'NA';", "readall(d)", "table((1:4)', {'u'; 'NA'; 'w'; 'x'}, [1.5; NaN; NaN; -2], VariableNames={'k', 's', 'v'})"],
  ["d.MissingValue = 0; d.SelectedVariableNames = [\"v\" \"k\"];", "preview(d)", "table([1.5; 0; 0], [1; 2; 3], VariableNames={'v', 'k'})"],
  ["d.ReadSize = 2; n = []; while hasdata(d), n(end + 1) = height(read(d)); end", "n", "[2 1 1]"],
  ["d.ReadSize = 'file';", "height(read(d))", "3"], ["", "height(read(d))", "1"], ["", "d.SelectedFormats", "{'%f', '%f'}"], ["", "d.TextscanFormats", "{'%f', '%q', '%f'}"],
  ["p = partition(d, 2, 2);", "readall(p)", "table(-2, 4, VariableNames={'v', 'k'})"], ["p = partition(d, 'Files', d.Files{2});", "p.Files", "d.Files(2)"],
  ["d = tabularTextDatastore('t/b.csv', VariableNames=[\"p\" \"q\" \"r\"], TextType=\"string\");", "readall(d)", "table(4, \"x\", -2, VariableNames={'p', 'q', 'r'})"],
  ["", "d.VariableNames", "{'p', 'q', 'r'}"], ["", "numpartitions(d)", "1"], ["d = datastore({'n/1.txt', 'n/2.txt'});", "readall(d)", "table([1; 3; 5], [2; 4; 6])"],
  ["", "d.ReadVariableNames", "false"], ["d = tabularTextDatastore('n/1.txt'); e = transform(d, @(x) sum(x.Var1));", "readall(e)", "4"],
  ["d = combine(datastore('n/1.txt'), datastore('t/a.csv', TreatAsMissing=\"NA\", SelectedVariableNames=\"k\", ReadSize=2));", "read(d)", "table([1; 3], [2; 4], [1; 2], VariableNames={'Var1', 'Var2', 'k'})"],
  ["d = datastore('wh.csv');", "readall(d).day", "datetime(2021, 3, [4; 5])"],
], { ...TWO, "n/1.txt": "1,2\n3,4\n", "n/2.txt": "5,6\n", "wh.csv": "day\n2021-03-04\n2021-03-05\n" }));

test("imageDatastore and fileDatastore: files, labels, information", () => same([
  [IMDS, "readall(d)", "{[1 1]; [3 3]; [2 2]}"], ["", "d.Files", "fullfile(pwd, {'im/x/1.png'; 'im/x/2.jpg'; 'im/y/3.tif'})"], ["", "d.Folders", "{fullfile(pwd, 'im')}"], ["", "d.Labels", "{}"],
  ["[x, i] = read(d);", "i", "struct('Filename', fullfile(pwd, 'im/x/1.png'), 'FileSize', 1, 'Label', {{}})"], ["d.ReadSize = 2; d.Labels = [\"p\"; \"q\"; \"r\"]; [x, i] = read(d);", "x", "{[3 3]; [2 2]}"],
  ["", "i.Label", "[\"q\"; \"r\"]"], ["", "i.FileSize", "[3; 2]"], ["", "preview(d)", "[1 1]"], ["[x, i] = readimage(d, 3);", "{x i.Label}", "{[2 2] \"r\"}"],
  ["s = subset(d, [3 1]);", "s.Labels", "[\"r\"; \"p\"]"], ["s = subset(d, logical([0 1 0]));", "s.Files", "d.Files(2)"], ["s = partition(d, 2, 1);", "numel(s.Files)", "2"],
  ["s = shuffle(d);", "sort(s.Files)", "d.Files"], ["d = imageDatastore('im', IncludeSubfolders=true, LabelSource=\"foldernames\");", "numel(d.Files)", "3"],
  ["d = imageDatastore('im/x', FileExtensions=\".JPG\");", "numel(d.Files)", "1"], ["d = imageDatastore('im/*/3.*');", "numel(d.Files)", "1"],
  ["f = fileDatastore('im/x', ReadFcn=@fileread);", "readall(f)", "{'a'; 'bcd'}"], ["[x, i] = read(f);", "{x i.FileSize}", "{'a' 1}"], ["", "preview(f)", "'a'"], ["", "read(f)", "'bcd'"],
  ["f = fileDatastore(\"im/x\", ReadFcn=@(f) numel(fileread(f)), UniformRead=true);", "readall(f)", "[1; 3]"],
], PICS));

test("combine and transform take unread copies; readall joins what they read", () => same([
  [IMDS + " read(d); c = combine(d, transform(d, @(x) x(1) + 1));", "read(c)", "{[1 1] 2}"], ["", "readall(c)", "{[1 1] 2; [3 3] 4; [2 2] 3}"], ["", "preview(c)", "{[1 1] 2}"],
  ["[x, i] = read(c);", "[i{1}.FileSize i{2}.FileSize]", "[3 3]"], ["", "read(d)", "[3 3]"], ["s = subset(c, [3 2]);", "readall(s)", "{[2 2] 3; [3 3] 4}"],
  ["s = shuffle(c); r = cell2mat(readall(s));", "r(:, 1) + 1", "r(:, 3)"], ["a = arrayDatastore([1; 2; 3]);", "readall(transform(a, a, @(x, y) x{1} * y{1}))", "[1; 4; 9]"],
  ["", "readall(transform(@(x) {x}, a))", "{{1}; {2}; {3}}"], ["t = transform(d, @(x, i) deal(x(1), i.FileSize), IncludeInfo=true); [x, i] = read(t);", "[x i]", "[1 1]"],
  ["s = combine(subset(a, 3), a, ReadOrder=\"sequential\");", "readall(s)", "{3; 1; 2; 3}"], ["read(s);", "read(s)", "{1}"], ["p = partition(transform(a, @(x) x{1}), 2, 1);", "readall(p)", "[1; 2]"],
  ["t = tabularTextDatastore('t');", "[isPartitionable(t) isSubsettable(t) isShuffleable(t) isPartitionable(combine(t, t)) isPartitionable(transform(t, @height))]", "[true false false false true]"],
  ["c = combine(a, a);", "[isPartitionable(c) isSubsettable(c) isShuffleable(c)]", "[true true true]"], ["", "class(c)", "'matlab.io.datastore.CombinedDatastore'"], ["", "numel(c.UnderlyingDatastores)", "2"],
], { ...PICS, ...TWO }));

test("partition: the first parts have one more; writeall; mapreducer and gcmr", () => same([
  ["a = arrayDatastore((1:23)', OutputType='same'); n = [];  for k = 1:3, n(k) = numel(readall(partition(a, 3, k))); end", "n", "[8 8 7]"], ["", "readall(partition(a, 3, 3))", "(17:23)'"],
  ["", "size(readall(partition(subset(a, 1), 3, 2)))", "[0 1]"], ["d = tabularTextDatastore('t', TreatAsMissing='NA'); writeall(d, 'o/p', FolderLayout='flatten', OutputFormat='csv', FilenamePrefix='z_');", "fileread('o/p/z_b.csv')", "sprintf('k,s,v\\n4,x,-2\\n')"],
  ["writeall(d, 'o', FolderLayout='flatten', WriteVariableNames=false);", "fileread('o/b.txt')", "sprintf('4,x,-2\\n')"],
  ["", "gcmr('nocreate')", "[]"], ["m = mapreducer(0);", "isequal(gcmr, m)", "true"], ["h = mapreducer(0, 'ObjectVisibility', 'off');", "h.ObjectVisibility", "'Off'"], ["", "isequal(gcmr, m)", "true"],
  ["k = mapreducer; mapreducer(m);", "isequal(gcmr, m)", "true"], ["delete(gcmr);", "isequal(gcmr, k)", "true"],
], TWO));

test("the displays", async () => {
  assert.equal(await run(["a = arrayDatastore(1, OutputType=\"same\", ReadSize=3)", "d = tabularTextDatastore('b.csv')", "m = imageDatastore('p')"],
    { "b.csv": "a,b,c,d,e\n1,x,2,3,4\n", "p/1.png": "", "p/2.png": "", "p/3.png": "", "p/4.png": "" }), `
a = ${""}

  ArrayDatastore with properties:

              ReadSize: 3
    IterationDimension: 1
            OutputType: "same"


d = ${""}

  TabularTextDatastore with properties:

                      Files: {
                             'DIR/b.csv'
                             }
                    Folders: {
                             'DIR'
                             }
               FileEncoding: 'UTF-8'
   AlternateFileSystemRoots: {}
         VariableNamingRule: 'modify'
          ReadVariableNames: true
              VariableNames: {'a', 'b', 'c' ... and 2 more}
             DatetimeLocale: en_US

  Text Format Properties:
             NumHeaderLines: 0
                  Delimiter: ','
               RowDelimiter: '\\r\\n'
             TreatAsMissing: ''
               MissingValue: NaN

  Advanced Text Format Properties:
            TextscanFormats: {'%f', '%q', '%f' ... and 2 more}
                   TextType: 'char'
         ExponentCharacters: 'eEdD'
               CommentStyle: ''
                 Whitespace: ' \\b\\t'
    MultipleDelimitersAsOne: false

  Properties that control the table returned by preview, read, readall:
      SelectedVariableNames: {'a', 'b', 'c' ... and 2 more}
            SelectedFormats: {'%f', '%q', '%f' ... and 2 more}
                   ReadSize: 20000 rows
                 OutputType: 'table'
                   RowTimes: []

  Write-specific Properties:
     SupportedOutputFormats: ["txt"    "csv"    "xlsx"    "xls"    "parquet"    "parq"]
        DefaultOutputFormat: "txt"


m = ${""}

  ImageDatastore with properties:

                       Files: {
                              'DIR/p/1.png';
                              'DIR/p/2.png';
                              'DIR/p/3.png'
                               ... and 1 more
                              }
                     Folders: {
                              'DIR/p'
                              }
    AlternateFileSystemRoots: {}
                    ReadSize: 1
                      Labels: {}
      SupportedOutputFormats: ["png"    "jpg"    "jpeg"    "tif"    "tiff"]
         DefaultOutputFormat: "png"
                     ReadFcn: @readDatastoreImage

`);
});

test("what is refused, in words", () => errors([
  ["d = arrayDatastore(1); read(d); read(d)", /no more data/], ["arrayDatastore(1, 'ReadSize', 0)", /positive integer/], ["arrayDatastore(1, 'ReadSize')", /pairs/], ["arrayDatastore()", /Not enough/],
  ["arrayDatastore(sparse(1))", /not supported/], ["arrayDatastore(1, OutputType='same', IterationDimension=2)", /IterationDimension of 1/], ["preview(arrayDatastore((1:3)'))", /documented/],
  ["[x, i] = read(arrayDatastore(1))", /second output/], ["a = arrayDatastore(1); a.Foo = 1", /Unrecognized/], ["read(4)", /must be a datastore/], ["readall('x')", /must be a datastore/],
  ["subset(arrayDatastore([1; 2]), [1 1])", /different/], ["subset(arrayDatastore([1; 2]), 3)", /from 1 to 2/], ["subset(arrayDatastore([1; 2]), true)", /2 elements/], ["subset(arrayDatastore([1; 2]), NaN)", /from 1 to 2/],
  ["partition(arrayDatastore(1), 2, 3)", /at most/], ["numpartitions(arrayDatastore([1; 2]))", /documented/], ["combine(arrayDatastore(1))", /two or more/], ["transform(arrayDatastore(1), 5)", /function handle/],
  ["[arrayDatastore(1) arrayDatastore(2)]", /joined/], ["readall(combine(arrayDatastore(1), arrayDatastore([1; 2])))", /1, 2/], ["readall(transform(arrayDatastore(1), arrayDatastore([1; 2]), @(x, y) 1))", /different numbers/],
  ["read(combine(arrayDatastore(1, OutputType='same'), arrayDatastore(1)))", /documented/], ["shuffle(tabularTextDatastore('t'))", /can't be shuffled/], ["readall(tabularTextDatastore('t'))", /TreatAsMissing/],
  ["partition(tabularTextDatastore('t'), 3, 1)", /at most as many parts/], ["readall(tabularTextDatastore('q'))", /names of the first file/], ["tabularTextDatastore('t', RowTimes='k')", /not supported/],
  ["d = tabularTextDatastore('t/b.csv'); d.VariableNames = {'x'}", /1 names.*3 variables/], ["d = tabularTextDatastore('t/b.csv'); d.SelectedVariableNames = 'zz'", /no variable 'zz'/],
  ["[x, i] = read(tabularTextDatastore('t/b.csv'))", /second output/], ["readall(tabularTextDatastore('hex.csv'))", /hexadecimal/], ["tabularTextDatastore('t/notes.md')", /FileExtensions/], ["imageDatastore('t')", /no files/],
  ["imageDatastore('gone')", /Unable to find/], ["imageDatastore(\"https://example.org/a.png\")", /download/], ["fileDatastore('t')", /ReadFcn/], ["fileDatastore('t', ReadFcn=@load, ReadMode='bytes')", /not supported/],
  ["d = imageDatastore('p.png', LabelSource='foldernames'); d.Labels", /categorical/], ["d = imageDatastore('p.png'); d.Labels = [1 2]", /each of the 1 files/], ["spreadsheetDatastore('a.xlsx')", /not supported/],
  ["datastore('t')", /several kinds/], ["writeall(tabularTextDatastore('t/b.csv'), 'o')", /flatten/], ["writeall(tabularTextDatastore('t/b.csv'), 't', FolderLayout='flatten', OutputFormat='csv')", /written over/],
  ["mapreducer(4)", /mapreducer\(0\)/], ["disp(gcmr)", /semicolon/],
], { ...TWO, "q/1.csv": "a,b\n1,2\n", "q/2.csv": "b,a\n3,4\n", "hex.csv": "h\n0x1F\n", "p.png": "" }));

test("preview knows datastores and import options, whichever comes first", async () => {
  const rows = "disp([height(d.preview) height(preview(d)) height(preview('1.txt', detectImportOptions('1.txt')))])";
  const files = { "1.txt": "1,2\n3,4\n5,6\n" }, make = "d = tabularTextDatastore('1.txt'); x = readall(d);";
  assert.deepEqual(await Promise.all([run([make, rows], files), run(["o = detectImportOptions('1.txt');", make, rows], files)]), ["     3     3     3\n", "     3     3     3\n"]);
});

test("a person's own functions and classes with these names come first", async () => {
  assert.equal(await run(["d = Own; disp(read(d)); disp(d.hasdata()); disp(reset(1)); c = readall(arrayDatastore(3)); disp(c{1})"], {
    "Own.m": "classdef Own\n  methods\n    function x = read(d), x = 42; end\n    function t = hasdata(d), t = 7; end\n  end\nend\n",
    "reset.m": "function r = reset(x)\nr = x + 100;\nend\n",
  }), "    42\n     7\n   101\n     3\n");
});
});
