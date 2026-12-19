import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sourceText } from "../src/runtime/source-coding";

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
// Buffer: its toString ignores "utf8" and gives the bytes' numbers, so the loader's sourceText decodes with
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
    assert.equal(sourceText(new Uint8Array(out["/plain.py"].bytes)), "x = 42\n");
    assert.equal(sourceText(new Uint8Array(out["/lat.py"].bytes)), "# coding: latin-1\ns = '\u00e9'\n");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
