import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's file functions as their pages (save, load, fopen, fgetl, fseek, sprintf's formatting operators) and
// MathWorks' "MAT-File Format" describe them: the findings of issue #2950.
function check(lines: string[], expected: string[], files: Record<string, string | Buffer> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-2950-"));
  try {
    for (const [f, data] of Object.entries(files)) writeFileSync(join(dir, f), data);
    writeFileSync(join(dir, "main.m"), lines.join("\n"));
    const cli = join(__dirname, "..", "src", "cli.js");
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    // (the lines, but for blank ones and trailing spaces)
    const text = (a: string[]) => a.map((l) => l.trimEnd()).filter(Boolean);
    assert.deepEqual(text(r.stdout.split("\n")), text(expected));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const refused = (e: string) => `try, ${e}; disp('ran'), catch err, disp(err.message), end`;

test("save -ascii: 8 or 17 digits in the page's columns, tabs between numbers, -append after what is there", () => {
  check([
    "A = [1 -2]; save('a.txt', 'A', '-ascii'); A = [NaN 2e100]; save('a.txt', 'A', '-ascii', '-append'); type a.txt",
    "A = 1 + eps; save('d.txt', 'A', '-ascii', '-double'); type d.txt",
    "disp(load('d.txt') == 1 + eps)",
    "A = [1 2]; save('t.txt', 'A', '-ascii', '-tabs'); fprintf('%s', strrep(fileread('t.txt'), char(9), '<tab>'))",
    "A = [1+2i 3]; save('c.txt', 'A', '-ascii'); type c.txt",
    "A = sparse([0 4]); save('s.txt', 'A', '-ascii'); type s.txt",
  ], [
    "   1.0000000e+00  -2.0000000e+00", "             NaN  2.0000000e+100",
    "   1.0000000000000002e+00", "   1",
    " 1.0000000e+00<tab> 2.0000000e+00",
    "   1.0000000e+00   3.0000000e+00",
    "   0.0000000e+00   4.0000000e+00",
  ]);
});

test("load of text: semicolons and comments; the line of a short row or of a word is named", () => {
  check([
    "disp(load('a.dat'))", refused("load('short.txt')"), refused("load('word.txt')"), refused("load('under.txt')"),
  ], [
    "     1    -2", "     3     4", "",
    "Number of columns on line 4 of ASCII file short.txt must be the same as previous lines.",
    "Unknown text on line number 2 of ASCII file word.txt", '"3 x".',
    "Unknown text on line number 1 of ASCII file under.txt", '"1_0".',
  ], { "a.dat": "% head\n1;-2\n\n3,\t4 % end\r\n", "short.txt": "1 2\n\n3 4\n5\n", "word.txt": "1 2\n3 x\n", "under.txt": "1_0\n" });
});

test("load and save choose variables by regular expressions; -fromstruct; an unknown option is refused", () => {
  check([
    "A = 1; Apple = 2; B = 3; save('a.mat', 'A', 'Apple', 'B');",
    "disp(fieldnames(load('a.mat', '-regexp', '^A')))", "disp(fieldnames(load('a.mat', 'B', '-regexp', 'le$')))",
    "save('b.mat', '-regexp', '^A.', '^B'); disp(fieldnames(load('b.mat')))",
    "s = struct('x1', 1, 'x2', 2, 'y', 3); save('c.mat', '-struct', 's', '-regexp', '^x'); disp(load('c.mat'))",
    "save('d.mat', '-fromstruct', s, 'y'); disp(load('d.mat'))",
    refused("save('e.mat', 'A', '-v8')"), refused("save('e.mat', '-regexp', '^zz')"), "disp(exist('e.mat', 'file'))",
  ], [
    "    {'A'    }", "    {'Apple'}", "",
    "    {'Apple'}", "    {'B'    }", "",
    "    {'Apple'}", "    {'B'    }", "",
    "    x1: 1", "    x2: 2", "", "    y: 3", "",
    "save: '-v8' is not an option of save in Sagebrush.",
    "save: no variable matches the regular expression, so no file was written.", "     0",
  ]);
});

test("a name without an extension is that name's .mat file, unless -ascii says otherwise", () => {
  check([
    "A = 5; save('a.mat', 'A'); disp(class(load('a'))), disp(load('a', '-ascii')), disp(load('b'))",
  ], ["struct", "     8", "", "     9", ""], { a: "8\n", b: "9\n" });
});

test("-v4 files: written as Level 4, read back in both byte orders; what Level 4 cannot hold is not saved", () => {
  // (a big-endian Level 4 file by hand: type 1000, 1-by-2, real, name 'x', two doubles)
  const be = Buffer.alloc(20 + 2 + 16);
  [1000, 1, 2, 0, 2].forEach((v, k) => be.writeInt32BE(v, 4 * k));
  be.write("x\0", 20, "latin1"); be.writeDoubleBE(1.5, 22); be.writeDoubleBE(-2, 30);
  check([
    "A = [1 2; 3 4]; B = 'hey'; C = sparse([1 0; 0 2.5]); D = [1+2i 3]; E = single(1);",
    "warning('off', 'all'); save('a.mat', 'A', 'B', 'C', 'D', 'E', '-v4');",
    "f = fopen('a.mat'); disp(fread(f, 5, 'int32')'), fclose(f);",
    "s = load('a.mat'); disp(fieldnames(s)'), disp([isequal(s.A, A) isequal(s.B, B) issparse(s.C) isequal(s.C, C) isequal(s.D, D)])",
    "A = 9; save('a.mat', 'A', '-append'); s = load('a.mat'); disp(s.A)",
    refused("save('a.mat', 'A', '-append', '-v7')"),
    "disp(load('be.mat').x)",
  ], [
    "     0     2     2     0     2", "",
    "    {'A'}    {'B'}    {'C'}    {'D'}", "", "   1   1   1   1   1", "", "     9", "",
    "Unable to read MAT-file a.mat: it is a Level 4 file, and -append adds in a file's own level.",
    "    1.5000   -2.0000", "",
  ], { "be.mat": be });
});

test("a MAT-file keeps single sparse arrays' class and the global flag, and -append leaves the other variables as they are", () => {
  check([
    "warning('off', 'all'); global G; G = 4; S = sparse(single([1 0 2])); H = 1; save('a.mat', 'G', 'S', 'H');",
    "H = 2; save('a.mat', 'H', '-append'); H = @sin; save('a.mat', 'H', '-append');",
    "w = whos('-file', 'a.mat'); for k = 1:3, fprintf('%s %s %d\\n', w(k).name, w(k).class, w(k).('global')); end",
    "s = load('a.mat'); disp([class(s.S) ' ' mat2str(full(s.S)) ' ' num2str(s.H)])",
    "A = 1; save('u.mat', 'A', '-v7', '-nocompression'); f = fopen('u.mat'); fseek(f, 128, 'bof'); disp(fread(f, 1, 'uint32')), fclose(f);",
  ], ["G double 1", "H double 0", "S single 0", "single [1 0 2] 2", "    14"]);
});

test("fopen: the search path, a+ reads from the start, W and A, and a file identifier's four outputs", () => {
  check([
    "mkdir p; f = fopen('p/d.txt', 'W'); fprintf(f, 'one\\n'); fclose(f); addpath('p');",
    "f = fopen('d.txt'); [n, p, m, e] = fopen(f); fclose(f); disp({n(end-7:end), p, m, e}), disp(fopen('none.txt'))",
    "f = fopen('p/d.txt', 'a+'); a = fgetl(f); fprintf(f, 'two\\n'); fclose(f); disp(a), type p/d.txt",
    "f = fopen('b.txt', 'w', 'ieee-be', 'US-ASCII'); [n, p, m, e] = fopen(f); fclose(f); disp({n, p, m, e})",
    "f = fopen('p/d.txt', 'A'); fprintf(f, '3\\n'); fclose(f); type p/d.txt",
  ], [
    "    {'/p/d.txt'}    {'rb'}    {'ieee-le'}    {'UTF-8'}", "", "    -1", "", "one", "one", "two",
    "    {'b.txt'}    {'wb'}    {'ieee-be'}    {'US-ASCII'}", "", "one", "two", "3",
  ]);
});

test("fseek, and the line terminator fgetl and fgets give", () => {
  check([
    "f = fopen('a.txt'); a = fseek(f, 2, 'bof'); b = fseek(f, -1, 'eof'); c = ftell(f); d = fseek(f, 1, 'eof'); e = fseek(f, -2, 0); disp([a b c d e ftell(f)])",
    "frewind(f); [t, n] = fgetl(f); disp(double(t)), disp(n), [t, n] = fgets(f); disp(double(t)), disp(n), [t, n] = fgetl(f); disp(t), disp(size(n)), [t, n] = fgetl(f); disp(t), disp(size(n))",
    refused("fseek(f, 0, 'top')"), "fclose(f);",
  ], [
    "     0     0     6    -1     0     4", "    97", "    13    10", "    98    10", "    10", "cc", "     0     0", "    -1", "     0     0",
    "fseek: the origin must be 'bof', 'cof', 'eof', -1, 0 or 1.",
  ], { "a.txt": "a\r\nb\ncc" });
});

test("%#o has C's leading zero; %bx, %bo, %bu, %tx and %tu show a number's bits", () => {
  check([
    "fprintf('%#o|%#5o|%#o|%#.5o|%#o\\n', 8, 8, 0, 8, uint8(8))",
    "fprintf('%bx %bx %bo %tx %tu %tx\\n', pi, -1, 1, pi, 1, 1e300)",
  ], ["010|  010|0|00010|010", "400921fb54442d18 bff0000000000000 377600000000000000000 40490fdb 1065353216 7f800000"]);
});

test("struct([]) is an empty structure with no fields", () => {
  check([
    "s = struct([]); disp(size(s)), disp(isstruct(s)), disp(numel(fieldnames(s)))", "s(2).x = 4; disp(size(s)), disp(isempty(s(1).x))", refused("struct([1 2])"),
  ], ["     0     0", "", "   1", "", "     0", "", "     1     2", "", "   1", "", "Field and value input arguments must come in pairs."]);
});
