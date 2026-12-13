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

// (Codex check at 2b9dd2e3: an early write that fails, here a refused write, leaves the dropped file's data unwritten,
// written at the end of the run; it is not dropped. CPython 3.14.10 had closed the file when it was dropped: "dropped")
test("a dropped file whose early write fails is written at the end", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-fail-"));
  const p = JSON.stringify(path.join(d, "p"));
  const src = [
    "import _pyjs_open, _fs",
    `f = open(${p}, "w"); f.write("dropped"); del f`,
    "class Refuse:",
    "    def __getattr__(self, n): return getattr(_fs, n)",
    "    def write(self, *a): raise PermissionError(13, 'Permission denied')",
    "_pyjs_open._fs = Refuse()",
    `print(repr(open(${p}).read()))`,
    "_pyjs_open._fs = _fs",
  ].join("\n");
  assert.equal(execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim(), "''");
  assert.equal(fs.readFileSync(path.join(d, "p"), "utf8"), "dropped");
});

// (what a run leaves on disk, each case in its own directory: the files listed as path, size and a SHA-256 prefix,
// test/file_dropped_end_cases.py; the .out is that list from CPython 3.14.10's run)
const END_CASES = join(ROOT, "test/file_dropped_end_cases.py");
const END_OUT = join(ROOT, "test/file_dropped_end_cases.out");
function endState(cmd: string, args: string[]): string {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), crypto = require("node:crypto");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-end-"));
  execFileSync(cmd, [...args, END_CASES, d], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else {
        const b = fs.readFileSync(p);
        out.push(`${path.relative(d, p)} ${b.length} ${crypto.createHash("sha256").update(b).digest("hex").slice(0, 16)}`);
      }
    }
  };
  walk(d);
  fs.rmSync(d, { recursive: true });
  return out.sort().join("\n") + "\n";
}

test("what a run leaves on disk is CPython 3.14.10's, for every review witness", () => {
  assert.equal(endState(process.execPath, [CLI]), readFileSync(END_OUT, "utf8"));
});

test("file_dropped_end_cases.out is what CPython 3.14.10 leaves", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(endState("python3", ["-I"]), readFileSync(END_OUT, "utf8"));
});

// (a write that crosses CPython 3.14's 128 KiB buffer writes what was held, and holds itself: a held writer's close
// after a truncating reopen writes only that, at its position, leaving a hole. CPython 3.14.10 on a file system with
// blocks of at most 128 KiB: 140000 bytes, 100000 of them zero, 40000 "B"; not an oracle row, as CPython's buffer
// grows with larger blocks)
test("a held writer's close writes only what CPython's buffer still holds, at its position", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-cross-"));
  const p = JSON.stringify(path.join(d, "p"));
  const src = `h = open(${p}, "w"); h.write("A" * 100000); open(${p}).close(); h.write("B" * 40000); open(${p}, "w").close(); h.close()`;
  execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" });
  const b = fs.readFileSync(path.join(d, "p"));
  assert.deepEqual([b.length, b.subarray(0, 100000).every((x: number) => x === 0), b.subarray(100000).toString()], [140000, true, "B".repeat(40000)]);
});

// (Codex check at f38fac39: os.replace and os.unlink act on the directory entry, so a symlink named there is the link,
// not the file it points to; the links are made here, os.symlink being absent. CPython 3.14.10: data 'KEEP', link a
// file 'NEW'; then 'AB')
test("os.replace onto a symlink and os.unlink of one act on the link, not its target", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-sym-"));
  fs.writeFileSync(path.join(d, "data"), "KEEP");
  fs.symlinkSync("data", path.join(d, "link"));
  fs.writeFileSync(path.join(d, "d2"), "");
  fs.symlinkSync("d2", path.join(d, "l2"));
  const q = (n: string) => JSON.stringify(path.join(d, n));
  const src = [
    `import os`,
    `h = open(${q("tmp")}, "w"); h.write("NEW"); os.replace(${q("tmp")}, ${q("link")}); h.close()`,
    `h = open(${q("d2")}, "w"); h.write("A"); os.unlink(${q("l2")}); h.write("B"); h.close()`,
  ].join("\n");
  execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" });
  const read = (n: string) => fs.readFileSync(path.join(d, n), "utf8");
  assert.deepEqual([read("data"), fs.lstatSync(path.join(d, "link")).isSymbolicLink(), read("link"), read("d2")], ["KEEP", false, "NEW", "AB"]);
});

// (CPython's buffer counts encoded bytes: 70000 "é" are 140000 bytes, above its 128 KiB, so the write went through and
// a later writer's data stays. CPython 3.14.10 on a file system with blocks of at most 128 KiB: "new"; not an oracle
// row, as CPython's buffer grows with larger blocks)
test("the buffer model counts a text write's encoded bytes", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-utf8-"));
  const p = JSON.stringify(path.join(d, "p"));
  const src = `h = open(${p}, "w"); h.write("\\u00e9" * 70000); open(${p}).close()\nwith open(${p}, "w") as g: g.write("new")\nh.close()`;
  execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" });
  assert.equal(fs.readFileSync(path.join(d, "p"), "utf8"), "new");
});

// (TESTS check at b6437c89: a writer opened through a symlink writes the file it opened, the link's target, whatever
// happens to the link after: removed and made again, replaced, unlinked, renamed. CPython 3.14.10's results, each in its
// own directory; the links are made here, os.symlink being absent)
test("a writer opened through a symlink keeps writing its target after the link changes", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const cases: [string, Record<string, string>][] = [
    [`h=open("link","w"); h.write("A"); os.remove("link"); open("link","w").write("MINE"); h.write("B"); h.close()`, { link: "MINE", target: "AB" }],
    [`h=open("link","w"); h.write("via link"); open("q","w").write("NEW"); os.replace("q","link"); h.write(" more"); h.close()`, { link: "NEW", target: "via link more" }],
    [`h=open("link","w"); h.write("via link"); os.unlink("link"); h.write(" more"); h.close()`, { target: "via link more" }],
    [`h=open("link","w"); h.write("A"); os.rename("link","l2"); h.write("B"); h.close()`, { "l2@": "AB", target: "AB" }],
    [`h=open("link","w"); h.write("x"*200000); os.unlink("link"); h.write("END"); h.close()`, { target: "x".repeat(200000) + "END" }],
    // (Codex check at b6437c89)
    [`h=open("link","w"); h.write("OLD"); open("tmp","w").write("NEW"); os.replace("tmp","link"); h.close()`, { link: "NEW", target: "OLD" }],
    [`h=open("link","w"); h.write("A"); os.rename("link","moved"); open("link","w").write("NEW"); h.write("B"); h.close()`, { link: "NEW", "moved@": "AB", target: "AB" }],
  ];
  for (const [src, want] of cases) {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-via-link-"));
    fs.writeFileSync(path.join(d, "target"), "");
    fs.symlinkSync("target", path.join(d, "link"));
    execFileSync(process.execPath, [CLI, "-c", `import os; os.chdir(${JSON.stringify(d)})\n${src}`], { encoding: "utf8" });
    const got: Record<string, string> = {};
    for (const n of fs.readdirSync(d).sort()) got[n + (fs.lstatSync(path.join(d, n)).isSymbolicLink() ? "@" : "")] = fs.readFileSync(path.join(d, n), "utf8");
    assert.deepEqual(got, want, src);
  }
});
