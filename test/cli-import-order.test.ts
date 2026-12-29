import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { startKernel } from "./kernel-harness";

// A folder whose files are named as modules the library imports, or only tries to import and doesn't have (gmpy2,
// which mpmath looks for). Outside plain Python mode none of them runs, at the start or later, and the folder's other
// modules can be imported. Each file, if it runs, leaves its name in the file "ran".
const HAS = ["fractions", "json", "random", "copy", "re", "warnings", "functools", "collections", "statistics", "traceback", "sage_all", "_parents", "_sage_nf", "_sage_lazy", "_magma", "_matlab",
  "_rill", "_pyjs_docsearch", "_memguard", "_limits", "_interact", "_figures"];
const TRIES = ["gmpy", "gmpy2", "resource", "wcwidth", "argparse", "subprocess", "socket", "pwd", "grp", "zipfile", "lzma", "doctest", "_heapq", "_functools", "_statistics", "_colorize", "_elementtree",
  "pydot", "pygraphviz", "lxml", "pandas", "sitecustomize", "usercustomize"];
function folder(more: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "import-order-"));
  test.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (name: string, text: string) => writeFileSync(join(dir, name), text);
  for (const n of [...HAS, ...TRIES, ...more]) put(n + ".py", `with open(${JSON.stringify(join(dir, "ran"))}, "a") as f:\n    f.write("${n}\\n")\n`);
  put("own.py", "v = 7\n");
  return { dir, put, ran: () => (existsSync(join(dir, "ran")) ? readFileSync(join(dir, "ran"), "utf8") : "") };
}
const SAGE = `import own
x = polygen(QQ)
print(own.v, factor(2^20 + 7), NumberField(x^3 - 2, 'a').class_number())
import random, json, mpmath, heapq, shutil, uuid, tabulate, calendar
from sagebrush.nf import dlog
g = plot(x^2, (x, 0, 1))
`;

const run = (dir: string, args: string[], input = "", env: Record<string, string> = {}) => new Promise<{ code: number | null; out: string; err: string }>((done) => {
  const p = spawn(process.execPath, [join(__dirname, "..", "src", "cli.js"), ...args], { cwd: dir, env: { ...process.env, ...env } });
  let out = "", err = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (err += d));
  p.on("close", (code) => done({ code, out, err }));
  p.stdin.end(input);
});

const NB = JSON.stringify({ cells: [{ cell_type: "code", execution_count: null, id: "a", metadata: {}, outputs: [], source: SAGE }], metadata: { kernelspec: { name: "sagebrush-sage", language: "sage", display_name: "Sage" } }, nbformat: 4, nbformat_minor: 5 });
const BOARD = JSON.stringify({ format: "sagebrush-board", version: 1, title: "T", mode: "sage", nodes: [{ id: "a", x: 0, y: 0, code: "print(factor(2^20 + 7))\nimport mpmath" }] });
const ROWS: [string, string[], string, RegExp][] = [
  ["a .sage file", ["p.sage"], "", /^7 1048583 1\n$/],
  ["--sage FILE", ["--sage", "p.sage"], "", /^7 1048583 1\n$/],
  ["--sage -c", ["--sage", "-c", SAGE], "", /^7 1048583 1\n$/],
  ["--sage on stdin", ["--sage", "-"], SAGE, /^7 1048583 1\n$/],
  ["the --sage prompt", ["--sage", "-i"], SAGE, /7 1048583 1/],
  // (mpmath, a package Sagebrush carries: the library asks for it here, the program doesn't)
  ["the library's own import of mpmath", ["m.sage"], "", /^3\.14159265358979323846264338327950288\d* 2\.678938534707747633\d*\n$/],
  ["a figure kept", ["--figures", "figs", "--sage", "-c", "plot(x^2, (x, 0, 1)).show(); print(1)"], "", /1\n$/],
  ["Magma", ["p.mag"], "", /^5\n$/],
  ["MATLAB", ["--matlab", "p.m"], "", /^\s*5\n$/],
  ["R", ["p.R"], "", /^\[1\] 2\n$/],
  ["--search", ["--search", "class group", "--limit", "1"], "", /class_group/],
  ["board run", ["board", "run", "b.board.json"], "", /1048583/],
  ["notebook run", ["notebook", "run", "n.ipynb"], "", /7 1048583 1/],
  ["latex run", ["latex", "run", "t.tex"], "", /ran 1 of 1/],
];
for (const [name, args, input, want] of ROWS) {
  test(`a folder's files don't replace the library's: ${name}`, async () => {
    const f = folder(args[0] === "m.sage" ? ["mpmath", "numpy", "sagebrush"] : []);
    f.put("p.sage", SAGE);
    f.put("m.sage", "print(N(pi, digits=50), gamma(1/3).n(digits=40))\n");
    f.put("p.mag", "print 2 + 3;\n");
    f.put("p.m", "x = [1 2; 3 4]; disp(trace(x))\n");
    f.put("p.R", "print(mean(c(1, 3)))\n");
    f.put("n.ipynb", NB);
    f.put("b.board.json", BOARD);
    f.put("t.tex", "\\documentclass{article}\n\\usepackage{sagetex}\n\\begin{document}\n$\\sage{factor(100)}$\n\\end{document}\n");
    const r = await run(f.dir, args, input);
    assert.equal(f.ran(), "");
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, want);
  });
}

for (const [mode, code] of [["sage", SAGE], ["magma", "print 2 + 3;"], ["matlab", "x = [1 2; 3 4]; disp(trace(x))"], ["r", "print(mean(c(1, 3)))"]]) {
  test(`a folder's files don't replace the library's: the Jupyter kernel, ${mode}`, async () => {
    const f = folder();
    const k = await startKernel([], {}, f.dir, { kernel: (conn) => [join(__dirname, "..", "src", "cli.js"), "--jupyter-kernel", conn, "--mode", mode] });
    try {
      const r = await k.exec(code);
      assert.equal(f.ran(), "");
      assert.equal(r.status, "ok", JSON.stringify(r) + k.out.stderr);
    } finally {
      k.close();
      await k.stop();
    }
  });
}

// (the worker of `sagebrush notebook DIR` and of --gateway-fd: each cell in its own language)
test("a folder's files don't replace the library's: a notebook session", async () => {
  const f = folder();
  const w = new Worker(join(__dirname, "..", "src", "cli.js"), { workerData: { sagebrushNotebook: { dir: f.dir } } });
  try {
    let seen = "", woken = () => {};
    w.on("message", (m) => { seen += JSON.stringify({ ...m, $intr: undefined }) + "\n"; woken(); });
    const until = async (re: RegExp) => { while (!re.test(seen)) await new Promise<void>((r) => (woken = r)); };
    await until(/"ready":true/);
    for (const [id, m] of [[1, { code: SAGE, sage: true }], [2, { code: "print 2 + 3;", magma: true }], [3, { code: "disp(trace([1 2; 3 4]))", matlab: true }], [4, { code: "print(1)" }]] as [number, any][]) {
      w.postMessage({ id, ...m });
      await until(new RegExp(`"id":${id},"done":true`));
    }
    assert.equal(f.ran(), "");
    assert.ok(seen.includes("7 1048583 1") && !seen.includes('"error":true'), seen.slice(-3000));
  } finally {
    await w.terminate();
  }
});

test("a folder's files don't replace the library's: warnings, imported before the program", async () => {
  const f = folder();
  const r = await run(f.dir, ["--sage", "-c", "print(1)"], "", { PYTHONWARNINGS: "ignore" });
  assert.deepEqual([r.code, r.out, f.ran()], [0, "1\n", ""], r.err);
});

test("plain Python keeps Python's order, the program's folder first, but for the library's own private modules", async () => {
  const f = folder();
  const r = await run(f.dir, ["-c", "print(2 + 3)"]);
  assert.deepEqual([r.code, r.out, r.err, f.ran()], [0, "5\n", "", ""]);
  await run(f.dir, ["-c", "import random"]);
  assert.equal(f.ran(), "random\n");
  const g = folder();
  // (asked for by the runtime and by a file of the library, not by the program)
  const e = await run(g.dir, ["-c", "try:\n    bytearray(2**60)\nexcept (MemoryError, OverflowError):\n    print('refused')\n"]);
  assert.deepEqual([e.code, e.out, g.ran()], [0, "refused\n", ""]);
});
