import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// memmapfile, multibandread and multibandwrite (lib/_matlab_fn/files_binarymaps.py).  The files' bytes are made and
// checked here, by Node's Buffer, from the layouts that the functions' pages describe.
const CLI = join(__dirname, "..", "src", "cli.js");
function run(lines: string[], files: Record<string, Buffer> = {}, wrote: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-binarymaps-"));
  try {
    for (const [f, data] of Object.entries(files)) writeFileSync(join(dir, f), data);
    writeFileSync(join(dir, "main.m"), lines.join("\n"));
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return { out: r.stdout.split("\n").map((l) => l.trimEnd()).filter(Boolean), files: wrote.map((f) => readFileSync(join(dir, f))) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
/** each statement in a try: its error's message, or RAN */
const refused = (a: string[]) => a.map((e) => `try, ${e}; disp('RAN'), catch err, disp(err.message), end`);
const int16 = (a: number[], big = false) => {
  const b = Buffer.alloc(2 * a.length);
  a.forEach((x, i) => (big ? b.writeInt16BE(x, 2 * i) : b.writeInt16LE(x, 2 * i)));
  return b;
};

test("memmapfile: Data by class, Offset and Repeat, and its display; whole elements only", () => {
  const { out } = run([
    "m = memmapfile('a.bin', 'Format', 'int16', 'Offset', 2); fprintf('%d ', m.Data, size(m.Data)), disp(class(m.Data)), disp(double(m.Data(end)))",
    "m.Repeat = 2; fprintf('%d ', m.Data), m.Offset = 0; fprintf('%d ', m.Data, m.Offset), disp(m.Format), disp(m.Writable)",
    "m = memmapfile(\"a.bin\", Repeat=3); fprintf('%d ', m.Data), fprintf('\\n')",
    "disp(class(m)), disp(size(m)), c = {m}, m.Repeat = Inf; m",
    "m.Format = {'int16', [1 2], 'ab'; 'uint8', [2 1 2], 'longer'}",
  ], { "a.bin": Buffer.concat([int16([5, -6, 700, -800]), Buffer.from([1])]) });
  const file = out.filter((l) => /^ {4}Filename: '.*[/\\]a\.bin'$/.test(l));
  assert.equal(file.length, 2, out.join("\n"));
  assert.deepEqual(out.filter((l) => !file.includes(l)), [
    "-6 700 -800 3 1 int16", "  -800", "-6 700 5 -6 0 int16", "   0", "5 0 250", "memmapfile", "     1     1",
    "c =", "  1×1 cell array", "    {1×1 memmapfile}",
    "m =", "    Writable: false", "      Offset: 0", "      Format: 'uint8'", "      Repeat: Inf", "        Data: 9x1 uint8 array",
    "m =", "    Writable: false", "      Offset: 0", "      Format: {'int16' [1 2] 'ab'", "               'uint8' [2 1 2] 'longer'}",
    "      Repeat: Inf", "        Data: 1x1 struct array with fields:", "               ab", "           longer",
  ]);
});

test("memmapfile: structures of several arrays, in column order", () => {
  const b = Buffer.alloc(2 * 28);
  for (let k = 0; k < 2; k++) {
    [1, 2, 3, 4, 5, 6].forEach((x, i) => b.writeInt16LE(100 * k + x, 28 * k + 2 * i));
    [0.1, -2.5].forEach((x, i) => b.writeDoubleLE(x + k, 28 * k + 12 + 8 * i));
  }
  const { out } = run([
    "m = memmapfile('s.bin', 'Format', {'int16', [2 3], 'a'; 'double', [1 2], 'b'});",
    "disp(size(m.Data)), disp(double(m.Data(2).a)), disp(isequal(m.Data(2).b, [0.1 -2.5] + 1)), disp(class(m.Data(1).a))",
    "d = m.Data; d(1).a(1) = 9; disp(double(m.Data(1).a(1)))",
    "[p, q] = m.Data.b; disp(q(2))",
  ], { "s.bin": b });
  assert.deepEqual(out, ["     2     1", "   101   103   105", "   102   104   106", "   1", "int16", "     1", "   -1.5000"]);
});

test("memmapfile: assignments go to the file, and to the assigned elements only", () => {
  const before = int16([1, 2, 3, 4, 5, 6, 7]);
  const { out, files } = run([
    "m = memmapfile('w.bin', 'Format', 'int16', 'Writable', true, 'Offset', 2, 'Repeat', 4);",
    "m.Data(2) = -7; m.Data(3:4) = [1e6 2.5]; n = memmapfile('w.bin', 'Format', 'int16'); fprintf('%d ', n.Data), fprintf('\\n')",
    "m.Data = int16([9 8 7 6]);",
    "c = m; c.Offset = 0; disp(m.Offset)",
    "m.Format = {'uint8', [2 2], 'x'}; m.Offset = 10; m.Repeat = 1; m.Data.x(:, 2) = 255; m.Data(1).x(1) = 0;",
  ], { "w.bin": before }, ["w.bin"]);
  assert.deepEqual(out, ["1 2 -7 32767 3 6 7", "     2"]);
  assert.deepEqual([...files[0]], [...int16([1, 9, 8, 7, 6]), 0, 0, 255, 255]);
});

test("memmapfile: what is appended after Data's first use isn't in the map until a property changes", () => {
  const { out } = run([
    "m = memmapfile('g.bin'); a = numel(m.Data); f = fopen('g.bin', 'a'); fwrite(f, [1 2]); fclose(f);",
    "b = numel(m.Data); m.Offset = 0; disp([a b numel(m.Data)])",
  ], { "g.bin": Buffer.from([7, 7, 7]) });
  assert.deepEqual(out, ["     3     3     5"]);
});

test("memmapfile: what its page rules out or leaves open is refused, and the file stays", () => {
  const { out, files } = run([
    "m = memmapfile('r.bin'); w = memmapfile('r.bin', 'Writable', true); s = memmapfile('r.bin', 'Writable', true, 'Format', {'uint8', [2 1], 'x'});",
    ...refused([
      "m.Data(1) = 5", "w.Data(end + 1) = 1", "w.Data(1) = []", "w.Data = 5", "w.Data = double(w.Data)", "s.Data(1).x = [1; 2]",
      "s.Data(5).x = uint8([1; 2])", "s.Data(1).y = 1", "m.Repeat = 100; m.Data", "m.Other = 1", "m.Other", "[w w]", "w + 1", "isequal(w, w)", "x(2) = w",
      "memmapfile('none.bin')", "memmapfile('*.bin')", "memmapfile('r.bin', 'Format', 'char')", "memmapfile('r.bin', 'Offset', -1)",
      "memmapfile('r.bin', 'Offset', 1.5)", "memmapfile('r.bin', 'Repeat', 0)", "memmapfile('r.bin', 'Repeat', NaN)", "memmapfile('r.bin', 'Writable', 1)",
      "memmapfile('r.bin', 'Format', {'uint8', [2 1]})", "memmapfile('r.bin', 'Format', {'uint8', 3, 'x'})",
      "memmapfile('r.bin', 'Format', {'uint8', [1 1], '1x'})", "memmapfile('r.bin', 'Format', {'uint8', [1 1], 'x'; 'int8', [1 1], 'x'})",
      "memmapfile('r.bin', 'Offset')", "e = memmapfile('empty.bin'); e.Data",
    ]),
  ], { "r.bin": Buffer.from([1, 2, 3, 4]), "empty.bin": Buffer.alloc(0) }, ["r.bin"]);
  assert.equal(out.length, 29, out.join("\n"));
  assert.ok(!out.includes("RAN"), out.join("\n"));
  assert.match(out[0], /Writable property is false/);
  assert.deepEqual([...files[0]], [1, 2, 3, 4]);
});

// rows by columns by bands: the element at row r, column c and band b (from 0) is 40r + 10c + b - 30
const R = 2, C = 3, B = 4;
const value = (r: number, c: number, b: number) => 40 * r + 10 * c + b - 30;
function layout(interleave: string) {
  const out: number[] = [];
  const [n0, n1, n2] = interleave === "bsq" ? [B, R, C] : interleave === "bil" ? [R, B, C] : [R, C, B];
  for (let i = 0; i < n0; i++) for (let j = 0; j < n1; j++) for (let k = 0; k < n2; k++)
    out.push(interleave === "bsq" ? value(j, k, i) : interleave === "bil" ? value(i, k, j) : value(i, j, k));
  return out;
}
const MAKE = "[c, r, b] = meshgrid(0:2, 0:1, 0:3); A = 40*r + 10*c + b - 30;";

test("multibandread: each interleave, byte order, offset, subset and class", () => {
  const files: Record<string, Buffer> = {};
  for (const il of ["bsq", "bil", "bip"]) {
    files[il + "0"] = int16(layout(il));
    files[il + "1"] = Buffer.concat([Buffer.from("abc"), int16(layout(il), true)]);
  }
  const { out } = run([
    MAKE + " s = [2 3 4];",
    "for q = {'bsq', 'bil', 'bip'}, i = q{1};",
    "X = multibandread([i '0'], s, 'int16', 0, i, 'ieee-le'); Y = multibandread([i '1'], s, '*int16', 3, i, 'ieee-be');",
    "disp([isequal(X, A) isequal(Y, A)]), disp([class(X) ' ' class(Y)])",
    "X = multibandread([i '0'], s, 'int16=>single', 0, i, 'ieee-le', {'Band', [4 1]}, {'Row', 'Direct', 2}, {'Column', 'Range', [1 2 3]});",
    "Y = multibandread([i '0'], s, 'int16=>uint8', 0, i, 'ieee-le', {\"Column\", \"Range\", [2 3]}, {'Band', 'Direct', 3});",
    "disp([isequal(X, A(2, [1 3], [4 1])) isequal(Y, uint8(A(:, 2:3, 3)))]), disp([class(X) ' ' class(Y)]), disp(size(Y))",
    "end",
  ], files);
  const one = ["   1   1", "double int16", "   1   1", "single uint8", "     2     2"];
  assert.deepEqual(out, [...one, ...one, ...one]);
});

test("multibandwrite: each interleave whole and in parts, with offset, byte order, precision and fill value", () => {
  const ils = ["bsq", "bil", "bip"];
  const { files } = run([
    MAKE,
    "for q = {'bsq', 'bil', 'bip'}, i = q{1};",
    "multibandwrite(int16(A), [i 'w'], i), multibandwrite(A, [i 'b'], i, 'precision', 'int16', 'offset', 3, 'machfmt', 'ieee-be')",
    "multibandwrite(int16(A(2, 3, 2:3)), [i 'f'], i, [2 3 2], [2 3 4], 'fillvalue', [-1 -2 -3 -4])",
    "for k = 1:3, multibandwrite(int16(A(:, k, :)), [i 'p'], i, [1 k 1], [2 3 4]), end",
    "end",
  ], {}, ils.flatMap((i) => ["w", "b", "f", "p"].map((x) => i + x)));
  ils.forEach((il, k) => {
    const want = layout(il);
    // (the fill of a band everywhere but at row 2, column 3, bands 2 and 3)
    const filled = want.map((v) => (v === value(1, 2, 1) || v === value(1, 2, 2) ? v : -1 - ((v + 30) % 10)));
    assert.deepEqual(files[4 * k], int16(want), il);
    assert.deepEqual(files[4 * k + 1], Buffer.concat([Buffer.alloc(3), int16(want, true)]), il);
    assert.deepEqual(files[4 * k + 2], int16(filled), il);
    assert.deepEqual(files[4 * k + 3], int16(want), il);
  });
});

test("multibandwrite: an existing file, rounding and saturation, logical and two-dimensional data", () => {
  const { files } = run([
    "multibandwrite(uint8([1 2; 3 4]), 'old', 'bsq')",
    "multibandwrite(uint8([1 2; 3 4]), 'head', 'bip', 'offset', 2)",
    "multibandwrite(uint8([5 6]), 'part', 'bil', [2 1 1], [2 2 1], 'offset', 2, 'fillvalue', 9)",
    "multibandwrite([0.5 1.5 -0.5; NaN Inf -Inf], 'round', 'bsq', 'precision', 'int8')",
    "multibandwrite([true false; true true], 'logical', 'bsq')",
    "multibandwrite(-0.1, 'double', 'bsq')",
  ], { old: Buffer.alloc(9, 7), head: Buffer.from("HEAD, DATA"), part: Buffer.from("HE") }, ["old", "head", "part", "round", "logical", "double"]);
  assert.deepEqual([...files[0]], [1, 2, 3, 4]);
  assert.deepEqual([...files[1]], [...Buffer.from("HE"), 1, 2, 3, 4, ...Buffer.from("DATA")]);
  assert.deepEqual([...files[2]], [...Buffer.from("HE"), 9, 9, 5, 6]);
  assert.deepEqual([...files[3]], [1, 2, 255, 0, 127, 128]);
  assert.deepEqual([...files[4]], [1, 0, 1, 1]);
  assert.equal(files[5].readDoubleLE(0), -0.1);
});

test("multibandread, multibandwrite: refusals, which leave a file as it was", () => {
  const { out, files } = run([
    "s = [2 2 1]; r = @(varargin) multibandread('k', s, 'uint8', 0, 'bsq', 'n', varargin{:});",
    ...refused([
      "multibandread('k', [2 3 1], 'uint8', 0, 'bsq', 'n')", "multibandread('k', [2 2], 'uint8', 0, 'bsq', 'n')", "multibandread('k', s, 'ubit4', 0, 'bsq', 'n')",
      "multibandread('k', s, 'char', 0, 'bsq', 'n')", "multibandread('k', s, 'uint8', 1, 'bsq', 'n')", "multibandread('k', s, 'uint8', 0, 'bqs', 'n')",
      "multibandread('k', s, 'uint8', 0, 'bsq', 'middle')", "multibandread('none', s, 'uint8', 0, 'bsq', 'n')", "multibandread('k', s, 'uint8', 0, 'bsq')",
      "r({'Row', 3})", "r({'Row', 0})", "r({'Row', 'Range', [2 1]})", "r({'Row', 1}, {'Row', 1})", "r({'Depth', 1})", "r(1)",
      "multibandwrite([], 'k', 'bsq')", "multibandwrite(1i, 'k', 'bsq')", "multibandwrite('a', 'k', 'bsq')", "multibandwrite({1}, 'k', 'bsq')",
      "multibandwrite(ones(2, 2, 2, 2), 'k', 'bsq')", "multibandwrite(1, 'k', 'b')", "multibandwrite(1, 'k', 'bsq', [1 1 1])",
      "multibandwrite(1, 'k', 'bsq', [3 1 1], s)", "multibandwrite(1, 'k', 'bsq', [1 1 1], [5 5 5])", "multibandwrite(1, 'k', 'bsq', 'precision', '*int8')",
      "multibandwrite(1, 'k', 'bsq', 'offset', 9)", "multibandwrite(1, 'new', 'bsq', 'offset', 1, 'fillvalue', 3)", "multibandwrite(1, 'k', 'bsq', 'other', 3)",
      "multibandwrite(1, 'k')",
    ]),
    "disp(exist('new', 'file'))",
  ], { k: Buffer.from([1, 2, 3, 4]) }, ["k"]);
  assert.equal(out.length, 30, out.join("\n"));
  assert.ok(!out.includes("RAN"), out.join("\n"));
  assert.equal(out[29], "     0");
  assert.deepEqual([...files[0]], [1, 2, 3, 4]);
});
