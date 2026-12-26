import test from "node:test";
import assert from "node:assert/strict";
import { compile } from "../src/compile";
import { enclosingFunction, textSites } from "../src/runtime/index";

// Stacks as text (src/runtime/index.ts textSites): the engines without V8's call sites.
const read = (s: string) => textSites(s).map((c) => [c.getFunctionName(), c.getFileName(), c.getLineNumber()]);

test("Firefox's stack lines: the function, the script and the line", () => {
  // (as Firefox 162 gives them in the site's worker)
  assert.deepEqual(read("raise@http://x/sagebrush-worker.js:9:4\nf$$@py:<cell-1>:12:9\ng$$/<@py:<cell-1>:15:3\n$module$$@py:<cell-1>:20:1\n@http://x/w.js:5:36\n"),
    [["raise", "http://x/sagebrush-worker.js", 9], ["f$$", "py:<cell-1>", 12], ["", "py:<cell-1>", 15], ["$module$$", "py:<cell-1>", 20], ["", "http://x/w.js", 5]]);
});

test("Bun's stack lines", () => {
  assert.deepEqual(read("Error: x\n    at f$$ (py:<cell-1>:12:9)\n    at py:<cell-1>:20:1\n    at eval (native)"), [["f$$", "py:<cell-1>", 12], ["", "py:<cell-1>", 20]]);
});

test("Safari's lines without a place, and a message that looks like one, give nothing", () => {
  assert.deepEqual(read("h@\neval code@\neval@[native code]\nError: meet me at noon"), []);
});

test("the function around a place in compiled code: two of one name told apart", () => {
  const code = ['(function $module$$($g, R) {', 'const s = "} function f$$() {";', 'a = defn(function f$$() {', "b = defn(function f$$() { if (x) { y(); } // }", "fail();", '}, "f", "f.<locals>.f");', "b();", '}, "f", "f");', "a();", "})"].join("\n");
  const at = (line: number, column = 1) => enclosingFunction({ code }, line, column);
  const outer = code.indexOf("function f$$() {\nb"), inner = code.indexOf("function f$$() { if");
  assert.deepEqual([at(1, 3), at(2, 14), at(3, 5), at(4), at(4, 30), at(5), at(7), at(9)], [1, 1, 1, outer, inner, inner, outer, 1]);
  assert.equal(at(99), -1);
  assert.equal(enclosingFunction({}, 1, 1), -1);
});

test("a compiled program's functions are found where V8 says they start", () => {
  const src = 'class A:\n    def run(self): return [(lambda q: q)(x) for x in "}{"]\nclass B(A):\n    def run(self):\n        """a "quoted" } {\\n"""\n        def run(): return 1\n        yield f"{run()}}}{{"\ndef f():\n    def f(): 1/0\n    f()\n';
  const code = compile(src, "t.py", "__main__").code;
  const names: string[] = [];
  let line = 1, last = 0;
  // (at each function's own first brace the innermost function is that one)
  for (const m of code.matchAll(/function\*? ?([\w$]+)\([^)]*\) \{/g)) {
    line += code.slice(last, m.index).split("\n").length - 1;
    last = m.index!;
    const column = m.index! - code.lastIndexOf("\n", m.index! - 1) + m[0].length;
    assert.equal(enclosingFunction({ code }, line, column), m.index, m[1]);
    names.push(m[1]);
  }
  assert.deepEqual(names.filter((n) => /^(run|f|lambda)\$\$$/.test(n)), ["run$$", "lambda$$", "run$$", "run$$", "f$$", "f$$"]);
});
