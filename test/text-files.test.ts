import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Files open for writing (lib/_pyjs_open.py over lib/_io_text.py's TextIOWrapper): positions and sizes in bytes, a write
// that changes only what it covers, appenders that read their file, renames under an open file, buffering, codecs.open;
// and in-place bytearray and list slices. test/text_file_cases.py; the .out is CPython 3.14.10's.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/text_file_cases.py");
const OUT = join(ROOT, "test/text_file_cases.out");

test("files open for writing are CPython 3.14.10's", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

test("text_file_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

// (pinned as work, not time: the bytes written to the file system, and the bytes decoded)
test("a flush writes what changed, and telling after each line decodes the file a bounded number of times", () => {
  const src = [
    "import os, tempfile; os.chdir(tempfile.mkdtemp())",
    "import _fs, _io_text, _pyjs_open as M",
    "W = [0]",
    "class F:",
    "    def __getattr__(self, k): return getattr(_fs, k)",
    "    def hwrite(self, h, d): W[0] += len(d); return _fs.hwrite(h, d)",
    "M._fs = F()",
    "for m in ('w', 'a', 'r+', 'wb'):",
    "    W[0] = n = 0",
    "    with open('p', m) as f:",
    "        for i in range(2000): x = 'line %d\\n' % i; n += f.write(x.encode() if m == 'wb' else x); f.flush()",
    "    print(m, W[0] == n)",
    "D = _io_text._Utf8Decoder; old = D._buffer_decode; R = [0]",
    "def count(self, b, e, f): R[0] += len(b); return old(self, b, e, f)",
    "D._buffer_decode = count",
    "with open('q', 'wb') as f: f.write(b''.join(b'row \\xc3\\xa9 %d %s\\r\\n' % (i, b'\\xff' if i % 9 == 0 else b'') for i in range(20000)))",
    "size = os.path.getsize('q')",
    "for m in ('r', 'r+'):",
    "    R[0] = n = 0",
    "    with open('q', m, encoding='utf-8', errors='replace') as f:",
    "        while f.readline(): n += 1; last = f.tell()",
    "    print(m, n, last == size, R[0] < 6 * size)",
  ].join("\n");
  assert.equal(execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim(), "w True\na True\nr+ True\nwb True\nr 20000 True True\nr+ 20000 True True");
});

// (the links are made here: the os module has no link or symlink)
test("an open file is the file, not its path: a folder reached through a symbolic link and renamed, a hard link's other name, names that are no UTF-8", () => {
  const src = [
    "import os",
    "f = open('ln/x', 'w'); f.write('1'); f.flush(); os.rename('dd', 'ee'); f.write('2'); f.close(); print(open('ee/x').read())",
    "f = open('h1', 'w'); f.write('1'); os.remove('h1'); f.close(); print(open('h2').read(), os.path.exists('h1'))",
    "f = open('k1', 'w'); f.write('ab'); f = None; g = open('k2', 'a'); g.write('c'); g.close(); print(open('k1').read())",
    "open(b'n\\xff', 'wb').write(b'1'); f = open('n\\ufffd', 'wb'); f.write(b'2'); f.close(); print(open(b'n\\xff', 'rb').read(), open('n\\ufffd', 'rb').read())",
  ].join("\n");
  const run = (cmd: string, args: string[]) => {
    const d = mkdtempSync(join(tmpdir(), "text-files-"));
    try {
      mkdirSync(join(d, "dd"));
      symlinkSync("dd", join(d, "ln"));
      for (const n of ["h", "k"]) {
        writeFileSync(join(d, `${n}1`), "");
        linkSync(join(d, `${n}1`), join(d, `${n}2`));
      }
      return execFileSync(cmd, [...args, src], { encoding: "utf8", cwd: d, stdio: ["ignore", "pipe", "ignore"] });
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  };
  // (CPython 3.14.10's lines)
  assert.equal(run(process.execPath, [CLI, "-c"]), "12\n1 False\nabc\nb'1' b'2'\n");
});

// (a notebook, as its event loop turns between cells; the collection is asked for by a file's name)
test("a file that is collected unclosed closes the descriptor it was given only if it owns it and nobody has closed it since", () => {
  const d = mkdtempSync(join(tmpdir(), "text-files-"));
  try {
    mkdirSync(join(d, "collect-now"));
    writeFileSync(join(d, "gc.cjs"), "const fs = require('fs'), was = fs.readdirSync; fs.readdirSync = (p, ...a) => { if (String(p).endsWith('collect-now')) gc(); return was(p, ...a); };");
    const cells = [
      "import os\ndef on(name, **kw):\n    fd = os.open(name, os.O_RDWR | os.O_CREAT)\n    f = open(fd, 'w', **kw); f.write('q'); f.flush()\n    return fd",
      "kept = on('a', closefd=False)\nowned = on('b')\ngiven = on('c')\nos.close(given)\nreused = os.open('d', os.O_RDWR | os.O_CREAT)\nx = 0",
      ...Array.from({ length: 6 }, () => "x = x + 1; os.listdir('collect-now')"),
      "print(reused == given, os.write(kept, b'k'), os.write(reused, b'r'), x)\ntry: os.fstat(owned)\nexcept OSError as e: print('closed', e.errno)\nos.close(kept); os.close(reused); print(open('a').read(), open('d').read())",
    ];
    writeFileSync(join(d, "n.ipynb"), JSON.stringify({ cells: cells.map((source, i) => ({ cell_type: "code", id: `c${i}`, metadata: {}, execution_count: null, outputs: [], source })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 }));
    const out = execFileSync(process.execPath, ["--expose-gc", "--require", join(d, "gc.cjs"), CLI, "notebook", "run", "n.ipynb", "--json"], { encoding: "utf8", cwd: d });
    assert.equal(JSON.parse(out).cells.find((c: any) => c.id === "c8").stdout, "True 1 1 6\nclosed 9\nqk r\n");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
