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

// (Codex check at 67dbb68c: two spellings of one file, "s/../p" or through a symlinked directory's "..", are one
// file's writers. A dropped writer is written before the other spelling is opened, and not again at the end of the
// run over the newer write. CPython 3.14.10 after the run: "new", "new", "2", "firstsecond", and a writer held to the
// end "A")
test("a dropped writer under another spelling is not written again at the end; a held one is", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-spell-"));
  fs.mkdirSync(path.join(d, "s"));
  fs.mkdirSync(path.join(d, "dest", "child"), { recursive: true });
  fs.symlinkSync(path.join(d, "dest", "child"), path.join(d, "link"));
  const q = (s: string) => JSON.stringify(s);
  const src = [
    `f = open(${q(d + "/s/../p")}, "w"); f.write("old"); del f`,
    `with open(${q(d + "/p")}, "w") as g: g.write("new")`,
    `f = open(${q(d + "/link/../q")}, "w"); f.write("old"); del f`,
    `with open(${q(d + "/dest/q")}, "w") as g: g.write("new")`,
    // (Codex's forms: "../" from a subdirectory against the absolute name, json and binary append)
    `import json, os; os.chdir(${q(d + "/s")})`,
    `json.dump(1, open("../state.json", "w")); json.dump(2, open(${q(d + "/state.json")}, "w")); open(${q(d + "/state.json")}).read()`,
    `f = open("../b.bin", "wb"); f.write(b"first"); del f`,
    `g = open(${q(d + "/b.bin")}, "ab"); g.write(b"second"); del g; open(${q(d + "/b.bin")}, "rb").read()`,
    // (a writer still held at the end, its file truncated by a reopen: written at the end, as CPython's finalizer)
    `h = open(${q(d + "/held")}, "w"); h.write("A"); open(${q(d + "/held")}, "w").close()`,
  ].join("\n");
  execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" });
  const read = (...p: string[]) => fs.readFileSync(path.join(d, ...p), "utf8");
  assert.deepEqual([read("p"), read("dest", "q"), read("state.json"), read("b.bin"), read("held")], ["new", "new", "2", "firstsecond", "A"]);
});
