import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// fwrite's bytes: 'char' writes characters in the file's encoding, as fread's reads them (#8338); an integer precision
// writes a whole number exactly (#8339). The bytes are the encodings' own, and the integers' base 256 digits.

const CLI = join(__dirname, "..", "src", "cli.js");

function run(code: string): string {
  const cwd = mkdtempSync(join(tmpdir(), "matlab-fwrite-"));
  try {
    return execFileSync(process.execPath, [CLI, "--matlab", "-c", code], { encoding: "utf8", cwd });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

/** the bytes of a file after the calls of fwrite */
const bytes = (calls: string, open = "'x.bin', 'w'") =>
  run(`f = fopen(${open}); ${calls} fclose(f); f = fopen('x.bin'); disp(mat2str(fread(f)')); fclose(f);`).trim();

test("fwrite's char: characters in the file's encoding, column by column", () => {
  assert.equal(bytes("c = fwrite(f, char([233 120; 946 121]), 'char'); disp(c);", "'x.bin', 'w', 'n', 'UTF-8'"), "4\n[195 169 206 178 120 121]");
  assert.equal(bytes("fwrite(f, \"é€\", 'char'); fwrite(f, [65 66], 'char');"), "[195 169 226 130 172 65 66]");
  assert.equal(bytes("fwrite(f, char([55357 56832]), 'char');"), "[240 159 152 128]");
  assert.equal(bytes("fwrite(f, 'é', 'char'); fwrite(f, 'ab', 'char', 2);", "'x.bin', 'w', 'n', 'ISO-8859-1'"), "[233 0 0 97 0 0 98]");
});

test("the default uint8 takes the character codes, a string's as a character vector's", () =>
  assert.equal(bytes("fwrite(f, 'é€'); fwrite(f, \"é\");"), "[233 255 233]"));

test("integer precisions: whole numbers exactly, halves away from zero, saturated", () => {
  const u = "bitshift(uint64(1), 52) + uint64(1)";
  assert.equal(bytes(`fwrite(f, ${u}, 'uint64');`), "[1 0 0 0 0 0 16 0]");
  assert.equal(bytes(`fwrite(f, -double(${u}), 'int64');`), "[255 255 255 255 255 255 239 255]");
  assert.equal(bytes(`fwrite(f, 2^53 - 1, 'uint64', 0, 'b');`), "[0 31 255 255 255 255 255 255]");
  assert.equal(bytes("fwrite(f, [0.5 - 2^-54, 0.5, 2.5, 300, -1, NaN]);"), "[0 1 3 255 0 0]");
  assert.equal(bytes("fwrite(f, [-0.5 -2.5 -200], 'int8');"), "[255 253 128]");
});
