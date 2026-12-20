import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// MATLAB R2026b file I/O, #20615. Write the input bytes independently of MATLAB mode.
const cli = join(__dirname, "..", "src", "cli.js");

function run(lines: string[], files: Record<string, string | Buffer>) {
  const dir = mkdtempSync(join(tmpdir(), "sb-file-read-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n"));
    for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("fgets counts characters and leaves the rest of the line for the next read", () => {
  assert.equal(run([
    "f = fopen('t.txt');",
    "disp(fgets(f,1)), disp(fgets(f,1)), disp(double(fgets(f,9)))",
    "disp(fgets(f,1)), disp(fgetl(f)), disp(fgets(f,1)), fclose(f);",
  ], { "t.txt": "12\néx\n" }), "1\n2\n    10\né\nx\n    -1\n");
});

test("fread accepts a machine format after the precision without a size or skip", () => {
  assert.equal(run([
    "f = fopen('b.bin'); disp(fread(f,'uint16','ieee-be'))",
    "frewind(f); disp(fread(f,1,'uint16','b'))",
    "frewind(f); disp(fread(f,\"uint16\",\"s\"))",
    "frewind(f); disp(fread(f,Inf,'uint16',0,'ieee-le')), fclose(f);",
  ], { "b.bin": Buffer.from([1, 2]) }), "   258\n   258\n   258\n   513\n");
});

test("fread accepts a byte skip after the precision with or without a machine format", () => {
  assert.equal(run([
    "f = fopen('b.bin'); disp(fread(f,'uint8',1)), fclose(f);",
    "f = fopen('s.bin'); [a,n] = fread(f,'uint16',1,'ieee-be'); disp(mat2str(a)), disp(n), fclose(f);",
  ], { "b.bin": Buffer.from([1, 2]), "s.bin": Buffer.from([1, 2, 0, 3, 4]) }), "     1\n[258;772]\n     2\n");
});

test("feof records a previous read reaching EOF and frewind clears it", () => {
  assert.equal(run([
    "f = fopen('empty'); disp([feof(f) feof(f)])",
    "a = fgetl(f); disp([a feof(f)]), frewind(f); disp(feof(f))",
    "g = fopen('t.txt'); a = fread(f); disp([isempty(a) feof(f) feof(g)]), fclose(f);",
    "disp(fgets(g)), disp(feof(g)), fclose(g);",
  ], { empty: "", "t.txt": "last" }), "   0   0\n    -1     1\n   0\n   1   1   0\nlast\n   1\n");
});

test("readmatrix counts blank header lines before ignoring empty data lines", () => {
  assert.equal(run([
    "disp(mat2str(readmatrix('r.csv','NumHeaderLines',2)))",
    "disp(mat2str(readmatrix('s.csv','NumHeaderLines',2)))",
  ], { "r.csv": "A,B\n\n1,2\n3,4\n", "s.csv": "\r\nA,B\r\n1,2\r\n\r\n3,4\r\n" }), "[1 2;3 4]\n[1 2;3 4]\n");
});

test("readmatrix consumes the UTF-8 byte order mark before parsing the first field", () => {
  assert.equal(run([
    "disp(mat2str(readmatrix('r.csv')))",
    "disp(mat2str(readmatrix('s.csv','Delimiter',';')))",
  ], { "r.csv": "\uFEFF1,2\n", "s.csv": '\uFEFF"3";4\n5;6\n' }), "[1 2]\n[3 4;5 6]\n");
});
