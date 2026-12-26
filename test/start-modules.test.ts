// What Sage mode's and Magma mode's starts leave to the first use.  Magma mode's tests run in a 96 MiB heap that its
// own start nearly fills (scripts/heap-budget.mjs), so a module that a session may never need is imported where it is
// used: _graphics (about 5 MB of heap) came with both starts for sagebrush.figures alone, whose settings are in
// _figures now; _interact and _pyjs_docsearch (0.5 MB) for nine of Sage's names, which the name index
// (lib/_sage_names.py) loads at their first use.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const CLI = join(__dirname, "..", "src", "cli.js");
const CONTROLS = ["interact", "slider", "range_slider", "selector", "checkbox", "input_box", "color_selector", "text_control"];
const NAMES = [...CONTROLS, "search_doc"];
const LATER = ["_graphics", "_interact", "_pyjs_docsearch"];
const loaded = `[m for m in ${JSON.stringify(LATER)} if m in __import__("sys").modules]`;

function run(args: string[], node: string[] = []) {
  const r = spawnSync(process.execPath, [...node, CLI, ...args], { encoding: "utf8", timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

async function session() {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  let id = 0;
  const complete = async (line: string, mode: Record<string, boolean>): Promise<string[]> => {
    await s.handle({ id: ++id, complete: line, ...mode });
    return msgs.filter((x) => x.matches).at(-1).matches;
  };
  return Object.assign(complete, { run: (code: string, mode: Record<string, boolean>) => s.handle({ id: ++id, code, ...mode }) });
}

test("the starts import neither the plotting code, the interact controls nor the documentation search", () => {
  for (const m of ["sage_all", "_magma", "sagebrush"]) assert.equal(run(["-c", `import ${m}; print(${loaded})`]), "[]\n", m);
  assert.equal(run(["--sage", "-c", `print(${loaded})`]), "[]\n", "a Sage session");
});

test("sagebrush.figures says and sets the mode as before, the one _graphics reads, without loading _graphics", () => {
  assert.equal(run(["-c", `
import sys, sagebrush
print(sagebrush.figures(), sagebrush.figures("PNG"), sagebrush.figures(), sagebrush.figures("reset"))
try:
    sagebrush.figures("gif")
except ValueError as e:
    print(e)
sagebrush.figures("both")
print("_graphics" in sys.modules)
import _graphics
print(_graphics.figure_mode(), _graphics.figures is sagebrush.figures)
`]), "auto png png auto\nfigures: 'gif' is not a way to show figures: give 'auto', 'svg', 'png' or 'both'\nFalse\nboth True\n");
  assert.equal(run(["--magma", "-c", `sagebrush_figures("png"); sagebrush_figures();`]), "png\npng\n");
  assert.equal(run(["--matlab", "-c", `disp(sagebrush_figures('png'))`]), "png\n");
});

test("the first figure setting of a session, with most of a small heap in use", () => {
  assert.equal(run(["--sage", "-c", `import sagebrush\ndata = [0] * 4000000\nprint(sagebrush.figures("png"), len(data))`], ["--max-old-space-size=96"]), "png 4000000\n");
});

test("Sage mode: the controls and search_doc answer as names of the session, by from sage.all import *, and in dir()", () => {
  const same = `[${NAMES.map((n) => `${n} is getattr(__import__("${n === "search_doc" ? "_pyjs_docsearch" : "_interact"}"), "${n}")`).join(", ")}]`;
  const listed = `d = dir(); print(all(n in d for n in ${JSON.stringify(NAMES)}))`;
  assert.equal(run(["--sage", "-c", `${listed}\nprint(${loaded})\nprint(all(${same}))`]), "True\n[]\nTrue\n");
  assert.equal(run(["--sage", "-c", `del ${NAMES.join(", ")}\nfrom sage.all import *\n${listed}\nprint(all(${same}))`]), "True\nTrue\n");
  // (the session as the module __main__: all of Sage's names not loaded yet, not these alone)
  assert.equal(run(["--sage", "-c", `import __main__
from sage_all import __all__ as names
d = dir(__main__)
print(len(d) == len(set(d)), [n for n in names if n not in d], ${loaded})
from __main__ import *
print(${loaded})
del search_doc
print("search_doc" in dir(__main__), "graphs" in dir(__main__))
ns = {}
exec("from __main__ import *", ns)
print([n for n in names if n not in ns], ns["slider"] is slider, ns["graphs"] is graphs)`]), "True [] []\n[]\nFalse True\n['search_doc'] True True\n");
  // (code run in a copy of the session's namespace: the name is loaded in the copy)
  assert.equal(run(["--sage", "-c", `
del text_control
for c in (globals().copy(), dict(globals()), dict(globals(), x=1), {**globals()}, globals() | {}, {} | globals(), __import__("copy").copy(globals())):
    print(eval("callable(search_doc) and callable(graphs.PetersenGraph)", c), "search_doc" in c, end=" ")
    exec("del slider", c)
    for n in ("slider", "text_control"):
        try:
            eval(n, c)
        except NameError:
            print(n, end=" ")
    print()
print("search_doc" in globals(), callable(slider))
try:
    eval("search_doc", {"x": 1} | {})
except NameError as e:
    print(e)`]), "True True slider text_control \n".repeat(7) + "False True\nname 'search_doc' is not defined\n");
  assert.equal(run(["--sage", "-c", `
@interact
def f(n=slider(1, 5, 1, 3), c=checkbox(True)): print(n, c)
search_doc("euler_phi", 1)`]).split("\n").slice(0, 2).join("\n").replace(/\(.*/, ""), "3 True\neuler_phi");
});

test("completion: Sage mode offers the names not loaded yet; Magma mode doesn't, as before, and has no such identifier", async () => {
  const complete = await session();
  for (const n of NAMES) assert.ok((await complete(n.slice(0, -1), { sage: true })).includes(n), n);
  await complete.run("import __main__", { sage: true });
  for (const n of [...NAMES, "graphs"]) assert.ok((await complete(`__main__.${n.slice(0, -1)}`, { sage: true })).includes(`__main__.${n}`), n);
  for (const n of NAMES) assert.ok(!(await complete(n.slice(0, -1), { magma: true })).includes(n), n);
  const r = spawnSync(process.execPath, [CLI, "--magma", "-c", "slider;"], { encoding: "utf8", timeout: 120_000 });
  assert.match(r.stdout + r.stderr, /Identifier 'slider' has not been declared or assigned/);
  assert.equal(run(["--magma", "-c", "slider := 3; slider;"]), "3\n");
});
