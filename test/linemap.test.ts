// A compiled module's lineMap as stored, run-length and delta encoded (src/linemap.ts): it expands to exactly the
// per-line array it was made from; a plain array (the form written before) is used as it is; malformed runs, or runs
// that don't cover the code's lines, are refused; and a stored entry with malformed runs is never used
// (precompiled library modules, optional packages' pre chunks).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RUNS, encodeLineMap, expandLineMap, lineMapLength } from "../src/linemap";
import { compile, execModule, libDir } from "../src/compile";

test("lineMap runs: expanded, they are the per-line array they were made from", () => {
  const src = "def f(x):\n    if x:\n        return [i * 2 for i in range(x)]\n    return None\n\nclass C:\n    def g(self):\n        return f(3)\n";
  const c = compile(src, "/tmp/m.py", "m");
  assert.equal(c.lineMap.length, lineMapLength(c.code));
  const enc = encodeLineMap(c.lineMap);
  assert.equal(enc[0], RUNS);
  assert.ok(enc.length < c.lineMap.length, "runs are shorter than the per-line array");
  assert.deepEqual(expandLineMap(enc, c.code), c.lineMap);
  // (lines going back: a nested function's lines, spliced after its caller's)
  const code = "a\nb\nc\nd\ne\nf";
  const lm = [0, 0, 5, 5, 2, 2, 9];
  assert.deepEqual(expandLineMap(encodeLineMap(lm), code), lm);
  // a library module, end to end
  const lib = readFileSync(join(libDir(), "colorsys.py"), "utf8");
  const cl = compile(lib, join(libDir(), "colorsys.py"), "colorsys");
  assert.deepEqual(expandLineMap(JSON.parse(JSON.stringify(encodeLineMap(cl.lineMap))), cl.code), cl.lineMap);
});

test("lineMap: a plain per-line array is used as it is, never read as runs", () => {
  assert.deepEqual(expandLineMap([], "x"), []);
  assert.deepEqual(expandLineMap([0, 1, 2], "x\ny"), [0, 1, 2]);
  // (a per-line array whose first entry happens to be a number like the run marker's position: still per line)
  assert.deepEqual(expandLineMap([0, 0, 3, 1], "a\nb\nc"), [0, 0, 3, 1]);
});

test("lineMap runs: malformed or not covering the code, refused", () => {
  const code = "a\nb\nc"; // 3 lines: 4 entries
  assert.deepEqual(expandLineMap([RUNS, 0, 2, 1, 2], code), [0, 0, 1, 1]);
  const bad: [string, unknown][] = [
    ["not an array", "r"],
    ["an odd count of numbers (a run without its length)", [RUNS, 0, 2, 1]],
    ["too short for the code", [RUNS, 0, 3]],
    ["too long for the code", [RUNS, 0, 5]],
    ["a zero-length run", [RUNS, 0, 0, 0, 4]],
    ["a negative run length", [RUNS, 0, -1, 0, 5]],
    ["a fractional delta", [RUNS, 0.5, 4]],
    ["a delta given as a string", [RUNS, "0", 4]],
    ["a run length given as a string", [RUNS, 0, "4"]],
    ["a line below 0", [RUNS, 0, 2, -1, 2]],
    ["a huge run length (refused before any allocation)", [RUNS, 0, 1e15]],
    ["NaN", [RUNS, NaN, 4]],
    ["a null", [RUNS, null, 4]],
  ];
  for (const [what, stored] of bad) assert.equal(expandLineMap(stored, code), null, what);
});

test("precompiled library modules: a run-length lineMap is used, malformed runs refuse the entry", () => {
  const g = globalThis as any;
  const filename = join(libDir(), "colorsys.py");
  const source = readFileSync(filename, "utf8");
  const marker = compile("WHERE = 'precompiled'\n", filename, "colorsys");
  const was = [g.__SAGEBRUSH_BUILD_ID__, g.__SAGEBRUSH_PRECOMPILED__, g.__PYJS_LIB__];
  try {
    g.__SAGEBRUSH_BUILD_ID__ = "build-a";
    g.__PYJS_LIB__ = { "colorsys.py": source };
    const entry = (lineMap: unknown) => ({ code: marker.code, lineMap, path: "colorsys.py" });
    g.__SAGEBRUSH_PRECOMPILED__ = { build: "build-a", modules: { "py|colorsys": entry(encodeLineMap(marker.lineMap)) } };
    assert.equal(execModule(source, filename, "colorsys").WHERE, "precompiled");
    g.__SAGEBRUSH_PRECOMPILED__ = { build: "build-a", modules: { "py|colorsys": entry([RUNS, 0, 1]) } };
    assert.equal(execModule(source, filename, "colorsys").WHERE, undefined);
  } finally {
    [g.__SAGEBRUSH_BUILD_ID__, g.__SAGEBRUSH_PRECOMPILED__, g.__PYJS_LIB__] = was;
  }
});

test("generated code has no leading indentation, and keeps one JS line per entry of its lineMap", () => {
  // (a loop, whose interrupt poll had its own two spaces, a with statement's cleanup, a try/else flag)
  const c = compile("def f(x):\n    for i in range(x):\n        if i:\n            yield i\n    while x:\n        x -= 1\n    with open('f') as h:\n        pass\n    try:\n        pass\n    except E:\n        pass\n    else:\n        pass\n", "/tmp/m.py", "m");
  assert.equal(c.code.split("\n").filter((l) => /^\s/.test(l)).length, 0);
  assert.equal(c.lineMap.length, lineMapLength(c.code));
});
