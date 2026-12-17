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

// (ENGINE check at fbf3c131: a writer holding text its encoding can't hold is not shown, so a reader's open() never
// raises for it; its own close() raises, as on master. Not an oracle row: CPython raises at the write itself)
test("a writer whose text its encoding can't hold is not shown; its close raises", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-enc-"));
  const p = JSON.stringify(path.join(d, "p"));
  const src = [
    `w = open(${p}, "w", encoding="ascii"); w.write("\\u00e9")`,
    `print(repr(open(${p}).read()))`,
    "try:",
    "    w.close()",
    "except UnicodeEncodeError as e:",
    "    print(type(e).__name__)",
  ].join("\n");
  assert.equal(execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim(), "''\nUnicodeEncodeError");
});

// (TESTS check at afcb0bc3: a writer shows only while its file holds what it left there, and only while the file is
// still at its name. These two give master's result, not CPython's (a dropped writer is written when it is dropped
// there): the checks keep a read from writing over an appender's data, or from making a renamed file's old name again)
test("a read never writes over newer data, nor makes a renamed file's name again", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const run = (src: string): [string, string[]] => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-checks-"));
    const out = execFileSync(process.execPath, [CLI, "-c", `import os; os.chdir(${JSON.stringify(d)})\n${src}`], { encoding: "utf8" }).trim();
    return [out, fs.readdirSync(d).sort()];
  };
  // (still-holds: CPython 'oldZ'; master 'Z'; without the check 'old', the appended Z written over)
  assert.deepEqual(run(`a = open("p", "w"); a.write("old"); a = None\ng = open("p", "a"); g.write("Z"); g.close()\nprint(repr(open("p").read()))`), ["'Z'", ["p"]]);
  // (still-at-name: CPython "'AAA' False"; master "'' False"; without the check the read makes p again)
  assert.deepEqual(run(`a = open("p", "w"); a.write("AAA"); a = None\nos.rename("p", "q")\nprint(repr(open("q").read()), os.path.exists("p"))`), ["'' False", ["p", "q"]]);
});

// (a seed of the TESTS generator: a text handle's read-ahead bookkeeping (lib/_pyjs_open.py _read_ahead) decoded the
// file's bytes from offset 0 for every 8 KiB chunk, and encoded a written buffer whole for every readline(): reading a
// file line by line was quadratic, 200,000 lines over two minutes where master takes 0.25 s. Pinned as work, not time:
// the bytes _chars, _piece (the counter's decoding) and _enc go over in a 1 MiB file read line by line (from disk:
// twice, with a seek(0) between, as counting the lines first does; 50 seeks each with a readline, read-only and r+;
// and seeks back to 400 saved tell()s across the file, falling and in random order, each step searched from the
// index's nearest point; and 200 rounds of a seek, a read, a write and a seek and readline, in r+ and w+, where a
// written buffer's steps are counted at 4 bytes a character as _BufIndex re-encodes them) stay within a few times its
// size, plus a constant per seek)
test("a text handle read line by line goes over its bytes a bounded number of times", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-work-"));
  const src = [
    `import os; os.chdir(${JSON.stringify(d)})`,
    "import _pyjs_open as M",
    "W = [0]",
    "_c, _e, _p = M.TextFile._chars, M._enc, M.TextFile._piece",
    "def chars(self, src, b):",
    "    W[0] += min(b, len(src)); return _c(self, src, b)",
    "def piece(self, data, enc, final):",
    "    W[0] += len(data); return _p(self, data, enc, final)",
    "M.TextFile._piece = piece",
    "def enc(f, data):",
    "    W[0] += len(data); return _e(f, data)",
    "M.TextFile._chars = chars",
    "M._enc = enc",
    "N = 1 << 20",
    "body = ''.join('row %06d\\r\\n' % i for i in range(N // 12))",
    "res = []",
    "for e in ('utf-8', 'utf-16', 'utf-8-sig'):",
    "    W[0] = 0",
    "    f = open('b', 'w+', encoding=e); f.write(body); f.seek(0); n = sum(1 for _ in f); f.close()",
    "    res.append(('buffer', e, n, W[0] <= 8 * N))",
    "    with open('d', 'w', encoding=e, newline='') as w: w.write(body)",
    "    W[0] = 0",
    "    f = open('d', 'r+', encoding=e); n = sum(1 for _ in f); f.seek(0); n += sum(1 for _ in f); f.close()",
    "    res.append(('disk', e, n, W[0] <= 8 * N))",
    "W[0] = 0",
    "h = open('q', 'a+'); h.write('\\r' * N); h.seek(0); h.readline(); h.close()",
    "res.append(('a+ readline', W[0] <= 4 * N))",
    "for m in ('r', 'r+'):",
    "    W[0] = 0",
    "    f = open('d', m, encoding='utf-8')",
    "    for i in range(50): f.seek((i * 7919) % (N // 2)); f.readline()",
    "    f.close()",
    "    res.append(('seek+readline ' + m, W[0] <= 4 * N))",
    "import random",
    "for order in ('falling', 'random'):",
    "    f = open('d', 'r+', encoding='utf-8')",
    "    tells = []",
    "    for i in range(N // 12):",
    "        if i % 218 == 0: tells.append(f.tell())",
    "        f.readline()",
    "    tells.reverse() if order == 'falling' else random.Random(5).shuffle(tells)",
    "    W[0] = 0",
    "    for x in tells: f.seek(x); f.readline()",
    "    f.close()",
    "    res.append(('seek+readline ' + order, W[0] <= 4 * N + 32768 * len(tells)))",
    "_r = M._BufIndex.refresh",
    "def refresh(self, f, text):",
    "    if self.text is not text:",
    "        W[0] += 4 * M._IDX_STEP * (len(self.dirty) + max(0, -(-len(text) // M._IDX_STEP) - len(self.B)))",
    "    return _r(self, f, text)",
    "M._BufIndex.refresh = refresh",
    "for m in ('r+', 'w+'):",
    "    if m == 'w+':",
    "        f = open('b', 'w+', encoding='utf-8'); f.write(body); f.seek(0)",
    "    else:",
    "        f = open('d', 'r+', encoding='utf-8')",
    "    tells = []",
    "    for i in range(N // 12):",
    "        if i % 218 == 0: tells.append(f.tell())",
    "        f.readline()",
    "    rr = random.Random(7)",
    "    f.seek(tells[3]); f.write('xy')",
    "    W[0] = 0",
    "    for i in range(200):",
    "        f.seek(rr.choice(tells)); f.read(40); f.write('xy'); f.seek(rr.choice(tells)); f.readline()",
    "    f.close()",
    "    res.append(('write between reads ' + m, W[0] <= 4 * N + 32768 * 200))",
    "print(res)",
  ].join("\n");
  const rows = ["utf-8", "utf-16", "utf-8-sig"].flatMap((e) => [`('buffer', '${e}', 87381, True)`, `('disk', '${e}', 174762, True)`]);
  assert.equal(execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim(), `[${rows.join(", ")}, ('a+ readline', True), ('seek+readline r', True), ('seek+readline r+', True), ('seek+readline falling', True), ('seek+readline random', True), ('write between reads r+', True), ('write between reads w+', True)]`);
});

// (not oracle rows: design/python-deviations.md, "Text-file positions are characters". A text truncate(size) takes a
// position in the text's characters, as tell() gives them, as on master; a size counted in bytes past non-ASCII text
// cuts at that many characters. CPython: b'caf\xc3\xa9\n' and 21 bytes (seed 6934). These pin master's results, so a change to
// the units is a deliberate one)
test("a text truncate(size) counts characters, as on master (a documented divergence)", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dropped-units-"));
  const src = [
    `import os; os.chdir(${JSON.stringify(d)})`,
    "with open('draft', 'w', encoding='utf-8') as t: t.write('caf\\u00e9\\n')",
    "size = os.path.getsize('draft')",
    "with open('draft', 'r+', encoding='utf-8') as t:",
    "    t.seek(0, 2); t.write('extra\\n'); t.truncate(size)",
    "print(open('draft', 'rb').read())",
    "open('sc', 'wb').write(('\\u00e9' * 50).encode())",
    "h = open('sc', 'r+', encoding='utf-8'); h.truncate(20); h.seek(0, 2); h.write('Z'); h.close()",
    "print(len(open('sc', 'rb').read()))",
  ].join("\n");
  assert.equal(execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim(), "b'caf\\xc3\\xa9\\ne'\n41");
});
