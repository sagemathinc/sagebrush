import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// sage_plot3d's page writing in Sagebrush's own runtime, end to end: a big 3D
// scene in Jupyter is a fresh page written by jupyter_bundle through
// _write_page and _temp_for, a path otherwise reached only by the release's
// test/jupyter_kernel.py (the v0.6.5 release failed on it: `import threading`,
// then `import socket`, then `f.fileno()`, none of which Sagebrush has, and the
// temporary's directories left beside the page).
const cli = join(__dirname, "..", "src", "cli.js");
const py = (code: string, cwd: string) => execFileSync(process.execPath, [cli, "-c", code], { encoding: "utf8", cwd });

test("a big scene's fresh page: written whole by jupyter_bundle, and .sagebrush holds only it", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plot3d-"));
  try {
    // (the hardening review's probe: Jupyter on, an empty working directory, a scene just past the inline bound)
    const out = py(
      [
        "import builtins, os, sage_plot3d as p3",
        "builtins.__sagebrush_jupyter__ = True",
        "b = p3.jupyter_bundle('x' * (p3.JUPYTER_INLINE + 1), '<svg/>', 'scene', lambda: '<html>ok</html>')",
        "print(sorted(b), '.sagebrush/plot3d-v2-' in b['text/html'])",
        "print(sorted(os.listdir('.sagebrush')))",
      ].join("\n"),
      dir,
    );
    const names = readdirSync(join(dir, ".sagebrush"));
    assert.equal(names.length, 1, names.join(" "));
    assert.match(names[0], /^plot3d-v2-[0-9a-f]{8}-[0-9a-f]+\.html$/);
    assert.equal(out, `['text/html', 'text/plain'] True\n['${names[0]}']\n`);
    assert.equal(readFileSync(join(dir, ".sagebrush", names[0]), "utf8"), "<html>ok</html>");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the same scene at another figure size gets its own page, never the first size's", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plot3d-size-"));
  try {
    // (the same line at the default size, then at figsize=(7, 5), each past the inline bound: each page's fallback
    // picture its own size's)
    const out = py(
      [
        "import builtins, re, sage_plot3d as p3",
        "from sage_plot3d import line3d",
        "builtins.__sagebrush_jupyter__ = True",
        "p3.JUPYTER_INLINE = 100",
        "for kw in ({}, {'figsize': (7, 5)}):",
        "    b = line3d([(0, 0, 0), (1, 1, 1)], **kw)._repr_mimebundle_()",
        "    path = re.search(r'\\.sagebrush/plot3d-v2-[0-9a-f-]+\\.html', b['text/html']).group(0)",
        "    print(path, re.search(r'viewBox=\"([^\"]+)\"', open(path).read()).group(1))",
      ].join("\n"),
      dir,
    );
    const lines = out.trim().split("\n").map((l) => l.split(" "));
    assert.equal(lines.length, 2, out);
    assert.notEqual(lines[0][0], lines[1][0], out);
    assert.deepEqual(lines.map((l) => l.slice(1).join(" ")), ["0 0 560 460", "0 0 700 500"], out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a page's key: options the base rendered never raise, and sizes that differ never share a page", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plot3d-key-"));
  try {
    const out = py(
      [
        "import builtins, re, sage_plot3d as p3",
        "from sage_plot3d import line3d",
        "builtins.__sagebrush_jupyter__ = True",
        "p3.JUPYTER_INLINE = 100",
        "def page(g):",
        "    b = g._repr_mimebundle_()",
        "    path = re.search(r'\\.sagebrush/plot3d-v2-[0-9a-f-]+\\.html', b['text/html']).group(0)",
        "    return path, re.search(r'viewBox=\"([^\"]+)\"', open(path).read()).group(1)",
        "pts = [(0, 0, 0), (1, 1, 1)]",
        // (axis labels with mixed dict keys, and a self-referential list: a bundle, as the base gave)
        "a = []; a.append(a)",
        "print(page(line3d(pts, axes_labels=[{0: 'X', 'k': 'V'}, 'y', 'z']))[1])",
        "print(page(line3d(pts, axes_labels=[a, 'y', 'z']))[1])",
        // (two sizes whose old 32-bit checksums collided)
        "p, q = page(line3d(pts, figsize=(8.144, 10.034))), page(line3d(pts, figsize=(9.128, 6.578)))",
        "print(p[0] != q[0], p[1], q[1])",
        // (a size held in a buffer that changes between two displays of one figure)
        "buf = bytearray([7, 5]); g = line3d(pts, figsize=memoryview(buf))",
        "p = page(g); buf[:] = bytes([8, 6]); q = page(g)",
        "print(p[0] != q[0], p[1], q[1])",
        // (an iterator as an axis label: displayed, and still whole after)
        "label = iter(range(4)); page(line3d(pts, figsize=(7, 5), axes_labels=[label, 'y', 'z']))",
        "print(list(label))",
        // (a size held in a 0-d NumPy array, changed past what its repr shows)
        "import numpy as np",
        "width = np.array(7.0000499999); g = line3d(pts, figsize=(width, 5))",
        "p = page(g); width[...] = 7.0000500001; q = page(g)",
        "print(p[0] != q[0])",
      ].join("\n"),
      dir,
    );
    assert.deepEqual(out.trim().split("\n"), [
      "0 0 560 460",
      "0 0 560 460",
      "True 0 0 814.4 1003.4 0 0 912.8 657.8",
      "True 0 0 700 500 0 0 800 600",
      "[0, 1, 2, 3]",
      "True",
    ], out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a mesh's edge color, read only by the picture, keys its page: red then blue never share one", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plot3d-edge-"));
  try {
    // (the scene JSON has no edge_color, so the same mesh in red then blue once got the red page)
    const out = py(
      [
        "import builtins, re, sage_plot3d as p3",
        "builtins.__sagebrush_jupyter__ = True",
        "p3.JUPYTER_INLINE = 100",
        "for c in ('red', 'blue', 'red'):",
        "    g = p3.Graphics3d([p3.Mesh([(0, 0, 0), (1, 0, 0), (0, 1, 1)], [(0, 1, 2)], color='gray', edge_color=c)])",
        "    b = g._repr_mimebundle_()",
        "    path = re.search(r'\\.sagebrush/plot3d-v2-[0-9a-f-]+\\.html', b['text/html']).group(0)",
        "    page = open(path).read()",
        "    print(path, 'stroke=\"#f00\"' in page, 'stroke=\"#00f\"' in page)",
      ].join("\n"),
      dir,
    );
    const lines = out.trim().split("\n").map((l) => l.split(" "));
    assert.equal(lines.length, 3, out);
    assert.notEqual(lines[0][0], lines[1][0], out);
    assert.equal(lines[0][0], lines[2][0], out);
    assert.deepEqual(lines.map((l) => l.slice(1).join(" ")), ["True False", "False True", "True False"], out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every primitive's SVG-only option keys the page, past 4,096 of them: an edge color and a hidden line", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plot3d-edge-many-"));
  try {
    // (4,097 red-edged meshes and a line; then the last mesh's edge blue; then the line left out of the picture)
    const out = py(
      [
        "import builtins, re, sage_plot3d as p3",
        "builtins.__sagebrush_jupyter__ = True",
        "tri = lambda k, c: p3.Mesh([(k, 0, 0), (k + 1, 0, 0), (k, 1, 1)], [(0, 1, 2)], color='gray', edge_color=c)",
        "ms = [tri(k, 'red') for k in range(4097)]",
        "line = p3.Lines([(0, 0, 0), (1, 1, 1)], color='lime')",
        "for case in ('red', 'blue', 'hidden'):",
        "    if case == 'blue':",
        "        ms[-1] = tri(4096, 'blue')",
        "    if case == 'hidden':",
        "        line = p3.Lines([(0, 0, 0), (1, 1, 1)], color='lime', svg=False)",
        "    b = p3.Graphics3d(ms + [line])._repr_mimebundle_()",
        "    path = re.search(r'\\.sagebrush/plot3d-v2-[0-9a-f-]+\\.html', b['text/html']).group(0)",
        "    page = open(path).read()",
        "    print(path, page.count('stroke=\"#f00\"'), page.count('stroke=\"#00f\"'), 'stroke=\"#00ff00\"' in page)",
      ].join("\n"),
      dir,
    );
    const lines = out.trim().split("\n").map((l) => l.split(" "));
    assert.equal(lines.length, 3, out);
    assert.equal(new Set(lines.map((l) => l[0])).size, 3, out);
    assert.deepEqual(lines.map((l) => l.slice(1).join(" ")), ["4097 0 True", "4096 1 True", "4096 1 False"], out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an edge color object keys the page by the color it gives now: its rgb() changed, a page of its own", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plot3d-edge-obj-"));
  try {
    const out = py(
      [
        "import builtins, re, sage_plot3d as p3",
        "builtins.__sagebrush_jupyter__ = True",
        "p3.JUPYTER_INLINE = 100",
        "class C:",
        "    def __init__(self): self.c = (1, 0, 0)",
        "    def rgb(self): return self.c",
        "c = C()",
        "g = p3.Graphics3d([p3.Mesh([(0, 0, 0), (1, 0, 0), (0, 1, 1)], [(0, 1, 2)], color='gray', edge_color=c)])",
        "for rgb in ((1, 0, 0), (0, 0, 1)):",
        "    c.c = rgb",
        "    b = g._repr_mimebundle_()",
        "    path = re.search(r'\\.sagebrush/plot3d-v2-[0-9a-f-]+\\.html', b['text/html']).group(0)",
        "    page = open(path).read()",
        "    print(path, 'stroke=\"#f00\"' in page, 'stroke=\"#00f\"' in page)",
      ].join("\n"),
      dir,
    );
    const lines = out.trim().split("\n").map((l) => l.split(" "));
    assert.equal(lines.length, 2, out);
    assert.notEqual(lines[0][0], lines[1][0], out);
    assert.deepEqual(lines.map((l) => l.slice(1).join(" ")), ["True False", "False True"], out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an edge color read once per display: a color that changes at each read keys and draws the same color", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plot3d-edge-stream-"));
  try {
    // (rgb() gives red, then blue, then red, ...: the page keyed by one read and drawn by another once served a blue
    // picture for a constant red mesh shown after it)
    const out = py(
      [
        "import builtins, re, sage_plot3d as p3",
        "builtins.__sagebrush_jupyter__ = True",
        "class Stream:",
        "    n = 0",
        "    def rgb(self):",
        "        self.n += 1",
        "        return (1, 0, 0) if self.n % 2 else (0, 0, 1)",
        "tri = lambda c: p3.Graphics3d([p3.Mesh([(0, 0, 0), (1, 0, 0), (0, 1, 1)], [(0, 1, 2)], color='gray', edge_color=c)])",
        "print('inline', 'stroke=\"#f00\"' in tri(Stream())._repr_mimebundle_()['image/svg+xml'])",
        "p3.JUPYTER_INLINE = 100",
        "for c in (Stream(), 'red'):",
        "    b = tri(c)._repr_mimebundle_()",
        "    path = re.search(r'\\.sagebrush/plot3d-v2-[0-9a-f-]+\\.html', b['text/html']).group(0)",
        "    page = open(path).read()",
        "    print(path, 'stroke=\"#f00\"' in page, 'stroke=\"#00f\"' in page)",
      ].join("\n"),
      dir,
    );
    const lines = out.trim().split("\n").map((l) => l.split(" "));
    assert.equal(lines.length, 3, out);
    assert.deepEqual(lines[0], ["inline", "True"], out);
    assert.equal(lines[1][0], lines[2][0], out);
    assert.deepEqual(lines.slice(1).map((l) => l.slice(1).join(" ")), ["True False", "True False"], out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("_temp_for names a new temporary each time, by host, process, thread and 64 random bits; _write_page leaves no temporary", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plot3d-"));
  try {
    const out = py(
      [
        "import os, sage_plot3d as p3",
        "t = p3._temp_for('d')",
        "host = os.path.basename(os.path.dirname(t))",
        "import re",
        "print(os.path.dirname(os.path.dirname(t)) == os.path.join('d', '.plot3d-tmp'), re.fullmatch('%d-1-[0-9a-f]{16}' % os.getpid(), os.path.basename(t)) is not None and t != p3._temp_for('d'), host == p3._host() == os.uname().nodename.replace('/', '_'))",
        "os.makedirs('d')",
        "p3._write_page(os.path.join('d', 'a.html'), 'one')",
        "p3._write_page(os.path.join('d', 'a.html'), 'two')",
        "print(open(os.path.join('d', 'a.html')).read(), sorted(os.listdir('d')))",
      ].join("\n"),
      dir,
    );
    assert.equal(out, "True True True\ntwo ['a.html']\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("_write_page's guards: another writer's removal is retried, never swallowed; only a missing descriptor skips the fsync", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plot3d-"));
  try {
    const out = py(
      [
        "import builtins, os, sage_plot3d as p3",
        "os.makedirs('d')",
        "real_makedirs = os.makedirs",
        // (another writer removes the empty directory just after this one makes it: once, then every time)
        "def racing(times):",
        "    left = [times]",
        "    def makedirs(path, *a, **k):",
        "        real_makedirs(path, *a, **k)",
        "        if left[0] > 0:",
        "            left[0] -= 1",
        "            os.rmdir(path)",
        "    return makedirs",
        "os.makedirs = racing(1)",
        "p3._write_page(os.path.join('d', 'a.html'), 'raced')",
        "print(open(os.path.join('d', 'a.html')).read(), sorted(os.listdir('d')))",
        "os.makedirs = racing(100)",
        "try:",
        "    p3._write_page(os.path.join('d', 'b.html'), 'never')",
        "    print('no error')",
        "except FileNotFoundError:",
        "    print('FileNotFoundError', os.path.exists(os.path.join('d', 'b.html')))",
        "os.makedirs = real_makedirs",
        // (a file whose descriptor fails another way, EBADF (9; Sagebrush has no errno module): that error is
        // raised, the temporary removed)
        "real_open = builtins.open",
        "class NoFd:",
        "    def __init__(self, f): self.f = f",
        "    def write(self, s): return self.f.write(s)",
        "    def flush(self): return self.f.flush()",
        "    def close(self): return self.f.close()",
        "    def fileno(self): raise OSError(9, 'bad descriptor')",
        "builtins.open = lambda *a, **k: NoFd(real_open(*a, **k))",
        "try:",
        "    p3._write_page(os.path.join('d', 'c.html'), 'x')",
        "    print('no error')",
        "except OSError as e:",
        "    print(type(e).__name__, e.errno == 9, os.path.exists(os.path.join('d', 'c.html')))",
        "finally:",
        "    builtins.open = real_open",
        "print(sorted(os.listdir('d')), os.listdir(os.path.join('d', '.plot3d-tmp', p3._host())) if os.path.isdir(os.path.join('d', '.plot3d-tmp', p3._host())) else [])",
      ].join("\n"),
      dir,
    );
    assert.equal(out, "raced ['a.html']\nFileNotFoundError False\nOSError True False\n['.plot3d-tmp', 'a.html'] []\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (the correctness review's PLOT694-WRITER-1: Sagebrush's Node workers share one pid, and _thread.get_ident() is always 1, so two
// writers in one folder differ in nothing but their random part.  Their schedule, deterministic: writer A is paused
// right after its open, writer B writes its page whole and renames it, then A goes on.  Both pages must be whole and
// each its own, with the draws distinct, and with B's first draw A's own (the exclusive open then draws again))
test("two writers of one pid and thread, overlapping: both pages whole, neither cross-written", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plot3d-"));
  try {
    const out = py(
      [
        "import builtins, os, sage_plot3d as p3",
        "os.makedirs('d')",
        "real_open, real_urandom = builtins.open, os.urandom",
        "def overlap(draws):",
        "    seq = list(draws)",
        "    os.urandom = lambda n: seq.pop(0) if seq else real_urandom(n)",
        "    paused = [True]",
        "    def opening(*a, **k):",
        "        f = real_open(*a, **k)",
        "        if paused[0] and a and '.plot3d-tmp' in str(a[0]):",
        "            paused[0] = False",
        "            p3._write_page(os.path.join('d', 'B.html'), 'BBBB')",  // (B, whole, while A holds its open temporary)
        "        return f",
        "    builtins.open = opening",
        "    try:",
        "        p3._write_page(os.path.join('d', 'A.html'), 'AAAA')",
        "    finally:",
        "        builtins.open, os.urandom = real_open, real_urandom",
        "    pages = [open(os.path.join('d', n)).read() for n in ('A.html', 'B.html')]",
        "    os.unlink(os.path.join('d', 'A.html')); os.unlink(os.path.join('d', 'B.html'))",
        "    return pages, sorted(os.listdir('d'))",
        "print(overlap([b'\\x11' * 8, b'\\x22' * 8]))",
        "print(overlap([b'\\x33' * 8, b'\\x33' * 8, b'\\x44' * 8]))",
      ].join("\n"),
      dir,
    );
    assert.equal(out, "(['AAAA', 'BBBB'], [])\n(['AAAA', 'BBBB'], [])\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an interrupt in the middle of a write: no page, and the write's own temporary removed", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plot3d-"));
  try {
    const out = py(
      [
        "import builtins, os, sage_plot3d as p3",
        "os.makedirs('d')",
        "real_open = builtins.open",
        "class Stopped:",
        "    def __init__(self, f): self.f = f",
        "    def write(self, s): raise KeyboardInterrupt",
        "    def close(self): return self.f.close()",
        "builtins.open = lambda *a, **k: Stopped(real_open(*a, **k))",
        "try:",
        "    p3._write_page(os.path.join('d', 'a.html'), 'x')",
        "    print('no interrupt')",
        "except KeyboardInterrupt:",
        "    print('KeyboardInterrupt')",
        "finally:",
        "    builtins.open = real_open",
        "h = os.path.join('d', '.plot3d-tmp', p3._host())",
        "print(os.path.exists(os.path.join('d', 'a.html')), os.listdir(h) if os.path.isdir(h) else [])",
      ].join("\n"),
      dir,
    );
    assert.equal(out, "KeyboardInterrupt\nFalse []\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (the correctness review's PLOT694-OWNERSHIP-2: once the page is published, the temporary's name is free and another writer may take
// it; an interrupt in the directory cleanup after that must not remove that writer's file)
test("after the rename, an interrupt in the cleanup removes nothing of another writer's", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plot3d-"));
  try {
    const out = py(
      [
        "import os, sage_plot3d as p3",
        "os.makedirs('d')",
        "real_replace, real_rmdir = os.replace, os.rmdir",
        "seen = []",
        "def replace(a, b):",
        "    seen.append(a)",
        "    return real_replace(a, b)",
        "def rmdir(d):",
        // (another writer takes the vacated name, exclusively, then the cleanup is interrupted)
        "    with open(seen[0], 'x') as other:",
        "        other.write('OTHER')",
        "    raise KeyboardInterrupt",
        "os.replace, os.rmdir = replace, rmdir",
        "try:",
        "    p3._write_page(os.path.join('d', 'a.html'), 'PAGE')",
        "    print('no interrupt')",
        "except KeyboardInterrupt:",
        "    print('KeyboardInterrupt')",
        "finally:",
        "    os.replace, os.rmdir = real_replace, real_rmdir",
        "print(open(os.path.join('d', 'a.html')).read(), open(seen[0]).read())",
      ].join("\n"),
      dir,
    );
    assert.equal(out, "KeyboardInterrupt\nPAGE OTHER\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
