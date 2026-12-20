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

test("fread with a skip reads whole characters in the file's encoding", () => {
  assert.equal(run([
    "f = fopen('one.txt','r','n','UTF-8'); [x,n] = fread(f,'*char',1); disp([double(x) n]), fclose(f);",
    "f = fopen('two.txt'); [x,n] = fread(f,'*char',1); disp(mat2str(double(x))), disp(n), fclose(f);",
  ], { "one.txt": Buffer.from([0xc3, 0xa9]), "two.txt": Buffer.from([0xc3, 0xa9, 0x20, 0x41]) }),
  "   233     1\n[233;65]\n     2\n");
});

test("fgets reads fopen's encoding and a stray byte never takes the next line", () => {
  assert.equal(run([
    "f = fopen('latin.txt','r','n','ISO-8859-1'); disp(double(fgets(f,2))), disp(double(fgets(f))), fclose(f);",
    "f = fopen('latin.txt'); disp(double(fgets(f,2))), disp(double(fgets(f))), fclose(f);",
    "f = fopen('w.txt','w','n','ISO-8859-1'); fprintf(f,'%s',char(233)); fclose(f);",
    "f = fopen('w.txt'); disp(fread(f)), fclose(f);",
    "try, fopen('latin.txt','r','n','Shift_JIS'); catch e, disp(e.message), end",
  ], { "latin.txt": Buffer.from([0xe9, 0x0a, 0x41, 0x0a]) }),
  "   233    10\n    65    10\n       65533          10\n    65    10\n   233\n"
  + "fopen: the encoding 'Shift_JIS' is not supported in Sagebrush yet.\n");
});

test("fread and fwrite read long as 64 bits in the 'a' and 's' machine formats, fopen's or the call's", () => {
  assert.equal(run([
    "f = fopen('be.bin'); [x,n] = fread(f,'long','s'); disp([x n]), fclose(f);",
    "f = fopen('le.bin'); [x,n] = fread(f,'ulong','a'); disp([x n]), fclose(f);",
    "f = fopen('be.bin','r','s'); [x,n] = fread(f,'long'); disp([x n]), fclose(f);",
    "f = fopen('short.bin','r','s'); disp(fread(f,'uint16')), fclose(f);",
    "f = fopen('o.bin','w','a'); disp(fwrite(f,1,'long')), fclose(f); f = fopen('o.bin'); disp(numel(fread(f))), fclose(f);",
  ], {
    "be.bin": Buffer.from([0, 0, 0, 0, 0, 0, 0, 1]), "le.bin": Buffer.from([1, 0, 0, 0, 0, 0, 0, 0]),
    "short.bin": Buffer.from([1, 2, 3]),
  }), "     1     1\n     1     1\n     1     1\n   258\n     1\n     8\n");
});

test("fprintf returns the bytes written in the file's encoding, and char*1 reads one byte per value", () => {
  assert.equal(run([
    "f = fopen('cafe.txt','w','n','ISO-8859-1'); n = fprintf(f,'%s','café'); fclose(f); disp(n)",
    "f = fopen('cafe.txt'); disp(numel(fread(f))), fclose(f);",
    "f = fopen('u.txt'); [x,n] = fread(f,'char*1',1); disp(mat2str(x')), disp(n), fclose(f);",
    "f = fopen('u.txt'); [x,n] = fread(f,'*char*1'); disp(class(x)), disp(n), fclose(f);",
  ], { "u.txt": Buffer.from([0xc3, 0xa9, 0x41]) }), "     4\n     4\n[195 65]\n     2\nchar\n     3\n");
});
