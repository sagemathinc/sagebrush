import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// fwrite's 'char' precision writes characters in the file's encoding, as fread's reads them (#8338); a field named by a
// keyword, such as whos' global. The bytes are the encodings' own.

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

test("fields named by keywords", () => {
  assert.equal(run("global g; g = 3; save('x.mat', 'g'); s = whos('-file', 'x.mat'); disp(s.global)").trim(), "1");
  assert.equal(run("t.end = 4; t.if.for = [1 2]; disp(t.end + t.if.for(end)); x = [1 2 3]; y = x.^2; disp(y(end)); t(2).end = 7; disp([t.end])").trim(),
    "6\n     9\n     4     7");
});
