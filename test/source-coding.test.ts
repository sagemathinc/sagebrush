import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readSource } from "../src/runtime/source-coding";

// Source coding declarations (PEP 263): an imported module, compile() of bytes and the program file itself are read
// in the codec a declaration on their first or second line names.  Before, every source was read as UTF-8, so a
// Latin-1 file's é came out as U+FFFD (audit B2055 item 11).  The expected outputs are CPython 3.14.10's
// (python3 -I test/source_coding_cases.py, Dec 12), written here, not computed when the test runs.
const CLI = __dirname + "/../src/cli.js";
const CASES = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [CLI, ...args], { encoding: "utf8" });

test("source coding: imported modules and compile() of bytes read in the declared codec, as CPython 3.14.10", () => {
  assert.equal(run([CASES + "source_coding_cases.py"]), [
    "lat1 ['0xe9']",
    "lat2 ['0xa4']",
    "u8 ['0xe9']",
    "cp ['0x20ac']",
    "third ['0xe9']",
    "unknown SyntaxError",
    "bad SyntaxError",
    "bom SyntaxError",
    "compile bytes 0xe9",
    "utf-8-unix 42",
    "latin-1-unix 233",
    "iso-latin-1 233",
    "long utf-8 42",
    "long latin-1 233",
    "BOM utf8 SyntaxError",
    "BOM utf-8 42",
    "mode first ValueError",
    "",
  ].join("\n"));
});

test("source coding: the program file itself is read in the declared codec, as CPython 3.14.10", () => {
  const dir = mkdtempSync(join(tmpdir(), "source-coding-"));
  try {
    const file = join(dir, "main_latin1.py");
    writeFileSync(file, Buffer.from("# -*- coding: latin-1 -*-\nprint(hex(ord('\xe9')))\n", "latin1"));
    assert.equal(run([file]), "0xe9\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (the browser's import reads a file through web/shims/fs.ts, whose readFileSync gives a plain Uint8Array, not a
// Buffer: its toString ignores "utf8" and gives the bytes' numbers, so the loader's readSource decodes with
// TextDecoder.  The shim itself, run here as test/shutil.test.ts runs it, types stripped and its imports stubbed)
test("source coding: a file read through the web build's fs (a plain Uint8Array) decodes to its source", () => {
  const d = mkdtempSync(join(tmpdir(), "source-coding-shim-"));
  try {
    const src = readFileSync(join(__dirname, "..", "..", "web", "shims", "fs.ts"), "utf8").replace('import { sha256Hex } from "../../src/runtime/sha256";', 'const sha256Hex = (_d: Uint8Array): string => "";')
      .replace('import { gitBlobSha1 } from "../../src/runtime/sha1";', 'const gitBlobSha1 = (_d: Uint8Array): string => "";')
      .replace('import { listingEpoch } from "../../src/runtime/listing-epoch";', "const listingEpoch = { n: 0 };");
    assert.ok(!/^import /m.test(src), "the shim's imports, stubbed (none left)");
    writeFileSync(join(d, "fs.mts"), src);
    writeFileSync(join(d, "run.mjs"), `
      const shim = await import(${JSON.stringify(join(d, "fs.mts"))});
      shim.writeFileSync("/plain.py", "x = 42\\n");
      shim.writeFileSync("/lat.py", new Uint8Array([...new TextEncoder().encode("# coding: latin-1\\ns = '"), 0xe9, 39, 10]));
      const out = {};
      for (const f of ["/plain.py", "/lat.py"]) {
        const b = shim.readFileSync(f);
        out[f] = { buffer: typeof Buffer !== "undefined" && Buffer.isBuffer(b), bytes: [...b] };
      }
      console.log(JSON.stringify(out));
    `);
    const out = JSON.parse(execFileSync(process.execPath, [join(d, "run.mjs")], { encoding: "utf8" }));
    assert.equal(out["/plain.py"].buffer, false, "the shim gives a plain Uint8Array");
    assert.equal(readSource(new Uint8Array(out["/plain.py"].bytes), "/plain.py", "string"), "x = 42\n");
    assert.equal(readSource(new Uint8Array(out["/lat.py"].bytes), "/lat.py", "string"), "# coding: latin-1\ns = '\u00e9'\n");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

// (no PYTHON* variable of the caller's: both are run with the same small environment)
const env = { PATH: process.env.PATH, HOME: process.env.HOME, LANG: "C.UTF-8", PYTHONDONTWRITEBYTECODE: "1" };
const same = (got: string, want: string, what: string) => {
  const g = got.split("\n"), w = want.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${what} line ${i + 1}`);
};

test("source coding: compile(), exec(), ast.parse, import and reload() of bytes, their text and SyntaxErrors as CPython's", () => {
  const name = CASES + "source_coding_error_cases.py";
  const want = execFileSync("python3", [name], { encoding: "utf8", env });
  same(execFileSync(process.execPath, [CLI, name], { encoding: "utf8", env }), want, "source_coding_error_cases.py");
});

const BOM = "\xef\xbb\xbf";
// (a program, one Latin-1 character a byte)
const PROGRAMS: Record<string, string> = {
  latin: "# coding: latin-1\nprint(ascii('\xe9'))\n",
  second: "#!/usr/bin/env python3\n# -*- coding: latin-1 -*-\nprint(ascii('\xe9'))\n",
  crlf: "# coding: cp1252\r\nprint(ascii('''\x80\r\nb'''))\r\n",
  syntaxError: "# coding: latin-1\n'\xe9' + \n",
  unknown: "# coding: nope\nprint(1)\n",
  bomLatin: BOM + "# coding: latin-1\nprint(1)\n",
  bomBad: BOM + "print('\xe9')\n",
  bomBadSecond: BOM + "# x\r\nprint('\xe9')\n",
  bad: "print('\xe9')\n",
  badSecond: "# x\nprint('\xe9')\n",
  badThird: "x = 1\ny = 2\nprint('\xc3\xa9\xff')\n",
  badDeclared: "# coding: utf-8\nprint(1)\n# \xe9",
  badDeclaredHere: "#\n# coding: utf-8 \xe9\nprint(1)\n",
  badAscii: "# coding: ascii\r\nx = 1\r\ny = '\xe9'\r\n",
  badAsciiHere: "# coding: ascii \xe9\nprint(1)\n",
  utf16: "\xff\xfex\0=\x001\0\n\0",
  onlyAComment: "# \xe9\n",
  badAfterCode: "x = 1\nprint('\xe9')\n",
  badThenDeclared: "# bad \xff\n# coding: utf-8\nprint(42)\n",
  bomBadFirst: BOM + "# bad \xff\nprint(42)\n",
  surrogate: "# coding: raw-unicode-escape\nprint(ascii('\\ud800'))\n",
  surrogateThird: "# coding: raw-unicode-escape\nx = 1\ny = 'ab\\udc80'\n",
  alias1252: "# coding: 1252\nprint(ascii('\x80'))\n",
  aliasIso8859: "# coding: iso8859\nprint(ascii('\xe9'))\n",
  notANameCp1252: "# coding: cp-1252\nprint(1)\n",
  notANameUtf8Sig: "# coding: utf8-sig\nprint(1)\n",
  unknownGb: "# coding: gb-not-real\nprint(1)\n",
};

test("source coding: a program file, and one on stdin, read as CPython's: its output, SyntaxError and exit status", () => {
  const dir = mkdtempSync(join(tmpdir(), "source-coding-"));
  try {
    for (const [name, source] of Object.entries(PROGRAMS)) {
      const file = join(dir, name + ".py");
      writeFileSync(file, Buffer.from(source, "latin1"));
      for (const how of ["file", "stdin"]) {
        const go = (cmd: string, args: string[]) => {
          // (stdin a file: CPython can't seek a pipe to read on in another codec)
          const fd = openSync(file, "r");
          const r = spawnSync(cmd, how === "file" ? [...args, file] : args, { stdio: [fd, "pipe", "pipe"], encoding: "utf8", env });
          closeSync(fd);
          return `${r.status}\n${r.stdout}${r.stderr}`;
        };
        same(go(process.execPath, [CLI]), go("python3", []), `${name}, ${how}`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("source coding: a program piped to stdin is read in its declared codec, and -m's module", () => {
  const dir = mkdtempSync(join(tmpdir(), "source-coding-"));
  try {
    const source = Buffer.from(PROGRAMS.latin, "latin1");
    assert.equal(execFileSync(process.execPath, [CLI], { input: source, encoding: "utf8" }), "'\\xe9'\n");
    writeFileSync(join(dir, "declared.py"), source);
    writeFileSync(join(dir, "undeclared.py"), Buffer.from("x = 1\nprint('\xe9')\n", "latin1"));
    assert.equal(execFileSync(process.execPath, [CLI, "-m", "declared"], { cwd: dir, encoding: "utf8" }), "'\\xe9'\n");
    const r = spawnSync(process.execPath, [CLI, "-m", "undeclared"], { cwd: dir, encoding: "utf8" });
    assert.deepEqual([r.status, r.stdout], [1, ""]);
    assert.match(r.stderr, /undeclared\.py", line 2\n.*\n.*\^\nSyntaxError: Non-UTF-8 code starting with '\\xe9' on line 2, but no encoding declared; see/);
    // (CPython's file reader calls the second line, after a line of code, line 1; its text is the second line's)
    const f = spawnSync(process.execPath, [CLI, join(dir, "undeclared.py")], { encoding: "utf8" });
    assert.equal(f.stdout, "");
    assert.match(f.stderr, /undeclared\.py", line 1\n    print\('.'\)\n.*\^\nSyntaxError: Non-UTF-8 code starting with '\\xe9' in file .*undeclared\.py on line 1, but no encoding declared; see/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("source coding: a codec CPython has and Sagebrush doesn't is refused by name, never read as another", () => {
  for (const name of ["iso-8859-15", "koi8-r", "cp1251", "mac_roman", "gb18030", "shift_jis", "utf-7", "unicode_escape"]) {
    const r = spawnSync(process.execPath, [CLI], { input: Buffer.from(`# coding: ${name}\nprint('\xe9')\n`, "latin1"), encoding: "utf8" });
    assert.deepEqual([r.status, r.stdout, r.stderr], [1, "", `  File "<stdin>", line 0\nSyntaxError: encoding not supported yet: ${name}\n`]);
  }
});

// (Sage 10.10's load() reads a .py or .sage file as UTF-8 text, so a coding declaration is a comment there)
test("source coding: Sage's load() reads a file as UTF-8 text, as Sage's does", () => {
  const dir = mkdtempSync(join(tmpdir(), "source-coding-"));
  try {
    for (const ext of ["py", "sage"]) {
      writeFileSync(join(dir, "latin." + ext), Buffer.from("# coding: latin-1\nprint(ascii('\xc3\xa9'))\n", "latin1"));
      writeFileSync(join(dir, "bad." + ext), Buffer.from("# coding: latin-1\nprint(ascii('\xe9'))\n", "latin1"));
    }
    const out = execFileSync(process.execPath, [CLI, "--sage", "-c", "load('latin.py', 'latin.sage')"], { cwd: dir, encoding: "utf8" });
    assert.equal(out, "'\\xe9'\n'\\xe9'\n");
    for (const ext of ["py", "sage"]) {
      const r = spawnSync(process.execPath, [CLI, "--sage", "-c", `load('bad.${ext}')`], { cwd: dir, encoding: "utf8" });
      assert.equal(r.status, 1, ext);
      assert.match(r.stderr, /UnicodeDecodeError: 'utf-8' codec can't decode byte 0xe9 in position 31: invalid continuation byte/, ext);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
