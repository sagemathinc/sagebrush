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

// (the appender follows its file through os.rename, #14444, as CPython's descriptor does)
test("an appender whose file is renamed after a write keeps every appended byte", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "append-rename-"));
  const src = [
    `import os; os.chdir(${JSON.stringify(d)})`,
    'open("rn", "wb").write(b"x")',
    'h = open("rn", "ab+"); h.write(b"abc"); os.rename("rn", "rn.new"); h.seek(0); h.write(b"Z"); h.close()',
    'print(sorted((n, open(n, "rb").read()) for n in os.listdir(".")))',
  ].join("\n");
  assert.equal(execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim(), "[('rn.new', b'xabcZ')]");
});

// (a binary appender read line by line reads the file in buffer-sized blocks, not once per line. Counted, not timed:
// the bytes read from the file over two passes)
test("an a+b file read line by line reads a bounded number of bytes", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "append-lines-"));
  const src = [
    "import io, os, _pyjs_open",
    `os.chdir(${JSON.stringify(d)})`,
    "N = 262144",
    'open("big", "wb").write((b"x" * 99 + b"\\n") * (N // 100))',
    "copied = [0]; fs = _pyjs_open._fs",
    "class F:",
    "    def __getattr__(self, k): return getattr(fs, k)",
    "    def hread(self, h, n): v = fs.hread(h, n); copied[0] += len(v); return v",
    "_pyjs_open._fs = F()",
    "for mode in ('a+b', 'ab+'):",
    "    copied[0] = 0",
    "    f = open('big', mode); f.seek(0); n = 0",
    "    while f.readline(): n += 1",
    "    f.seek(0); m = sum(1 for _ in f); f.close()",
    "    print(mode, n, m, 0 < copied[0] <= 3 * N)",
  ].join("\n");
  assert.equal(execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim(), "a+b 2621 2621 True\nab+ 2621 2621 True");
});
