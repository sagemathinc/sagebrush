import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// An append-mode file writes at the end of the file whatever its position, as CPython's (#14217): the bytes each case
// leaves. test/file_append_cases.py; the .out is CPython 3.14.10's.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/file_append_cases.py");
const OUT = join(ROOT, "test/file_append_cases.out");

test("append-mode writes land at the end of the file, as CPython 3.14.10's", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

test("file_append_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

// (not an oracle row: CPython's appender writes the renamed file through its descriptor, rn.new 'xabcZ'. Sagebrush
// writes by name (#14541), as master does, so 'rn' is made again; this pins that none of the appended bytes are lost,
// which master's 'Zbc' does: the identity check keeps a seek from reading the renamed name's absence as an empty file)
test("an appender whose file is renamed after a write keeps every appended byte", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "append-rename-"));
  const src = [
    `import os; os.chdir(${JSON.stringify(d)})`,
    'open("rn", "wb").write(b"x")',
    'h = open("rn", "ab+"); h.write(b"abc"); os.rename("rn", "rn.new"); h.seek(0); h.write(b"Z"); h.close()',
    'print(sorted((n, open(n, "rb").read()) for n in os.listdir(".")))',
  ].join("\n");
  assert.equal(execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim(), "[('rn', b'abcZ'), ('rn.new', b'x')]");
});

// (a binary appender read line by line copies about the file's size in all, not the buffer once per line: the
// runtime's BytesIO.getvalue() copies its buffer, so a line's end is looked for in the bytes ahead only (_has_nl).
// Counted, not timed: the bytes the module copies through getvalue() and bytes() over two passes, against 16 times
// the file's size; f11d1b4c copied it whole for each line, 5,000 times its size)
test("an a+b file read line by line copies a bounded number of bytes", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "append-lines-"));
  const src = [
    "import io, os, _pyjs_open",
    `os.chdir(${JSON.stringify(d)})`,
    "N = 262144",
    'open("big", "wb").write((b"x" * 99 + b"\\n") * (N // 100))',
    "copied = [0]",
    "gv = io.BytesIO.getvalue",
    "def getvalue(self):",
    "    v = gv(self); copied[0] += len(v); return v",
    "io.BytesIO.getvalue = getvalue",
    "def counted(*a):",
    "    v = bytes(*a); copied[0] += len(v); return v",
    "_pyjs_open.bytes = counted",
    "for mode in ('a+b', 'ab+'):",
    "    copied[0] = 0",
    "    f = open('big', mode); f.seek(0); n = 0",
    "    while f.readline(): n += 1",
    "    f.seek(0); m = sum(1 for _ in f); f.close()",
    "    print(mode, n, m, copied[0] <= 16 * N)",
  ].join("\n");
  assert.equal(execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim(), "a+b 2621 2621 True\nab+ 2621 2621 True");
});
