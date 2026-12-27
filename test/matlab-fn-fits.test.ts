import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_fn/files_fits.py: fitsread, fitswrite, fitsdisp and matlab.io.fits. The files' bytes were compared with
// those CFITSIO 4.5.0 writes; here a few are compared with the FITS standard's rules, and files are made by hand.
const CLI = __dirname + "/../src/cli.js";

const inFolder = (go: (run: (lines: string[]) => string, dir: string) => void) => {
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-fits-"));
  try {
    go((lines) => {
      const r = spawnSync(process.execPath, [CLI, "--matlab"], { cwd: dir, input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      return r.stdout.split("\n").filter((l) => l.trim()).map((l) => l.trim().replace(/ +/g, " ")).join("\n");
    }, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const fails = (code: string) => `try, ${code}, disp('no error'), catch e, disp(e.message), end`;
const card = (s: string) => s.padEnd(80);
const block = (cards: string[]) => Buffer.from([...cards, "END"].map(card).join("").padEnd(2880 * Math.ceil((cards.length + 1) / 36)), "latin1");

test("fits: fitswrite's bytes are the standard's, rows and columns in FITS's order, and fitsread reads them back", () => inFolder((run, dir) => {
  assert.equal(run([
    "A = int16([1 2 3; 4 5 -6]); fitswrite(A, 'a.fits'); disp(fitsread('a.fits')); disp(class(fitsread('a.fits'))); disp(class(fitsread('a.fits', 'raw')))",
    "B = [pi NaN; -Inf 0]; fitswrite(B, 'b.fits'); disp(isequaln(fitsread('b.fits'), B))",
    "C = reshape(single(1:24), [2 3 4]); fitswrite(C, 'c.fits'); disp(isequal(fitsread('c.fits'), double(C))); disp(size(fitsread('c.fits', 'PixelRegion', {[2 2], [1 2 3], [2 4]})))",
    "fitswrite(uint8(200), 'd.fits'); disp(fitsread('d.fits')); fitswrite([1; 2; 3], 'd.fits', 'WriteMode', 'append'); disp(fitsread('d.fits', 'image')')",
  ]), "1 2 3\n4 5 -6\ndouble\nint16\n1\n1\n1 2 3\n200\n1 2 3");
  const b = readFileSync(join(dir, "a.fits"));
  assert.equal(b.length, 5760);
  const head = b.subarray(0, 2880).toString("latin1");
  assert.match(head, /^SIMPLE  =                    T .{49}BITPIX  =                   16 .{49}NAXIS   =                    2 .{49}NAXIS1  =                    3 .{49}NAXIS2  =                    2 /);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((k) => b.readInt16BE(2880 + 2 * k)), [1, 2, 3, 4, 5, -6]);
}));

test("fits: a file from elsewhere: scaling, undefined values, big-endian data, damage", () => inFolder((run, dir) => {
  const data = Buffer.alloc(2880);
  [10, -99, 30, 40].forEach((x, k) => data.writeInt16BE(x, 2 * k));
  const cards = ["SIMPLE  =                    T", "BITPIX  =                   16", "NAXIS   =                    2", "NAXIS1  =                    2",
    "NAXIS2  =                    2", "BSCALE  =                  0.5", "BZERO   =                100.0", "BLANK   =                  -99", "OBJECT  = 'it''s M 31'  / target"];
  writeFileSync(join(dir, "x.fits"), Buffer.concat([block(cards), data]));
  writeFileSync(join(dir, "short.fits"), Buffer.concat([block(cards), data.subarray(0, 5)]));
  writeFileSync(join(dir, "no.fits"), "not a FITS file");
  const out = run([
    "disp(fitsread('x.fits')); disp(fitsread('x.fits', 'raw'))",
    "f = matlab.io.fits.openFile('x.fits'); disp(matlab.io.fits.readKey(f, 'object')); " + fails("matlab.io.fits.readImg(f)"),
    fails("matlab.io.fits.writeKey(f, 'A', 1)") + "; matlab.io.fits.closeFile(f)",
    fails("fitsread('short.fits')"), "try, fitsread('no.fits'), disp('read'), catch, disp('refused'), end", "try, fitsread('none.fits'), disp('read'), catch, disp('refused'), end",
  ]);
  assert.match(out, /^105 NaN\n115 120\n10 -99\n30 40\nit's M 31\nreadImg of an integer image with scaling factors/);
  assert.match(out, /\nThe FITS file is open for reading only\.\nThe FITS file ends before the data its header describes\.\nrefused\nrefused$/);
}));

test("fits: header keywords: text of any length, quotes, numbers, order, and those of the layout refused", () => inFolder((run) => {
  const out = run([
    "f = matlab.io.fits.createFile('k.fits'); matlab.io.fits.createImg(f, 'uint8', [2 2]);",
    "s = [repmat('ab''c ', 1, 40) 'end']; matlab.io.fits.writeKey(f, 'LONG', s, 'a comment'); disp(isequal(matlab.io.fits.readKeyLongStr(f, 'LONG'), s))",
    "matlab.io.fits.writeKey(f, 'LONG', 'short'); disp(matlab.io.fits.readCard(f, 'LONG'))",
    "matlab.io.fits.writeKey(f, 'YES', true); disp(matlab.io.fits.readKey(f, 'YES')); matlab.io.fits.writeKey(f, 'Z', 1-2i); disp(matlab.io.fits.readKeyCmplx(f, 'Z'))",
    fails("matlab.io.fits.writeKey(f, 'NAXIS2', 7)"), fails("matlab.io.fits.writeKey(f, 'X', NaN)"), fails("matlab.io.fits.readKey(f, 'ABSENT')"), fails("matlab.io.fits.readKey(77, 'YES')"),
    "matlab.io.fits.closeFile(f)",
  ]);
  assert.equal(out, ["1", "LONG = 'short '", "T", "1.0000 - 2.0000i",
    "Writing the keyword NAXIS2, which says how the data are stored (not supported in Sagebrush).",
    "A FITS keyword's value must be finite.", "The current HDU has no keyword 'ABSENT'.", "The file pointer is not one of an open FITS file."].join("\n"));
}));

test("fits: compressed images hold what was written, whole and in parts, and imgCompress keeps an image's keywords", () => inFolder((run) => {
  assert.equal(run([
    "import matlab.io.*",
    "A = int32(reshape(mod((1:35).^3, 1009), [5 7])) - int32(500);",
    "for t = {'RICE', 'GZIP', 'GZIP2'}",
    "  for c = {'uint8', 'int16', 'int32'}",
    "    f = fits.createFile('!c.fits'); fits.setCompressionType(f, t{1}); fits.setTileDim(f, [2 3]); fits.createImg(f, c{1}, [5 7]);",
    "    B = cast(mod(A, 200), c{1}); fits.writeImg(f, B); fits.writeImg(f, B(1:2, 1:2), [3 4]); D = B; D(3:4, 4:5) = B(1:2, 1:2); fits.closeFile(f);",
    "    f = fits.openFile('c.fits'); fits.movAbsHDU(f, 2); if ~isequal(fits.readImg(f), D) || ~isequal(fits.readImg(f, [2 2], [5 6], [3 2]), D([2 5], 2:2:6)), disp([t c]), end, fits.closeFile(f);",
    "  end",
    "end",
    "f = fits.createFile('!u.fits'); fits.createImg(f, 'int32', [5 7]); fits.writeImg(f, A); fits.writeKey(f, 'GAIN', 3, 'g');",
    "g = fits.createFile('!v.fits'); fits.imgCompress(f, g); disp(fits.isCompressedImg(g)); disp(isequal(fits.readImg(g), A)); disp(fits.readKeyDbl(g, 'GAIN')); disp(fits.readKey(g, 'ZNAXIS1'))",
    fails("fits.imgCompress(g, f)"), "fits.closeFile(f); fits.closeFile(g)",
  ]), "1\n1\n3\n7\nimgCompress of an image that is compressed already (not supported in Sagebrush).");
}));

test("fits: tables: columns written and read, scaled, inserted and deleted", () => inFolder((run) => {
  assert.equal(run([
    "import matlab.io.*",
    "f = fits.createFile('t.fits'); fits.createTbl(f, 'binary', 0, {'a', 'v', 's'}, {'1J', '2E', '4A'}, {'m', '', ''}, 'T');",
    "fits.writeCol(f, 1, 1, [3; -4; 5]); fits.writeCol(f, 2, 1, single([1 2; 3 4; 5 NaN])); fits.writeCol(f, 3, 1, ['ab  '; 'cdef'; 'g   ']);",
    "disp(fits.readCol(f, 1)'); disp(class(fits.readCol(f, 1))); [x, u] = fits.readCol(f, 2, 2, 2); disp(x(1, :)); disp(u)",
    "fits.deleteRows(f, 1, 1); fits.insertRows(f, 1, 1); disp(fits.readCol(f, 1)')",
    "fits.deleteCol(f, 2); disp(fits.getNumCols(f)); disp(fits.getColName(f, 's')); fits.setTscale(f, 1, 2, 1); disp(fits.readCol(f, 1)')",
    fails("fits.readCol(f, 9)"), fails("fits.writeCol(f, 1, 1, 1e12)"), fails("fits.getImgSize(f)"),
    "fits.createTbl(f, 'ascii', 0, {'p', 'q'}, {'I6', 'F9.3'}); fits.writeCol(f, 1, 1, [12; -7]); fits.writeCol(f, 2, 1, [1.25; -100.5]); fits.closeFile(f)",
    "c = fitsread('t.fits', 'asciitable'); disp([c{:}]); c = fitsread('t.fits', 'binarytable', 1, 'TableColumns', 1); disp(c{1}')",
  ]).replace(/\nThe current HDU [^\n]*/, "\nNOIMAGE").replace(/\n(The column|The table)[^\n]*/, "\nNOCOL"),
  ["3 -4 5", "int32", "3 4", "0 0", "0 1", "0 -4 5", "2", "2", "1 -7 11",
    "NOCOL", "A value is out of the range of the FITS data type.", "NOIMAGE", "12.0000 1.2500", "-7.0000 -100.5000", "0 -4 5"].join("\n"));
}));

test("fits: what isn't supported is refused, and arguments that make no sense are errors", () => inFolder((run, dir) => {
  const out = run([
    "fitswrite([1 2; 3 4], 'a.fits')", fails("fitswrite(uint16(1), 'b.fits')"), fails("fitswrite([], 'b.fits')"), fails("fitswrite(1i, 'b.fits')"),
    fails("fitswrite([1.5 2], 'b.fits', 'Compression', 'rice')"), fails("fitsread('a.fits', 'Info', 1)"), fails("fitsread('a.fits', 'image', 2)"),
    fails("fitsread('a.fits', 'PixelRegion', {[1 3], 1})"), fails("fitsread()"), fails("matlab.io.fits.setHCompScale(1, 2)"),
    "f = matlab.io.fits.createFile('!c.fits'); matlab.io.fits.createImg(f, 'int16', [2 2]);", fails("matlab.io.fits.writeImg(f, [1 NaN; 2 3])"),
    fails("matlab.io.fits.writeImg(f, [1 2 3])"), fails("matlab.io.fits.writeImg(f, 40000*ones(2))"), "matlab.io.fits.closeFile(f)", fails("matlab.io.fits.closeFile(f)"), fails("matlab.io.fits.createFile('a.fits')"),
  ]);
  assert.doesNotMatch(out, /no error/);
  assert.equal(out.split("\n").length, 14);
  assert.match(out, /uint16 data/);
  assert.equal(existsSync(join(dir, "b.fits")), false);
}));

test("a namespace of built-in functions: by its full name, and imported whole or in part (lib/_matlab.py, lib/_matlab_files.py)", () => inFolder((run) => {
  const use = (first: string, name: string) => run([first + `fitswrite([1 2 3], 'n.fits'); f = ${name}openFile('n.fits'); disp(${name}getImgSize(f)); ${name}closeFile(f)`]);
  assert.equal(use("", "matlab.io.fits."), "1 3");
  assert.equal(use("import matlab.io.*\n", "fits."), "1 3");
  assert.equal(use("import matlab.io.fits.*\n", ""), "1 3");
  assert.equal(run([fails("matlab.io.fits.nothing(1)"), fails("matlab.io.other.f(1)")]), "Unrecognized function or variable 'matlab.io.fits.nothing'.\nUnrecognized function or variable 'matlab.io.other'.");
}));

test("fits: a file opened twice is one file, and what one pointer writes stays", () => inFolder((run, dir) => {
  const op = (v: string, mode = ", 'readwrite'") => `${v} = matlab.io.fits.openFile('t.fits'${mode});`;
  const F = "matlab.io.fits.";
  symlinkSync("t.fits", join(dir, "l.fits"));
  assert.equal(run([
    `fitswrite([1 2], 't.fits'); ${op("a")} ${op("b")} ${op("r", "")} ${F}writeImg(a, [7 8]); disp(${F}readImg(b)); disp(${F}readImg(r))`,
    fails(`${F}setBscale(b, 2, 0)`) + "; " + fails(`${F}deleteFile(b)`),
    `${F}closeFile(a); ${F}writeKey(b, 'K', int32(5)); ${F}closeFile(b); disp(fitsread('t.fits')); disp(${F}readKey(r, 'K'))`,
    // (a reader's file isn't opened for changes: CFITSIO's error 104)
    fails(op("a")) + `; ${F}closeFile(r)`,
    // (each pointer keeps its HDU's number, by a link too; the last one deleted under a pointer is no HDU)
    "fitswrite([3 4], 't.fits', 'WriteMode', 'append'); fitswrite([5 6], 't.fits', 'WriteMode', 'append')",
    `${op("a")} b = ${F}openFile('l.fits', 'readwrite'); ${F}movAbsHDU(b, 3); ${F}movAbsHDU(a, 2); ${F}deleteHDU(a); disp(${F}readImg(a)); ${fails(`${F}readImg(b)`)}`,
    `${F}movAbsHDU(b, 1); ${F}closeFile(a); ${F}writeImg(b, [9 9]); ${F}closeFile(b); disp(fitsread('t.fits')); disp(fitsread('t.fits', 'image'))`,
  ]),
  "7 8\n7 8\nsetBscale for a file that another file pointer has open: close that one first (not supported in Sagebrush).\n" +
  "deleteFile for a file that another file pointer has open: close that one first (not supported in Sagebrush).\n7 8\n5\n" +
  "The file 't.fits' is open for reading only: close it before opening it for writing.\n5 6\n" +
  "The current HDU, number 3, was deleted through another file pointer: move to another one.\n9 9\n5 6");
}));
