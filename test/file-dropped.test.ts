import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// A file dropped without close() is read back in the same run as CPython's reference counting has it: written before
// its path is opened for reading (#13676, lib/_pyjs_open.py _show). test/file_dropped_cases.py; the .out is CPython
// 3.14.10's.
const ROOT = join(__dirname, "../..");
const DIST = join(__dirname, "..");
const CLI = join(DIST, "src/cli.js");
const CASES = join(ROOT, "test/file_dropped_cases.py");
const OUT = join(ROOT, "test/file_dropped_cases.out");

test("a dropped file reads back in the same run, as CPython 3.14.10's", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

test("file_dropped_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

// (two cells of one session, as a notebook runs them: no flush between them; the second reads what the first dropped)
test("the next cell reads a file the previous cell dropped", () => {
  const js = `
const c = require(${JSON.stringify(DIST + "/src/compile.js")});
const os = require("node:os"), fs = require("node:fs"), path = require("node:path");
const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-"));
const p = JSON.stringify(path.join(d, "cell.json"));
Promise.resolve(c.initParser && c.initParser()).then(() => {
  // (lib on the path, as the CLI has it)
  c.R.importModule("sys").path.push(c.libDir());
  c.execModule("import json\\njson.dump({'cell': 1}, open(" + p + ", 'w'))\\nf = open(" + p + " + '.txt', 'w'); f.write('kept'); f = None\\n", "<cell1>", "__main__");
  c.execModule("import json, sys\\nprint(json.load(open(" + p + ")), open(" + p + " + '.txt').read())\\nsys.stdout.flush()\\n", "<cell2>", "__main__");
});
`;
  assert.equal(execFileSync(process.execPath, ["-e", js], { encoding: "utf8" }).trim(), "{'cell': 1} kept");
});

// (text its encoding can't hold is refused at the write, as CPython's, and is never in what a reader is shown)
test("a write its encoding can't hold raises there; a reader and close() see what was written before", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-enc-"));
  const p = JSON.stringify(path.join(d, "p"));
  const src = [
    `w = open(${p}, "w", encoding="ascii"); w.write("ok")`,
    "try:",
    "    w.write('\\u00e9')",
    "except UnicodeEncodeError as e:",
    "    print(type(e).__name__)",
    `print(repr(open(${p}).read()))`,
    "w.close()",
    `print(repr(open(${p}).read()))`,
  ].join("\n");
  assert.equal(execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim(), "UnicodeEncodeError\n'ok'\n'ok'");
});

// (TESTS check at afcb0bc3: a writer shows only while its file holds what it left there, and only while the file is
// still there. The first gives CPython's 'oldZ': a dropped writer is written before its file is opened to append. A writer follows its file through os.rename, #14444)
test("a read never writes over newer data, nor makes a renamed file's name again", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const run = (src: string): [string, string[]] => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-checks-"));
    const out = execFileSync(process.execPath, [CLI, "-c", `import os; os.chdir(${JSON.stringify(d)})\n${src}`], { encoding: "utf8" }).trim();
    return [out, fs.readdirSync(d).sort()];
  };
  // (without the check 'old', the appended Z written over)
  assert.deepEqual(run(`a = open("p", "w"); a.write("old"); a = None\ng = open("p", "a"); g.write("Z"); g.close()\nprint(repr(open("p").read()))`), ["'oldZ'", ["p"]]);
  // (a renamed file's writer, as CPython's)
  assert.deepEqual(run(`a = open("p", "w"); a.write("AAA"); a = None\nos.rename("p", "q")\nprint(repr(open("q").read()), os.path.exists("p"))`), ["'AAA' False", ["q"]]);
});
