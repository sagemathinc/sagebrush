import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// A file dropped without close() is read back in the same run as CPython's reference counting has it: written before
// its path is opened again (#13676, lib/_pyjs_open.py _flush_path). test/file_dropped_cases.py; the .out is CPython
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

// (Codex check at 4abd9a1d: a path through a symlinked directory's ".." is the link target's parent, so a close writes
// where CPython does, not where the text "link/.." would collapse to; the symlink is made here, os.symlink being absent)
test("a close through link/.. writes where the OS resolves it", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-link-"));
  fs.mkdirSync(path.join(d, "dest", "child"), { recursive: true });
  fs.symlinkSync(path.join(d, "dest", "child"), path.join(d, "link"));
  fs.writeFileSync(path.join(d, "p"), "original");
  const src = `with open(${JSON.stringify(d + "/link/../p")}, "w") as f:\n    f.write("X")\n`;
  execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" });
  // (the path text keeps its "..": node's path.join would collapse it. CPython 3.14.10: dest/p is "X", p stays
  // "original")
  assert.deepEqual([fs.readFileSync(path.join(d, "dest", "p"), "utf8"), fs.readFileSync(path.join(d, "p"), "utf8")], ["X", "original"]);
});
