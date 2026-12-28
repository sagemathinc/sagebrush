// Magma rows: the calls being made, as Magma lists them when a runtime error ends user functions (#1739).
// magma-tests/test_stdin_call_frames*.m pin the frames on stdin against Magma 2.18-5; these rows pin what a
// recorded transcript can't: the interactive prompt, and that the frames cost a function no nesting.
import { test, assert, WALL, CLI } from "./_shared";

test("at the interactive prompt, a function defined at an earlier prompt: its frame echoes the body's line", () => {
  // (each input is its own source there; Magma 2.18-5 echoes "return u div 0;", the line inside h)
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, "--magma", "-q", "-i"], {
    input: "h := function(u)\nreturn u div 0;\nend function;\nh(3);\nprint \"after\";\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /h\(\n {4}u: 3\n\)\n>> return u div 0;\n {12}\^\nRuntime error in 'div': Division by zero\n/);
  assert.match(r.stdout, /after\n/);
});

test("a loop's condition failing when checked again is said at the loop, and a refused keyword lists no frame", () => {
  // (Magma 2.18-5 echoes "  while b do" and "  repeat" with the caret at the loop, after the frame g( b: 3 );
  // its messages, "Runtime error in while: Logical expected", aren't Sagebrush's yet and aren't pinned here.
  // k(3 : Bogus := 1) never starts: Magma lists no frame)
  const { spawnSync } = require("node:child_process");
  const src = "function g(b)\n  while b do\n    b := 3;\n  end while;\n  return 0;\nend function;\ng(true);\n" +
    "function g3(b)\n  repeat\n    b := 3;\n  until b;\n  return 0;\nend function;\ng3(true);\n" +
    "k := func< x | x >;\nk(3 : Bogus := 1);\nprint \"after\";\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /g\(\n {4}b: 3\n\)\n>> {3}while b do\n {5}\^\n/);
  assert.match(r.stdout, /g3\(\n {4}b: 3\n\)\n>> {3}repeat\n {5}\^\n/);
  assert.match(r.stdout, /\n>> k\(3 : Bogus := 1\);\n/);
  assert.doesNotMatch(r.stdout, /k\(\n {4}x: 3/);
  assert.match(r.stdout, /after\n$/);
});

test("a function's frames cost it no nesting: 88 ifs inside a function, or 86 in three nested ones (with 200 functions beside them), in a file run as before", () => {
  // (a function its handlers would nest past the bound is emitted without them: no frames, the bound master's)
  const { spawnSync } = require("node:child_process");
  const { mkdtempSync, writeFileSync, rmSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const dir = mkdtempSync(join(tmpdir(), "sb-frames-"));
  try {
    const file = join(dir, "deep.m");
    writeFileSync(file, "function f()\n" + "if true then\n".repeat(88) + "return 7;\n" + "end if;\n".repeat(88) + "end function;\nprint f();\n");
    const r = spawnSync(process.execPath, [CLI, "--magma", file], { encoding: "utf8", timeout: WALL(60000) });
    assert.equal(r.stdout, "7\n", r.stderr);
    assert.equal(r.status, 0);
    // (functions defined in functions: their handlers dropped too, not only the outermost one's; Codex on #5585)
    const nested = join(dir, "nested.m");
    writeFileSync(nested, "function f1()\nfunction f2()\nfunction f3()\n" + "if true then\n".repeat(86) + "return 7;\n" +
      "end if;\n".repeat(86) + "end function;\nreturn f3();\nend function;\nreturn f2();\nend function;\nprint f1();\n");
    const r2 = spawnSync(process.execPath, [CLI, "--magma", nested], { encoding: "utf8", timeout: WALL(60000) });
    assert.equal(r2.stdout, "7\n", r2.stderr);
    assert.equal(r2.status, 0);
    // (200 shallow functions declared before the deep one: every handler dropped at once, the depth checked at most
    // three times; Codex on #5585)
    const siblings = join(dir, "siblings.m");
    writeFileSync(siblings, "function f1()\nfunction f2()\n" + Array.from({ length: 200 }, (_, i) => `function spare${i}() return 0; end function;\n`).join("") +
      "function f3()\n" + "if true then\n".repeat(86) + "return 7;\n" + "end if;\n".repeat(86) + "end function;\nreturn f3();\nend function;\nreturn f2();\nend function;\nprint f1();\n");
    const r3 = spawnSync(process.execPath, [CLI, "--magma", siblings], { encoding: "utf8", timeout: WALL(60000) });
    assert.equal(r3.stdout, "7\n", r3.stderr);
    assert.equal(r3.status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a func< > recursing through $$ goes as deep as before frames: 600 calls print 7 (Codex on #5585)", () => {
  // (its calls through _m._call run its lambda there, its frame put by _call's handler: no wrapper frame per level)
  const { spawnSync } = require("node:child_process");
  const src = "f := func< n | n eq 0 select 7 else $$(n-1) >;\nprint f(600);\ng := func< n | n eq 0 select 1 div 0 else $$(n-1) >;\ng(2);\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^7\n/);
  // (its frames as before: one per call, outermost first, the error said in its body)
  assert.match(r.stdout, /g\(\n {4}n: 2\n\)\ng\(\n {4}n: 1\n\)\ng\(\n {4}n: 0\n\)\n>> g := func< n \| n eq 0 select 1 div 0 else \$\$\(n-1\) >;\n/);
});

test("printing a sequence over GF(4) looks for the field's name once, and a frame writes out only what it shows: counts, not times (#26449)", () => {
  // (each element's name search went through all names again, 8 ms each: a refusal in a function with a sequence of
  // 10000 entries was printed after minutes)
  const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const { spawnSync } = require("node:child_process");
  const dir = mkdtempSync(join(tmpdir(), "magma-frame-part-"));
  const f = join(dir, "frames.py");
  writeFileSync(f, [
    "import _magma as m",
    "a = m._sa.GF(4, 'a').gen()",
    "S = m.MSeq([a] * 500, m._ffwrap(a.parent()))",
    "n = {'find': 0, 'text': 0}",
    "def counted(k, f):",
    "    def g(*args):",
    "        n[k] += 1",
    "        return f(*args)",
    "    return g",
    "m._find_global_name = counted('find', m._find_global_name)",
    "m._ff_str = counted('text', m._ff_str)",
    "text = m._sprint_str(S)",
    "print(n, text.count(','))",
    "for v in (S, m.MSeq([S, S]), m.MTuple([1, S]), m.MList([S, 'x'])):",
    "    n['text'] = 0",
    "    s = m._frame_value(v)",
    "    print(n['text'] <= 120, len(s), s[:20])",
    "print(m._frame_value(m.MSeq([1, 2])), m._frame_value(m.MSeq(['a'] * 90)) == '[ ' + 'a, ' * 19 + 'a...')",
    "",
  ].join("\n"));
  const r = spawnSync(process.execPath, [CLI, f], { encoding: "utf8", timeout: WALL(60000) });
  rmSync(dir, { recursive: true });
  assert.equal(r.stdout, "{'find': 1, 'text': 500} 499\nTrue 63 [ $.1, $.1, $.1, $.1\nTrue 63 [ [ $.1, $.1, $.1, $\nTrue 63 <1, [ $.1, $.1, $.1,\nTrue 63 [* [ $.1, $.1, $.1, \n[ 1, 2 ] True\n", r.stderr);
});

test("a frame's argument is laid out as all of it is, though a matrix or a sequence comes only after what the frame shows", () => {
  // (Codex on #26466: cut to 60 members first, the tuple lost its space and the list wrapped as text)
  const { spawnSync } = require("node:child_process");
  const src = `f := function(s) return 1 div 0; end function;
f(<i eq 61 select Matrix(1,1,[2]) else i : i in [1..61]>);
f([*i eq 61 select [1] else i eq 15 select 10^40 else 1 : i in [1..61]*]);
`;
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.match(/^ {4}s: .*$/gm), [
    "    s: < 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,...",
    "    s: [* 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 100000000000000...",
  ]);
});
