import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { waitForLine } from "../src/stdin-wait";
import { magicSyntax } from "../src/magic-syntax";

// Whitespace is CPython's where Python code reads text (#22251), not JavaScript's \s and trim(), which also take U+FEFF
// and U+00A0 and leave U+001C-U+001F and U+0085. test/js_whitespace_cases.py, its .out CPython 3.14.10's (python3 -I);
// test/js_whitespace_numpy_cases.py, numpy_text_shapes_cases.py (loadtxt and genfromtxt shapes) and numpy_text_lists_cases.py
// (lists of lines, dtype sizes), their .out NumPy 2.5.1's; text_inputs_cases.py (base32, base85, re flags, input()), CPython's.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const INPUT = "\ufeffabc\ufeff\n\x1cx \n\xa0y\r\n  z";

for (const [name, least] of [["js_whitespace_cases", 190], ["js_whitespace_numpy_cases", 380], ["numpy_text_shapes_cases", 370],
  ["numpy_text_lists_cases", 2360], ["text_inputs_cases", 720]] as const) {
  const cases = join(ROOT, `test/${name}.py`), out = join(ROOT, `test/${name}.out`);
  test(`${name}: as CPython 3.14.10`, () => {
    const want = readFileSync(out, "utf8").split("\n");
    const got = execFileSync(process.execPath, [CLI, cases], { encoding: "utf8", input: INPUT }).split("\n");
    assert.ok(want.length > least, "the recording has every case");
    for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name}.py line ${i + 1} of the output`);
  });
  // (the recording's provenance: CI's CPython, when it is 3.14.10 (with NumPy 2.5.1), prints the committed .out)
  test(`${name}.out is what CPython 3.14.10 prints`, (t) => {
    const numpy = name.includes("numpy");
    const v = spawnSync("python3", ["-I", "-c", `import sys${numpy ? ", numpy" : ""}; print('%d.%d.%d' % sys.version_info[:3]${numpy ? ", numpy.__version__" : ""})`], { encoding: "utf8" }).stdout.trim();
    if (v !== (numpy ? "3.14.10 2.5.1" : "3.14.10")) return t.skip(`python3 is ${v || "without numpy"}, not the recording's`);
    assert.equal(execFileSync("python3", ["-I", cases], { encoding: "utf8", input: INPUT }), readFileSync(out, "utf8"));
  });
}

test("sys.stdin gives its lines one by one, as CPython's, to a for loop and to NumPy's readers", () => {
  const run = (code: string, input: string) => execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", input });
  assert.equal(run("import sys\nfor l in sys.stdin: print(repr(l))", "a\n\nb\u00e9\n\u{1f600}"), "'a\\n'\n'\\n'\n'b\u00e9\\n'\n'\u{1f600}'\n");
  assert.equal(run("import sys\ns = sys.stdin\nprint(iter(s) is s, repr(next(s)), repr(input()), s.readlines(1), s.readlines(3), s.readlines(), list(s), next(s, 5))", "1\n2\n3\n4\n5\n6\n7\n"),
    "True '1\\n' '2' ['3\\n'] ['4\\n', '5\\n'] ['6\\n', '7\\n'] [] 5\n");
  // (a hint: up to the line that passes it; 256 lines of 4 characters only reach 1024)
  const numbers = Array.from({ length: 400 }, (_, i) => `${100 + i}\n`).join("");
  assert.equal(run("import sys\nn = len(sys.stdin.readlines(1024))\nprint(n, sys.stdin.readline().strip())", numbers), "257 357\n");
  const hints = `import sys
for h in 2, 4, True, 10**30, -10**30, 1.5, "x", 0:
    try: print(len(sys.stdin.readlines(h)))
    except Exception as e: print(type(e).__name__, e)
`;
  const big = "OverflowError cannot fit 'int' into an index-sized integer", not = "TypeError argument should be integer or None, not";
  assert.equal(run(hints, "1\n2\n3\n4\n5\n6\n7\n8\n"), `2\n3\n1\n${big}\n${big}\n${not} 'float'\n${not} 'str'\n2\n`);
  assert.equal(run("import sys, numpy as np\nprint(np.loadtxt(sys.stdin).tolist())", "1 2\n3 4\n"), "[[1.0, 2.0], [3.0, 4.0]]\n");
  assert.equal(run("import sys, numpy as np\nprint(np.genfromtxt(sys.stdin, max_rows=1).tolist(), repr(sys.stdin.read()))", "1 2\n3 4\n"), "[1.0, 2.0] '3 4\\n'\n");
  // (a prompt whose __str__ gives a str subclass is written by its characters)
  assert.equal(run("class S(str):\n    def __str__(self): return 'other'\nclass P:\n    def __str__(self): return S('x')\nprint(input(P()))", "l\n"), "xl\n");
});

test("the browser's input() keeps a line's own U+FEFF, as the CLI's and CPython's", () => {
  const line = new TextEncoder().encode("\ufeffabc\ufeff ");
  const buffer = new SharedArrayBuffer(8 + 64);
  new Uint8Array(buffer, 8, line.length).set(line);
  new Int32Array(buffer, 0, 2).set([1, line.length]);
  assert.equal(waitForLine(buffer, new Int32Array(new SharedArrayBuffer(8)), 5), "\ufeffabc\ufeff ");
});

// (IPython 9.15.0's TransformerManager: the end by str.rstrip(); at the start only blanks go, IPython's own one space)
test("a magic's arguments end as str.rstrip() ends them, and keep their first character", () => {
  const call = (src: string) => /__pyjs_(?:cell_)?magic__\((.*)\)/.exec(magicSyntax(src))?.[1];
  for (const src of ["!echo a", "%cd a", "x = !echo a"]) {
    for (const c of ["\x1c", "\x1f", "\x85", "\xa0", "\u3000", " \t"]) assert.equal(call(src + c), call(src), JSON.stringify(src + c));
    for (const c of ["\ufeff", "\u200b"]) assert.equal(call(src + c), call(src)!.replace(/"$/, `${c}"`), JSON.stringify(src + c));
  }
  for (const c of ["\x1c", "\x1f", "\x85", "\xa0", "\u3000", "\ufeff"]) {
    for (const [head, name] of [["%cd ", "cd"], ["x = %cd ", "cd"], ["%%bash ", "bash"], ["!", "system"], ["x = !", "system"]]) {
      const got = magicSyntax(`${head}${c}a ${c === "\ufeff" ? "" : c}\n`);
      const args = /magic__\(("(?:[^"\\]|\\.)*"), ("(?:[^"\\]|\\.)*")/.exec(got);
      assert.deepEqual(args?.slice(1).map((s) => JSON.parse(s.replace(/\\x(..)/g, "\\u00$1"))), [name, `${c}a`], JSON.stringify(got));
    }
  }
});

test("an assignment's target loses only Python's blanks: another space beside it is Python's syntax error", () => {
  assert.match(magicSyntax("\t x \t= %cd a"), /^\t x = __pyjs_magic__\("cd", "a"\)/);
  for (const c of ["\x1f", "\xa0"]) assert.ok(magicSyntax(`x${c} = %cd a`).startsWith(`x${c} =`));
});
