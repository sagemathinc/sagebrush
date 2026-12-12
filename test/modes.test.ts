import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { BOARD_MODES, DOCUMENT_MODES, FLAG_MODES, KERNEL_MODES, KERNEL_SPECS, MODE_NAMES, REPL_MODES, TRANSLATED_MODES, isFlagMode, isModeName, isTranslated, modeFlag, modeFlags, modeOfFlags } from "../src/modes";
import { installKernel } from "../src/kernel";
import { cleanDoc, formatError } from "../web/board/doc";
import { BOARD_SCHEMA } from "../web/board/format-schema";

// The mode registry (src/modes.ts, design/rill.md §5.1) took the place of the
// copies of the mode set in src/ and web/ without changing what any of them
// does: these pin, as they were before it, the defaults, the board's
// serialized schema, the kernels' specs, the CLI's words and the worker
// messages' flags, and that the registry stays plain data (nothing imported,
// so it adds no module to any bundle that takes it). A new mode changes these
// on purpose, in its own PR.
const repo = join(__dirname, "..", "..");
const text = (p: string) => readFileSync(join(repo, p), "utf8");

test("the registry's subsets, in their consumers' orders", () => {
  // (R, lib/_rill: the CLI's prompt, notebooks, the worker's flag and a Jupyter kernel; not boards yet; not translated)
  assert.deepEqual(MODE_NAMES, ["python", "sage", "magma", "matlab", "r"]);
  assert.deepEqual(DOCUMENT_MODES, ["python", "sage", "magma", "matlab", "r"]);
  assert.deepEqual(FLAG_MODES, ["sage", "magma", "matlab", "r"]);
  assert.deepEqual(TRANSLATED_MODES, ["magma", "matlab"]);
  assert.deepEqual(REPL_MODES, ["python", "magma", "matlab", "r"]);
  assert.deepEqual(KERNEL_MODES, ["sage", "python", "magma", "matlab", "r"]);
  for (const s of [...MODE_NAMES]) assert.ok(isModeName(s));
  for (const s of ["", "Python", "R", "all", null, undefined, 1, {}]) assert.ok(!isModeName(s) && !isFlagMode(s) && !isTranslated(s as any), String(s));
  assert.ok(isModeName("r") && isFlagMode("r") && !isTranslated("r"));
  assert.deepEqual(MODE_NAMES.filter(isFlagMode), FLAG_MODES);
  assert.deepEqual(MODE_NAMES.filter(isTranslated), TRANSLATED_MODES);
});

test("src/modes.ts is plain data: it imports nothing", () => {
  const src = text("src/modes.ts");
  assert.doesNotMatch(src, /^\s*(import|export\s+[^;]*\sfrom)\s/m);
  assert.doesNotMatch(src, /\brequire\s*\(|\bimport\s*\(/);
});

test("a worker message's mode flags, as each host sent them", () => {
  // (src/reactive-session.ts and src/board-run.ts: every flag, in this order)
  assert.equal(JSON.stringify(modeFlags("python")), '{"sage":false,"magma":false,"matlab":false,"r":false}');
  assert.equal(JSON.stringify(modeFlags("sage")), '{"sage":true,"magma":false,"matlab":false,"r":false}');
  assert.equal(JSON.stringify(modeFlags("magma")), '{"sage":false,"magma":true,"matlab":false,"r":false}');
  assert.equal(JSON.stringify(modeFlags("matlab")), '{"sage":false,"magma":false,"matlab":true,"r":false}');
  assert.equal(JSON.stringify(modeFlags("r")), '{"sage":false,"magma":false,"matlab":false,"r":true}');
  assert.equal(JSON.stringify(modeFlags(undefined)), '{"sage":false,"magma":false,"matlab":false,"r":false}');
  // (src/local-gateway.ts: only the one set; the gateway's mode is any string, Python by default)
  assert.deepEqual([modeFlag("python"), modeFlag("sage"), modeFlag("magma"), modeFlag("matlab"), modeFlag("r"), modeFlag("R"), modeFlag(undefined)], [{}, { sage: true }, { magma: true }, { matlab: true }, { r: true }, {}, {}]);
  // (web/worker.ts, src/notebook-session.ts: the first flag set, in this order; none is Python)
  assert.equal(modeOfFlags({}), null);
  assert.equal(modeOfFlags({ sage: false, magma: false, matlab: false }), null);
  assert.equal(modeOfFlags({ matlab: 1 }), "matlab");
  assert.equal(modeOfFlags({ magma: true, matlab: true }), "magma");
  assert.equal(modeOfFlags({ sage: true, magma: true, matlab: true }), "sage");
  assert.equal(modeOfFlags({ r: true }), "r");
  assert.equal(modeOfFlags({ matlab: true, r: true }), "matlab");
});

test("web/notebook/worker-kernel.js (loaded from its text, so it imports nothing) sends the same flags", () => {
  const src = text("web/notebook/worker-kernel.js");
  assert.match(src, /if \(mode !== "sage" && mode !== "magma" && mode !== "matlab" && mode !== "r"\) return null;/);
  const sent = src.match(/sage: (?:opts\.)?mode === "sage", magma: (?:opts\.)?mode === "magma", matlab: (?:opts\.)?mode === "matlab", r: (?:opts\.)?mode === "r"/g) ?? [];
  assert.equal(sent.length, 3);
  // (and the notebook's setMode, whose text test/remote-approval-census.test.ts plants a fault in)
  // (the notebook's own languages, and the fallback runtimes' (web/notebook/fallback-kernel.js): Python (CPython) and R
  //  (GNU R), notebook languages that are never a worker's mode: their cells run in their own runtimes)
  assert.match(text("web/notebook/notebook.js"), /^    mode = \["python", "sage", "magma", "matlab", "r", "cpython", "gnur", "octave"\]\.includes\(m\) \? m : "python";$/m);
  assert.deepEqual(MODE_NAMES, ["python", "sage", "magma", "matlab", "r"]);
  assert.deepEqual(FLAG_MODES, ["sage", "magma", "matlab", "r"]);
});

test("the Jupyter kernels: specs, install order and --mode's error", () => {
  assert.deepEqual(KERNEL_SPECS, {
    sage: {
      dir: "sagebrush",
      display: "Sagebrush (Sage)",
      language: "sage",
      info: { name: "sage", version: "3.14", mimetype: "text/x-python", file_extension: ".sage", codemirror_mode: { name: "ipython", version: 3 }, pygments_lexer: "ipython3" },
    },
    python: {
      dir: "sagebrush-python",
      display: "Sagebrush (Python)",
      language: "python",
      info: { name: "python", version: "3.14", mimetype: "text/x-python", file_extension: ".py", codemirror_mode: { name: "ipython", version: 3 }, pygments_lexer: "ipython3", nbconvert_exporter: "python" },
    },
    magma: {
      dir: "sagebrush-magma",
      display: "Sagebrush (Magma)",
      language: "magma",
      info: { name: "magma", version: "", mimetype: "text/x-magma", file_extension: ".m" },
    },
    matlab: {
      dir: "sagebrush-matlab",
      display: "Sagebrush (MATLAB)",
      language: "matlab",
      info: { name: "matlab", version: "", mimetype: "text/x-matlab", file_extension: ".m", codemirror_mode: "octave", pygments_lexer: "matlab" },
    },
    r: {
      dir: "sagebrush-r",
      display: "Sagebrush (R)",
      language: "R",
      info: { name: "R", version: "", mimetype: "text/x-r-source", file_extension: ".r", codemirror_mode: "r", pygments_lexer: "r" },
    },
  });
  const dir = mkdtempSync(join(tmpdir(), "sb-modes-"));
  const out: string[] = [], err: string[] = [];
  const write = { out: process.stdout.write, err: process.stderr.write };
  (process.stdout as any).write = (s: string) => (out.push(String(s)), true);
  (process.stderr as any).write = (s: string) => (err.push(String(s)), true);
  let all: number, none: number, bad: number, sage: number;
  try {
    all = installKernel(["--prefix", dir, "--mode", "all"]);
    sage = installKernel(["--prefix", dir]);
    bad = installKernel(["--prefix", dir, "--mode", "R"]);
    none = installKernel(["--prefix", dir, "--mode"]);
  } finally {
    process.stdout.write = write.out;
    process.stderr.write = write.err;
  }
  try {
    assert.deepEqual([all, sage, bad, none], [0, 0, 1, 1]);
    const kernels = join(dir, "share", "jupyter", "kernels");
    assert.deepEqual(out.map((l) => l.replace(kernels, "K")), [
      'installed the Jupyter kernel "Sagebrush (Sage)" in K/sagebrush\n',
      'installed the Jupyter kernel "Sagebrush (Python)" in K/sagebrush-python\n',
      'installed the Jupyter kernel "Sagebrush (Magma)" in K/sagebrush-magma\n',
      'installed the Jupyter kernel "Sagebrush (MATLAB)" in K/sagebrush-matlab\n',
      'installed the Jupyter kernel "Sagebrush (R)" in K/sagebrush-r\n',
      'installed the Jupyter kernel "Sagebrush (Sage)" in K/sagebrush\n',
    ]);
    assert.deepEqual(err, ["sagebrush: --mode must be sage, python, magma, matlab, r or all, not R\n", "sagebrush: --mode must be sage, python, magma, matlab, r or all, not undefined\n"]);
    for (const [mode, spec] of Object.entries(KERNEL_SPECS)) {
      const k = JSON.parse(readFileSync(join(kernels, spec.dir, "kernel.json"), "utf8"));
      assert.deepEqual(k.argv.slice(-4), ["--jupyter-kernel", "{connection_file}", "--mode", mode]);
      delete k.argv;
      assert.deepEqual(k, { display_name: spec.display, language: spec.language, interrupt_mode: "message", metadata: { debugger: false } });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a relative --prefix installs the kernel under its absolute path, and kernel.json names only absolute paths", () => {
  const parent = mkdtempSync(join(tmpdir(), "sb-prefix-"));
  const here = process.cwd();
  const out: string[] = [];
  const write = process.stdout.write;
  (process.stdout as any).write = (s: string) => (out.push(String(s)), true);
  let code: number;
  try {
    process.chdir(parent);
    code = installKernel(["--prefix", "jp", "--mode", "python"]);
  } finally {
    process.stdout.write = write;
    process.chdir(here);
  }
  try {
    assert.equal(code, 0);
    const dir = join(realpathSync(parent), "jp", "share", "jupyter", "kernels", "sagebrush-python");
    assert.deepEqual(out.map((l) => l.replace(realpathSync(parent), "P").replace(parent, "P")), ['installed the Jupyter kernel "Sagebrush (Python)" in P/jp/share/jupyter/kernels/sagebrush-python\n']);
    const k = JSON.parse(readFileSync(join(dir, "kernel.json"), "utf8"));
    const paths = k.argv.slice(0, k.argv.indexOf("--jupyter-kernel"));
    assert.ok(paths.length > 0 && paths.every((p: string) => isAbsolute(p)), `kernel.json argv: ${JSON.stringify(k.argv)}`);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test("the board format: its mode, Python by default and not written; a code item's, any of the four (no R)", () => {
  // (written out in web/board/: the schema's script reads BoardMode from doc.ts's text, and packages/sagebrush-board
  // compiles web/ alone, so web/board/ reads nothing from src/)
  const doc = text("web/board/doc.ts");
  assert.match(doc, /^export type BoardMode = "python" \| "sage" \| "magma" \| "matlab";$/m);
  assert.match(doc, /^const MODES = \["sage", "magma", "matlab"\] as const, ITEM_MODES = \["python", "sage", "magma", "matlab"\] as const;$/m);
  assert.match(text("web/board/mount.ts"), /const m = b\.dataset\.mode; if \(m === "sage" \|\| m === "magma" \|\| m === "matlab"\) d\.mode = m; else delete d\.mode;/);
  assert.match(text("web/board/page.ts"), /^const LOCAL_LIST = "sagebrush-boards", MODES = \["python", "sage", "magma", "matlab"\];$/m);
  // (any import form: `from "../../src/…"`, a bare `import "../../src/…"`, or a dynamic `import("../../src/…")`;
  // grader's #842 note, widened in Rill A1.1)
  for (const f of readdirSync(join(repo, "web", "board")).filter((f) => f.endsWith(".ts")))
    assert.doesNotMatch(text(`web/board/${f}`), /(?:\bfrom\s*|\bimport\s*\(?\s*)["'](?:\.\.\/)+src\//, f);
  // (R is a notebook's mode, not a board's: a board's answer checks have no R form yet)
  assert.deepEqual([FLAG_MODES, BOARD_MODES], [["sage", "magma", "matlab", "r"], ["python", "sage", "magma", "matlab"]]);
  assert.deepEqual(DOCUMENT_MODES.filter((m) => m !== "r"), BOARD_MODES);
  const schema = BOARD_SCHEMA as any;
  assert.deepEqual(schema.properties.mode.enum, BOARD_MODES);
  const json = JSON.parse(text("web/board-format.schema.json"));
  assert.deepEqual(json.properties.mode.enum, BOARD_MODES);
  const board = (mode: unknown, item: unknown) => cleanDoc({ format: "sagebrush-board", version: 1, mode, nodes: [{ id: "a", code: "1", mode: item }, { id: "b", text: "x", mode: item }] });
  for (const m of BOARD_MODES.filter(isFlagMode)) assert.equal(board(m, m).mode, m);
  for (const m of ["python", "r", "R", "", null, undefined, 3]) assert.equal("mode" in board(m, m), false, String(m));
  for (const m of [...BOARD_MODES]) {
    const [code, note] = board("sage", m).nodes!;
    assert.equal((code as any).mode, m);
    assert.equal("mode" in note, false);
  }
  for (const m of ["r", "R", "", null, 3]) assert.equal("mode" in board("sage", m).nodes![0], false, String(m));
});

test("a board in R is refused, saying so, not run as Python", () => {
  // (the board's language, a code item's, one in a group, one on a later page: each refused by formatError, which the
  // page, the workspace's upload and every `sagebrush board` command ask first)
  const said = /not a board this page can show: .*boards don't run R yet: an R notebook does/;
  assert.match(formatError({ format: "sagebrush-board", version: 1, mode: "r", nodes: [{ id: "a", code: "x <- 2^3" }] }) ?? "", said);
  assert.match(formatError({ mode: "R", nodes: [] }) ?? "", /its language \(mode\) is R/);
  assert.match(formatError({ nodes: [{ id: "a", code: "1" }, { id: "q", code: "2^3 == 8", mode: "r" }] }) ?? "", /its item "q" is in R/);
  assert.match(formatError({ nodes: [{ id: "g", kind: "group", children: [{ id: "k", code: "1", mode: "r" }] }] }) ?? "", /its item "k" is in R/);
  assert.match(formatError({ pages: [{ nodes: [{ id: "a" }] }, { nodes: [{ id: "b", code: "1", mode: "r" }] }] }) ?? "", said);
  // (the four board languages are not)
  for (const m of BOARD_MODES) assert.equal(formatError({ mode: m, nodes: [{ id: "a", code: "1", mode: m }] }), null, m);
  // (and the command line's check says it too)
  const dir = mkdtempSync(join(tmpdir(), "sb-board-r-"));
  try {
    writeFileSync(join(dir, "r.board.json"), JSON.stringify({ format: "sagebrush-board", version: 1, mode: "r", nodes: [{ id: "a", code: "x <- 2^3\nx" }] }));
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "board", "run", "r.board.json"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.notEqual(r.status, 0);
    assert.match(r.stdout + r.stderr, said);
    assert.doesNotMatch(r.stdout + r.stderr, /\b8\b/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the workspace's create verb takes the four board modes (its mode is a board's too: no R)", () => {
  const schema = JSON.parse(text("web/workspace/schema.json"));
  const modes: unknown[] = [];
  JSON.stringify(schema, (k, v) => (k === "mode" && v && Array.isArray(v.enum) && modes.push(v.enum), v));
  assert.ok(modes.length >= 1);
  for (const m of modes) assert.deepEqual(m, BOARD_MODES);
  assert.deepEqual(JSON.parse(text("engine/py/python/sagebrush/workspace_schema.json")), schema);
});
