import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
