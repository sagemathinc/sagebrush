import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// matlab.io.datastore.DsFileSet (lib/_matlab_fn/files_dsfileset.py): the rules of its page and its methods' pages; the
// counts are of the files made here, the numbers of parts sums of ceil(size/split) by hand.
const CLI = join(__dirname, "..", "src", "cli.js");
const SIZES: Record<string, number> = {
  "d/a.dat": 10, "d/b.dat": 21, "d/c.txt": 7, "d/none": 3, "d/s/e.dat": 30, "d/s/t/f.dat": 1,
  "q/x1.bin": 5, "q/x2.bin": 6, "q/y[1].bin": 7, "h/.hid": 1, "h/v.dat": 1, "u/A.DAT": 1, "z/empty": 0, "r1/k": 1, "r2/k": 2,
};
function run(lines: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "dsfileset-"));
  try {
    for (const [f, n] of Object.entries(SIZES)) {
      mkdirSync(join(dir, f, ".."), { recursive: true });
      writeFileSync(join(dir, f), "x".repeat(n));
    }
    mkdirSync(join(dir, "nothing"));
    mkdirSync(join(dir, "l"));
    symlinkSync(dir, join(dir, "l", "up"));
    writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const check = (lines: string[], expected: string) => assert.equal(run(lines), expected);
const F = "matlab.io.datastore.DsFileSet";
const counts = (calls: string[]) => calls.map((c) => `fs = ${F}(${c}); fprintf('%d\\n', fs.NumFiles)`);

test("DsFileSet: the files a location names", () => {
  check(counts([
    "'d'", '"d"', "[pwd '/d/']", "'d', 'IncludeSubfolders', true", "'d', 'IncludeSubfolders', 1", "'d', 'IncludeSubfolders', false",
    "'d', 'FileExtensions', '.dat'", "'d', 'FileExtensions', {'.dat', '.txt'}", "'d', 'FileExtensions', [\".txt\" \"\"]", "'d', 'FileExtensions', ''",
    "'d', 'fileextensions', '.dat', 'IncludeSubfolders', true", "'d/a.dat'", "{'d/a.dat', 'q'}", "[\"d/a.dat\"; \"q/x1.bin\"]",
    "'q/x*.bin'", "'q/*1*'", "'q/y[1].bin'", "'q/y[*'", "'r*'", "'d', FileExtensions='.txt'",
  ]), [4, 4, 4, 6, 6, 4, 2, 3, 2, 1, 4, 1, 4, 2, 2, 2, 1, 1, 2, 1].join("\n") + "\n");
});

test("maxpartitions: the files, or the sum of ceil(FileSize/FileSplitSize)", () => {
  check([
    // d: 10, 21, 7 and 3 bytes
    ...["'file'", "1", "7", "10", "21", "int32(10)", "1000"].map((s) => `fprintf('%d\\n', maxpartitions(${F}('d', 'FileSplitSize', ${s})))`),
    `fs = ${F}('d', 'FileSplitSize', 7); disp(fs.FileSplitSize); disp(fs.maxpartitions()); disp(class(maxpartitions(fs)))`,
    `fs = ${F}('d'); disp(fs.FileSplitSize); disp(maxpartitions(fs))`,
    `fs = ${F}({'d/c.txt', 'z/empty'}, 'FileSplitSize', 5); disp(maxpartitions(fs))`,
  ], "4\n41\n7\n6\n4\n6\n4\n     7\n     7\ndouble\nfile\n     4\n     2\n");
});

test("hasfile, reset, partition, subset, and the object as a value", () => {
  check([
    `fs = ${F}('d'); disp(class(fs)); disp(class(hasfile(fs))); disp(hasfile(fs)); reset(fs); fs.reset(); disp(fs.hasfile)`,
    "p = partition(fs, 2, 2); disp(p.NumFiles); disp(class(p)); p = fs.partition(1, 1); disp(p.NumFiles); p = partition(fs, 4, 4); disp(p.NumFiles)",
    "p = subset(fs, [4 1 2]); disp(p.NumFiles); p = subset(fs, [true; false; false; true]); disp(p.NumFiles); p = subset(fs, 3); disp(maxpartitions(p))",
    "g = fs; disp(isequal(g, fs)); disp(isequal(fs, 1)); disp(size(fs)); s.f = fs; c = {fs}; disp(s.f.NumFiles + c{1}.NumFiles)",
    `import ${F}`,
    "fs = DsFileSet('d', 'FileSplitSize', 20)",
  ], `${F}\nlogical\n   1\n   1\n     2\n${F}\n     4\n     1\n     3\n     2\n     1\n   1\n   0\n     1     1\n     8\n`
    + "\nfs = \n\n  DsFileSet with properties:\n\n         NumFiles: 4\n    FileSplitSize: 20\n\n");
});

test("what is wrong, and what the pages leave open, is an error", () => {
  const cases: [string, RegExp][] = [
    [`${F}('nowhere')`, /Unable to find file or directory 'nowhere'/], [`${F}('q/n*')`, /Unable to find/], [`${F}('')`, /empty/], [`${F}({})`, /empty/],
    [`${F}(3)`, /location must be/], [`${F}({1})`, /location must be/], [`${F}()`, /Not enough input arguments/],
    [`${F}('d', 'FileExtensions')`, /name and a value/], [`${F}('d', 'Colour', 1)`, /no option 'Colour'/], [`${F}('d', 3, 1)`, /must be text/],
    [`${F}('d', 'IncludeSubfolders', 2)`, /true or false/], [`${F}('d', 'IncludeSubfolders', [1 1])`, /true or false/], [`${F}('d', 'IncludeSubfolders', 1+1i)`, /true or false/], [`${F}('d', 'IncludeSubfolders', NaN)`, /true or false/],
    ...["0", "-3", "2.5", "NaN", "Inf", "[1 2]", "[]", "1+2i", "'big'", "true"].map((s): [string, RegExp] => [`${F}('d', 'FileSplitSize', ${s})`, /positive whole number/]),
    [`${F}(struct('FileName', 'a', 'Offset', 0, 'Size', 1))`, /structure.*not supported/], [`${F}('hdfs://host:1/p')`, /not supported/],
    [`${F}('d', 'AlternateFileSystemRoots', ["/ab" "/cd"])`, /not supported/], [`${F}('d', 'FileExtensions', 'dat')`, /not supported/],
    [`${F}('nothing')`, /without files.*not supported/], [`${F}('d', 'FileExtensions', '.m')`, /without files/], [`${F}({'d', 'd/a.dat'})`, /more than once/],
    [`${F}('h')`, /hidden/], [`${F}('h/*')`, /hidden/], [`${F}('u', 'FileExtensions', '.dat')`, /only in case/], [`${F}('d/*')`, /both files and folders/],
    [`${F}('d/c.txt', 'FileExtensions', '.dat')`, /without one of/], [`${F}('l', 'IncludeSubfolders', true)`, /linked folder/],
    [`maxpartitions(${F}('z', 'FileSplitSize', 4))`, /not supported/],
    ["nextfile(fs)", /table.*not supported/], ["fs.resolve()", /table.*not supported/], ["x = reset(fs)", /Too many output/],
    ["partition(fs, 3, 1)", /equal.*not supported/], ["partition(fs, 2, 3)", /at most/], ["partition(fs, 0, 1)", /positive/], ["partition(fs, 2)", /Not enough input/],
    [`partition(${F}('d', 'FileSplitSize', 4), 2, 1)`, /not supported/], [`subset(${F}('d', 'FileSplitSize', 4), 1)`, /not supported/],
    ["subset(fs, 5)", /from 1 to/], ["subset(fs, [1 1])", /unique/], ["subset(fs, [true false])", /one element for each/], ["subset(fs, [])", /not supported/],
    ["subset(fs, 1.5)", /from 1 to/], ["subset(fs, NaN)", /from 1 to/], ["subset(fs, [1 2; 3 4])", /vector/], ["subset(fs, 'a')", /vector/],
    ["fs.Nothing", /Unrecognized method, property, or field 'Nothing'/], ["fs.NumFiles = 3", /read-only/], ["[fs fs]", /not supported/], ["fs(2)", /not supported/], ["fs + 1", /not supported/],
    ["hasfile(1)", /Undefined function 'hasfile'.*'double'/], ["maxpartitions('a')", /Undefined function/], ["matlab.io.nothing(1)", /matlab.io.nothing/], ["matlab.io.datastore.Nope(1)", /Nope/],
  ];
  const out = run([`fs = ${F}('d');`, ...cases.map(([c]) => `try, ${c}; disp('ran'), catch e, disp(e.message), end`)]).trimEnd().split("\n");
  assert.equal(out.length, cases.length, out.join("\n"));
  cases.forEach(([c, want], i) => assert.match(out[i], want, c));
});
