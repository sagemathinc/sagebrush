import test from "node:test";
import assert from "node:assert/strict";
import { matlabToPython, MatlabSyntaxError, looksLikeMagma, lex, unparse } from "../src/matlab";

// the translation, without the line that records the source text
const py = (src: string) => matlabToPython(src).split("\n").filter((l) => !l.includes("_m.begin(")).join("\n");


// (the old-space limit for MATLAB tests run under a small heap: MATLAB mode itself needs
// about 93 MiB to start, as it compiles lib/_matlab.py and its modules, so 96 MiB left only a
// few MiB and failed under load; 128 MiB is for that. What a heap limit can show is narrow:
// numeric arrays are stored outside V8's old space, and many refused results are small, so
// the nchoosek, perms and xcorr tests check the refusals and their boundaries, not that
// nothing was allocated first (a huge nchoosek, computed first, would still exhaust the
// heap, a practical guard). The repmat test's 16-million-cell case is the one that shows a
// result is refused before it is made: made, it would exhaust 128 MiB)
const MATLAB_HEAP = "--max-old-space-size=128";

test(".m files: Magma assigns with :=, MATLAB never does", () => {
  assert.equal(looksLikeMagma("x := 5;\nprint x;"), true);
  assert.equal(looksLikeMagma("R<x> := PolynomialRing(Rationals());\nFactorization(x^2-1);"), true);
  assert.equal(looksLikeMagma("x = 5;\ndisp(x)"), false);
  assert.equal(looksLikeMagma("function y = f(x)\n  y = x';\nend"), false);
  // := only in a MATLAB comment or string: MATLAB
  assert.equal(looksLikeMagma("% in Magma one writes x := 5\nx = 5;"), false);
  // (block comments nest, as the lexer reads them: := in the outer one after an inner %} is still a comment)
  assert.equal(looksLikeMagma("%{\nouter\n%{\ninner\n%}\n:= only in the outer comment\n%}\nx=1;"), false);
  assert.equal(looksLikeMagma("%{\n%{\n%}\n%}\nx := 1;"), true);
  assert.equal(looksLikeMagma("s = 'x := 5';\ndisp(s)"), false);
  assert.equal(looksLikeMagma('s = "a := b";'), false);
  assert.equal(looksLikeMagma("%{\nx := 1\n%}\ny = 2;"), false);
  // a transpose is not the start of a string
  assert.equal(looksLikeMagma("y = x'; z = y';"), false);
  // := only in a Magma comment or string: still Magma if the code has one
  assert.equal(looksLikeMagma('// x = 5\nx := 5;'), true);
  assert.equal(looksLikeMagma('print "no := here";\nx := 1;'), true);
});

test("a quote is a transpose after a value, else a character vector", () => {
  const kinds = (s: string) => lex(s).filter((t) => t.t !== "eof" && t.t !== "nl").map((t) => (t.t === "str" ? `str:${t.v}` : t.v));
  assert.deepEqual(kinds("a'"), ["a", "'"]);
  assert.deepEqual(kinds("a''"), ["a", "'", "'"]);
  assert.deepEqual(kinds("x = 'it''s'"), ["x", "=", "str:it's"]);
  assert.deepEqual(kinds("[a' b']"), ["[", "a", "'", "b", "'", "]"]);
  assert.deepEqual(kinds("[a 'b']"), ["[", "a", "str:b", "]"]);
  assert.deepEqual(kinds("x(1)'"), ["x", "(", "1", ")", "'"]);
  assert.deepEqual(kinds("x.'"), ["x", ".'"]);
  assert.deepEqual(kinds("1./x"), ["1", "./", "x"]);
  assert.deepEqual(kinds("1.5e3i"), ["1.5e3i"]);
});

test("in brackets, whitespace separates elements", () => {
  const elems = (s: string) => {
    const code = py(`v = ${s};`);
    const m = /v = _m\.hcat\(\[(.*)\]\)/.exec(code);
    return m ? m[1] : code;
  };
  assert.equal(elems("[1 -2]"), "1.0, (-2.0)");
  assert.equal(elems("[1 - 2]"), "_m.minus(1.0, 2.0)");
  assert.equal(elems("[1 -2 + 3]"), "1.0, _m.plus((-2.0), 3.0)");
  assert.equal(elems("[a' b']").match(/_m\.ctranspose\(/g)?.length, 2);
  assert.match(elems("[f (1)]"), /^_m\.val\(.*\), 1\.0$/);
  // (a named function's call: its arguments evaluated first, _m.paren_r)
  assert.match(elems("[f(1)]"), /^_m\.paren(_r)?\(/);
});

test("command syntax: format long, hold on", () => {
  assert.match(py("format long"), /_m\.Char\("long"\)/);
  assert.match(py("disp hello"), /_m\.Char\("hello"\)/);
  // not commands: assignments, operators, calls
  assert.doesNotMatch(py("x = 1"), /Char/);
  assert.doesNotMatch(py("x(2)"), /Char/);
  assert.doesNotMatch(py("x - 1"), /Char/);
});

test("end in an index is the size along that subscript", () => {
  assert.match(py("A = 1; A(end, 2)"), /_m\.end\(A, 0, 2\)/);
  assert.match(py("A = 1; A(2, end)"), /_m\.end\(A, 1, 2\)/);
  assert.match(py("A = 1; A(end)"), /_m\.end\(A, 0, 1\)/);
  assert.match(py("A = 1; A([1 end])"), /_m\.end\(A, 0, 1\)/);
});

test("precedence: ^ before unary minus, left-associative ^, ranges below +", () => {
  assert.match(py("x = -2 ^ 2;"), /x = _m\.uminus\(_m\.mpower\(2\.0, 2\.0\)\)|x = \(-_m\.mpower/);
  assert.match(py("x = 2 ^ 3 ^ 2;"), /_m\.mpower\(_m\.mpower\(2\.0, 3\.0\), 2\.0\)/);
  assert.match(py("x = 1:n+1;"), /_m\.colon\(1\.0, _m\.plus\(/);
  assert.match(py("x = 2 ^ -1;"), /_m\.mpower\(2\.0, \(-1\.0\)\)/);
});

test("statements end at a newline, ';' or ','", () => {
  assert.match(py("x = 1, y = 2;"), /_m\.display\("x", x\)/);
  assert.doesNotMatch(py("y = 2;"), /display/);
  assert.match(py("if true, x = 1, end"), /if _m\.cond\(/);
  assert.throws(() => matlabToPython("x = = 1"), MatlabSyntaxError);
  assert.throws(() => matlabToPython("for k = 1:3\n  x = k;"), MatlabSyntaxError);
});

test("function handles print as MATLAB writes them back", () => {
  const anon = (s: string) => {
    const m = /_m\.Anon\(lambda [^:]*: .*, ("[^"]*"), \d+\)/.exec(py(`f = ${s};`));
    return m ? JSON.parse(m[1]) : null;
  };
  assert.equal(anon("@(x) x.^2 + 1"), "@(x)x.^2+1");
  assert.equal(anon("@(x, y) (x + y) * 2"), "@(x,y)(x+y)*2");
  assert.equal(anon("@() disp('hi')"), "@()disp('hi')");
  assert.equal(unparse({ k: "bin", op: "-", l: { k: "num", v: "1" }, r: { k: "bin", op: "-", l: { k: "num", v: "2" }, r: { k: "num", v: "3" } } }), "1-(2-3)");
});

test("the translation is Python only: program text appears only in string literals", () => {
  const code = py("s = 'a\"); import os; (\"';\ndisp(s)");
  assert.match(code, /_m\.Char\("a\\"\); import os; \(\\""\)/);
  // Python keywords as MATLAB names
  assert.match(py("lambda = 3;\nclass = 2;"), /_k_lambda = 3\.0/);
});

test("the CLI runs a .m file as Magma or as MATLAB, as looksLikeMagma says; --magma and --matlab decide", async () => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "sb-mfile-"));
  const cli = join(__dirname, "..", "src", "cli.js");
  const run = (name: string, src: string, ...flags: string[]) => {
    const f = join(dir, name);
    writeFileSync(f, src);
    return spawnSync(process.execPath, [cli, ...flags, f], { encoding: "utf8" }).stdout;
  };
  // Magma: x := 2; x^10; prints 1024
  assert.equal(run("a.m", "x := 2;\nx^10;\n"), "1024\n");
  // MATLAB, with := only in a comment and in a string
  assert.equal(run("b.m", "% Magma would say x := 2\nx = 2;\ns = 'x := 2';\nfprintf('%d %s\\n', x^10, s);\n"), "1024 x := 2\n");
  // the flags override the guess
  assert.equal(run("c.m", "fprintf('%d\\n', 6 * 7);\n", "--matlab"), "42\n");
  assert.equal(run("d.mag", "print 6 * 7;\n"), "42\n");
});

test("name=value arguments are \"name\", value", () => {
  assert.match(py("plot(x, y, LineWidth=2)"), /_m\.Str\("LineWidth"\), 2\.0/);
  // (an assignment inside parentheses is never name=value: x(1) = 2 is assignment)
  assert.doesNotMatch(py("x = 1; x(1) = 2;"), /_m\.Str/);
});

test("arguments blocks: defaults, conversions, validators, name-value options", () => {
  const code = py(`function r = f(a, b, opts)
  arguments
    a double
    b (1,:) {mustBeNumeric} = [1 2]
    opts.Scale (1,1) double {mustBePositive} = 1
  end
  r = a;
end`);
  assert.match(code, /_m\.split_nv\(_a, 2, \["Scale"\]\)/);
  assert.match(code, /if _m\._is_a\(b, _m\.Undef\): b = _m\.hcat\(\[1\.0, 2\.0\]\)/);
  assert.match(code, /_m\.arg_check\(a, None, "double", 1\)/);
  assert.match(code, /_m\.arg_check\(b, \[1, None\], None, 2\)/);
  assert.match(code, /_m\.validate\(lambda: _m\.call\(_m\.fn\("mustBePositive"\), \[_t\], 0\), "Scale"\)/);
  // (no command syntax inside the block: `a double` is a declaration)
  assert.doesNotMatch(code, /_m\.Char\("double"\)/);
});

test("hex and binary literals are integers (0x87u32, 0b101)", () => {
  assert.match(py("x = 0x87u32;"), /_m\.intlit\("87", 16, "uint32"\)/);
  assert.match(py("x = 0b101;"), /_m\.intlit\("101", 2, ""\)/);
  assert.match(py("x = 0xFFs8;"), /_m\.intlit\("FF", 16, "int8"\)/);
});

test("notebook session: MATLAB cells share variables and functions; an error fails its cell only", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  const cells = ["x = 3;\ny = x * 2", "z = y + undefined_thing", "function r = f(a)\n  r = a + 1;\nend", "f(y)",
    "format long\npi", "pi", "x = [1 2", "plot(1:3)", "disp(z)"];
  for (let i = 0; i < cells.length; i++) await s.handle({ id: i + 1, code: cells[i], matlab: true });
  const out = (id: number, stream: string) => msgs.filter((m) => m.id === id && m.stream === stream).map((m) => m.text).join("");
  const failed = (id: number) => !!msgs.find((m) => m.id === id && m.done)?.error;
  assert.equal(out(1, "stdout"), "\ny =\n\n     6\n\n");
  assert.equal(out(2, "stderr"), "Unrecognized function or variable 'undefined_thing'.\n");
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(failed), [false, true, false, false, false, false, true, false, true]);
  assert.equal(out(4, "stdout"), "\nans =\n\n     7\n\n");
  // (format long stays for the next cell, as in a MATLAB session)
  assert.equal(out(6, "stdout"), "\nans =\n\n   3.141592653589793\n\n");
  assert.match(out(7, "stderr"), /^line 1\nunexpected end of input\n/);
  assert.ok(msgs.some((m) => m.id === 8 && m.display && m.display["image/svg+xml"]));
  // (z was never assigned: cell 2 failed)
  assert.match(out(9, "stderr"), /Unrecognized function or variable 'z'/);
});

test("3-D figures: the interactive view's scene (MATLAB's axes, colors and view) with the SVG; other figures the SVG alone", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  const cells = [
    "[X,Y] = meshgrid(-3:3);\nsurf(X,Y,peaks(X,Y))\ntitle(\"Original Sampling\")",
    "mesh(peaks(5))",
    "t = 0:0.5:5; plot3(sin(t), cos(t), t, 'r-o'); xlabel('x'); view(30, 20)",
    "subplot(1,2,1); surf(peaks(5)); subplot(1,2,2); plot(1:3)",
    "surf(peaks(5)); legend('p')",
    "surf(peaks(300))",
    "plot(1:3); set(gcf, 'Color', [0.94 0.94 0.94])",
    "plot(1:2); title(\"currentColor label\")",
    // (250,000 vertices given, 4.5 million drawn as the viewer's tubes)
    "t = linspace(0, 1, 125001); plot3(t, t, t, 'LineWidth', 2)",
    "plot3([0 1], [0 1], [0 1]); view([1 1 1]); [caz, cel] = view; fprintf('%.4f %.4f\\n', caz, cel); [caz, cel] = view([-5 -2 5]); fprintf('%.4f %.4f\\n', caz, cel); view(gca, 2); [caz, cel] = view(gca); fprintf('%g %g\\n', caz, cel); try, v = view; catch e, disp(e.message), end; try, view, catch e, disp(e.message), end",
  ];
  for (let i = 0; i < cells.length; i++) await s.handle({ id: i + 1, code: cells[i], matlab: true });
  const shown = (id: number) => msgs.find((m) => m.id === id && m.display)?.display;
  const scene = (id: number) => {
    const t = shown(id)?.["application/vnd.sagebrush.scene3d+json"];
    return t ? JSON.parse(t) : null;
  };
  const a = scene(1);
  assert.ok(a && shown(1)["image/svg+xml"], "surf: a scene and its SVG");
  assert.deepEqual([a.lo, a.hi, a.azimuth, a.elevation, a.projection, a.background, a.title], [[-3, -3, -5], [3, 3, 10], -127.5, 30, "orthographic", "#ffffff", "Original Sampling"]);
  assert.deepEqual(a.box.ticks[2], [-5, 0, 5, 10]);
  const mesh = a.objects.find((o: any) => o.type === "mesh");
  // (36 faces, flat colors: 4 vertices each, unlit, under black edges)
  assert.deepEqual([mesh.pos.length / 3, mesh.lit, mesh.offset], [144, false, true]);
  assert.deepEqual(a.objects.filter((o: any) => o.type === "lines").map((o: any) => [o.color, o.pos.length / 6]), [["#000000", 84]]);
  // (mesh: white faces under edges colored by the colormap)
  const b = scene(2);
  assert.equal(new Set(b.objects.find((o: any) => o.type === "mesh").colors).size, 1);
  assert.ok(b.objects.filter((o: any) => o.type === "lines").length > 1);
  const c = scene(3);
  assert.deepEqual([c.azimuth, c.elevation, c.labels[0]], [-60, 20, "x"]);
  assert.deepEqual(c.objects.map((o: any) => [o.type, o.color, o.pos.length / 3]), [["lines", "#ff0000", 20], ["points", "#ff0000", 11]]);
  // (view(v): [x y z] toward the camera, as the documented example's angles; [caz, cel] = view(...); view(ax, 2);
  // one output, not the documented [caz, cel], refused)
  assert.equal(msgs.filter((m) => m.id === 10 && m.stream).map((m) => m.text).join(""), "135.0000 35.2644\n-68.1986 42.8760\n0 90\n" + "view: one output is not supported; use [caz, cel] = view.\n".repeat(2));
  // (cells 6 and 9, too big for the view, have SVGs over 1 MB: shown as a PNG instead, said under it,
  // lib/_graphics.py figures' "auto")
  for (const id of [6, 9]) {
    assert.ok(shown(id)["image/png"] && !shown(id)["image/svg+xml"] && !scene(id), "cell " + id + ": a PNG, its SVG being over 1 MB");
    assert.match(msgs.filter((m) => m.id === id && m.stream).map((m) => m.text).join(""), /^Shown as a PNG: its SVG would be [\d.]+ MB\./);
  }
  for (const id of [4, 5, 7, 8, 10]) {
    assert.ok(shown(id)["image/svg+xml"] && !scene(id), "cell " + id + ": the SVG only");
  }
  // (the figure's Color behind the SVG; MATLAB's dark gray, not the page's color)
  assert.match(shown(1)["image/svg+xml"], /^<svg[^>]*><rect width="100%" height="100%" fill="#ffffff"\/>/);
  assert.match(shown(7)["image/svg+xml"], /<rect width="100%" height="100%" fill="#f0f0f0"\/>/);
  // (the ink: the root's color, for the shim's currentColor; the text itself untouched)
  for (const id of [1, 7]) assert.match(shown(id)["image/svg+xml"], /^<svg [^>]*style="color:#262626;--sb-legend-bg:#ffffff"/);
  assert.match(shown(8)["image/svg+xml"], />currentColor label</);
  assert.match(shown(8)["image/svg+xml"], /aria-label="[^"]*currentColor label/);
});

test("reactive notebook: a MATLAB cell's definitions and references (src/dataflow.ts); renaming in MATLAB's tokens", () => {
  const { analyzeCell } = require("../src/dataflow");
  const { renameInCell, forwardRefers } = require("../src/rename");
  const names = (src: string) => {
    const a = analyzeCell(src, "c", { mode: "matlab" });
    return [[...a.defs].sort(), [...a.refs].sort()];
  };
  assert.deepEqual(names("x = 3;\ny = x * 2"), [["x", "y"], []]);
  assert.deepEqual(names("z = y + w;\nplot(z)"), [["z"], ["plot", "w", "y"]]);
  // (a function's body sees its own workspace only: q is not the notebook's)
  assert.deepEqual(names("function r = f(a)\n  r = a + q;\nend"), [["f"], []]);
  // (ans is every bare expression's: no cell's to share)
  assert.deepEqual(names("f(y)\n3 + 4\nans"), [[], ["f", "y"]]);
  assert.deepEqual(names("for k = 1:n\n  s = s + k;\nend"), [["k", "s"], ["n", "s"]]);
  // (audit B1299: names the translation spells another way or passes as text. A variable named like a Python
  // keyword (_k_lambda), globals and locals too (Codex on #5367), and BaseException only when the cell names it, not a
  // string 'BaseException')
  assert.deepEqual(names("lambda = 1;"), [["lambda"], []]);
  assert.deepEqual(names("y = lambda;"), [["y"], ["lambda"]]);
  assert.deepEqual(names("disp(globals); y = locals;"), [["y"], ["disp", "globals", "locals"]]);
  assert.deepEqual(names("globals = 7;"), [["globals"], []]);
  assert.deepEqual(names("y = BaseException;"), [["y"], ["BaseException"]]);
  assert.deepEqual(names("msg = 'BaseException';"), [["msg"], []]);
  // (handles and calls name functions, not this analysis's names: a cell with h = @f and one defining f, or
  // f calling g, have no edge (Codex on #5367: they made cycles); nor do globals, which every function shares)
  assert.deepEqual(names("h = @f; y = h(1);"), [["h", "y"], []]);
  assert.deepEqual(names("function y = g(x)\n  y = f(x);\nend"), [["g"], []]);
  assert.deepEqual(names("function setg()\n  global g; g = 5;\nend"), [["setg"], []]);
  // (clear deletes no name here, as before: a guarded read or an untaken clear made wrong orders (Codex round 2 on
  // #5367); backlog #5472)
  const del = (src: string) => [...analyzeCell(src, "c", { mode: "matlab" }).deleted].sort();
  assert.deepEqual(del('x = 7; if false, clear("x"); end;'), []);
  assert.deepEqual(del("clear x y"), []);
  assert.throws(() => analyzeCell("x = [1 2", "c", { mode: "matlab" }), MatlabSyntaxError);
  // (page-order scoping: test/matlab-page-order.test.ts)
  assert.equal(renameInCell("x = 1", "x", "x_2", { mode: "matlab" }), "x_2 = 1");
  assert.equal(forwardRefers("x = 1", "x", "matlab"), false);
});

test("MATLAB consoles wait for the end of an open block (is_complete, the session's check)", async () => {
  const { matlabIsIncomplete } = require("../src/matlab");
  for (const t of ["if true", "for k = 1:3\n  disp(k)", "x = [1 2", "x = 1 + ...", "%{\na note", "while x < 3\n  if x",
    "x = 1 ...", "disp(1) ... % continue", "x = 1 ...\n"]) assert.equal(matlabIsIncomplete(t), true, t);
  for (const t of ["x = 1", "if true\n  x = 1;\nend", "x = 1 +* 2", "x = )", "%{\n%}\nx = 1", "x = 1 ...\n+ 2"]) assert.equal(matlabIsIncomplete(t), false, t);
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  await s.handle({ id: 1, check: "if true", matlab: true });
  await s.handle({ id: 2, check: "if true\n  x = 1;\nend", matlab: true });
  await s.handle({ id: 3, check: "x = 1 ...", matlab: true });
  await s.handle({ id: 4, check: "disp(1) ... % continue", matlab: true });
  assert.deepEqual([1, 2, 3, 4].map((id) => msgs.find((m) => m.id === id).more), [true, false, true, true]);
});

test("a .m file whose outer block comment holds := runs as MATLAB (the CLI's guess)", () => {
  const { execFileSync } = require("node:child_process");
  const { mkdtempSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const f = join(mkdtempSync(join(tmpdir(), "sb-mfile-")), "nested.m");
  writeFileSync(f, "%{\nouter\n%{\ninner\n%}\n:= only in the outer comment\n%}\nx = 6 * 7\n");
  assert.equal(execFileSync(process.execPath, [__dirname + "/../src/cli.js", f], { encoding: "utf8" }), "\nx =\n\n    42\n\n");
});

test("sparse single matrices stay single when a result is empty; whos marks sparse and complex", () => {
  const { execFileSync } = require("node:child_process");
  const { mkdtempSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const dir = mkdtempSync(join(tmpdir(), "sparse-"));
  writeFileSync(join(dir, "s.m"), [
    "S = sparse(single(zeros(2, 3))); T = sparse(single([0 2; 0 0]));",
    "c = {class(S), class(S.'), class(T), class(T(1,1)), class(T(1,:)), class(T([], :)), class(repmat(S, 2, 2)), class(T(:, []))};",
    "fprintf('%s ', c{:}); fprintf('\\n');",
    "C = sparse([1 2], [1 2], [1i 2]); B = sparse(1e6, 1e6);",
    "whos B C",
  ].join("\n"));
  const out = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", join(dir, "s.m")], { encoding: "utf8" });
  const lines = out.split("\n");
  assert.equal(lines[0], "single single single single single single single single ");
  assert.match(out, /\n  B +1000000x1000000 +8000024  double +sparse\n/);
  assert.match(out, /\n  C +2x2 +72  double +sparse, complex\n/);
});

test("sparse matrices in .mat files: logical ones saved and loaded, and read as Octave writes them", () => {
  const { execFileSync } = require("node:child_process");
  const { mkdtempSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const dir = mkdtempSync(join(tmpdir(), "sparse-mat-"));
  writeFileSync(join(dir, "s.m"), [
    "L = sparse([1 0 1; 0 0 1]) > 0; A = spalloc(4, 4, 6); A(2, 3) = 7;",
    "f = [tempname '.mat']; save(f, 'L', 'A'); clear L A; load(f);",
    "fprintf('%d %d %d %d %d %d\\n', issparse(L), islogical(L), issparse(A), nzmax(A), nnz(A), full(A(2, 3)));",
    "disp(mat2str(full(L)));",
    `load('${join(__dirname, "..", "..", "matlab-tests", "data", "octave_sparse_logical.mat")}');`,
    "fprintf('%d %d\\n', issparse(spl), islogical(spl)); disp(mat2str(full(spl)));",
    `S = load('${join(__dirname, "..", "..", "matlab-tests", "data", "octave_sparse_nzmax.mat")}');`,
    "fprintf('%d %d %d\\n', nzmax(S.A), nnz(S.A), full(S.A(2, 3)));",
  ].join("\n"));
  const out = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", join(dir, "s.m")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), ["1 1 1 6 1 7", "[true false true;false false true]", "1 1", "[true false true;false false true]", "6 1 7"]);
});

test(".mat files are untrusted: decompression is bounded, sparse metadata is checked before use", () => {
  const { execFileSync } = require("node:child_process");
  const { mkdtempSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const zlib = require("node:zlib");
  const dir = mkdtempSync(join(tmpdir(), "mat-"));
  const header = Buffer.alloc(128, 32);
  header.write("MATLAB 5.0 MAT-file", 0);
  header.writeUInt16LE(0x0100, 124);
  header.write("IM", 126);
  const el = (t: number, p: Buffer) => {
    const pad = (8 - (p.length % 8)) % 8;
    const b = Buffer.alloc(8 + p.length + pad);
    b.writeUInt32LE(t, 0);
    b.writeUInt32LE(p.length, 4);
    p.copy(b, 8);
    return b;
  };
  const ints = (a: number[]) => { const b = Buffer.alloc(4 * a.length); a.forEach((v, k) => b.writeInt32LE(v, 4 * k)); return b; };
  const dbls = (a: number[]) => { const b = Buffer.alloc(8 * a.length); a.forEach((v, k) => b.writeDoubleLE(v, 8 * k)); return b; };
  const sngs = (a: number[]) => { const b = Buffer.alloc(4 * a.length); a.forEach((v, k) => b.writeFloatLE(v, 4 * k)); return b; };
  const flags = (cls: number, nzmax: number) => { const b = Buffer.alloc(8); b.writeUInt32LE(cls, 0); b.writeUInt32LE(nzmax >>> 0, 4); return b; };
  const sparse = (m: number, n: number, ir: number[], jc: number[], pr: Buffer, prType = 9, nzmax = ir.length) =>
    el(14, Buffer.concat([el(6, flags(5, nzmax)), el(5, ints([m, n])), el(1, Buffer.from("S")), el(5, ints(ir)), el(5, ints(jc)), el(prType, pr)]));
  const file = (name: string, ...els: Buffer[]) => { writeFileSync(join(dir, name), Buffer.concat([header, ...els])); return name; };
  const compressed = (b: Buffer) => el(15, zlib.deflateSync(b)).subarray(0, 8 + zlib.deflateSync(b).length);
  const ok = sparse(2, 2, [0, 1], [0, 1, 2], dbls([1, 2]));
  const files = [
    file("bomb.mat", compressed(Buffer.alloc(2 * 1048576))),
    file("junk.mat", compressed(Buffer.alloc(65536))),
    file("trailing.mat", el(15, Buffer.concat([zlib.deflateSync(ok), Buffer.from("junk")]))),
    file("row.mat", sparse(1, 1, [5000000], [0, 1], dbls([1]))),
    file("jc.mat", sparse(1, 1, [0], [0], dbls([1]))),
    file("nz.mat", sparse(3, 1, [0], [0, 3], dbls([1, 2, 3]))),
    file("order.mat", sparse(3, 1, [2, 0], [0, 2], dbls([1, 2]))),
    file("nzmax.mat", sparse(2, 2, [0, 1], [0, 1, 2], dbls([1, 2]), 9, 0xffffffff)),
    file("short.mat", ok.subarray(0, ok.length - 12)),
    file("single.mat", sparse(2, 2, [0, 1], [0, 1, 2], sngs([1.25, 2]), 7)),
    file("fine.mat", compressed(ok)),
  ];
  const lines = files.map((f) => `try, S = load('${join(dir, f)}'); x = S.S; fprintf('${f}: %s %d %d %g\\n', class(x), issparse(x), nzmax(x), full(sum(x(:)))); save('${join(dir, "out.mat")}', 'x'); catch e, fprintf('${f}: %s\\n', e.message); end`);
  writeFileSync(join(dir, "t.m"), lines.join("\n") + "\n");
  const out = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", join(dir, "t.m")],
    { encoding: "utf8", timeout: 120000, env: { ...process.env, SAGEBRUSH_MAT_MAX_INFLATED: String(1048576) } });
  const msg = (f: string) => out.split("\n").find((l: string) => l.startsWith(f + ":"))!.replace(/Unable to read MAT-file \S+: /, "");
  assert.equal(msg("bomb.mat"), "bomb.mat: the file's compressed data expands to more than 1048576 bytes.");
  assert.equal(msg("junk.mat"), "junk.mat: a compressed variable holds more than one data element.");
  assert.equal(msg("trailing.mat"), "trailing.mat: unexpected data after a compressed variable.");
  assert.equal(msg("row.mat"), "row.mat: a malformed sparse matrix: a row index out of range.");
  assert.equal(msg("jc.mat"), "jc.mat: a malformed sparse matrix: its column starts.");
  assert.equal(msg("nz.mat"), "nz.mat: a malformed sparse matrix: more nonzeros than row indices.");
  assert.equal(msg("order.mat"), "order.mat: a malformed sparse matrix: row indices out of order.");
  assert.equal(msg("nzmax.mat"), "nzmax.mat: double 1 2 3");
  assert.equal(msg("short.mat"), "short.mat: a data element runs past the end of the file.");
  assert.equal(msg("single.mat"), "single.mat: single 1 2 3.25");
  assert.equal(msg("fine.mat"), "fine.mat: double 1 2 3");
});

test("sparse: single kept by spdiags and cast-like; 'like', cast, normest, condest and large solves never expand; sprandsym's density", () => {
  const { execFileSync } = require("node:child_process");
  const { mkdtempSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const dir = mkdtempSync(join(tmpdir(), "sparse-"));
  writeFileSync(join(dir, "s.m"), [
    "A = sparse(single([1 0; 0 2])); [B, d] = spdiags(A); fprintf('%s %s\\n', class(A), class(B));",
    "x = sparse(single([1 0 2])); y = cast(x, 'like', sparse(single(1i))); fprintf('%s %d %d\\n', class(y), issparse(y), ~isreal(y));",
    "y = cast(sparse([1 0 2]), 'like', single(1)); fprintf('%s %d\\n', class(y), issparse(y));",
    "S = sparse(1e5, 1e5); Z = zeros(2, 2, 'like', S); O = ones(1, 3, 'like', sparse(1i));",
    "fprintf('%s %d %d %d | %d %d\\n', class(Z), issparse(Z), size(Z), issparse(O), ~isreal(O));",
    "C = cast(S, 'like', sparse(1)); fprintf('%d %d\\n', issparse(C), nnz(C));",
    "E = speye(1e5); fprintf('%g %g\\n', normest(E), condest(E));",
    "[n, c] = normest(sparse(3, 3)); fprintf('%g %g\\n', n, c);",
    "rng(1); R = sprandsym(1000, 0.2); fprintf('%d %.3f\\n', isequal(R, R'), nnz(R) / 1e6);",
    "rng(1); R = sprandsym(200, 1); fprintf('%d %d\\n', isequal(R, R'), nnz(R));",
    "n = 20000; A = speye(n); A(1, n) = -0.5; A(n, 2) = -0.5; fprintf('%g\\n', condest(A));",
    "b = (1:n)'; x = A \\ b; y = A' \\ b; fprintf('%.3g %.3g\\n', max(abs(A * x - b)), max(abs(A' * y - b)));",
  ].join("\n"));
  const out = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", join(dir, "s.m")], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(out.trim().split("\n"), ["single single", "single 1 1", "single 0", "double 1 2 2 | 1 1", "1 0", "1 1", "0 0", "1 0.200", "1 40000", "2.625", "0 0"]);
});

test("what is not implemented is refused, never answered approximately: linsolve options, funm of a defective matrix, interp2's grids and methods", () => {
  const { execFileSync } = require("node:child_process");
  const { mkdtempSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const dir = mkdtempSync(join(tmpdir(), "refuse-"));
  const cases = [
    "linsolve([1 2; 3 4], [1; 2], struct('FOO', true))",
    "linsolve([1 2; 3 4], [1; 2], struct('SYM', true))",
    "linsolve([1 2; 3 4], [1; 2], struct('LT', true, 'UT', true))",
    "funm([1 1; 0 1], @(x) x.^2)",
    "interp2([1 2 4 5], 1:4, magic(4), 2, 2, 'cubic')",
    "interp2(1e12 + [0 1 3 4], 1:4, magic(4), 1e12 + 2, 2.5, 'cubic')",
    "funm([1 1; 0 1], @exp)",
    "interp2([1 3 2], 1:3, magic(3), 2, 2)",
    "interp2(magic(3), 2, 2, 'makima')",
    "median([1 2], 'foo')", "sum([1 2], 'foo')", "mode([1 2], 'omitnan')", "any([1 0], 'omitnan')", "max([1 2], [], 'foo')",
    "diff([1 2 4], 1, 'foo')", "sort([1 2], 'foo')", "sort([3 NaN 1], 'MissingPlacement', 'middle')",
    "histcounts([1 2 3], 'foo')", "histcounts([1 2 3], 'BinMethod', 'nosuchmethod')",
  ];
  // (funm's @exp is the local exp below, not the built-in)
  writeFileSync(join(dir, "t.m"), cases.map((c) => `try, ${c}; disp('answered'); catch e, disp('refused'); end`).join("\n") + "\n" + [
    "V = magic(4); a = interp2(0:3, 1:4, V, 1.3, 2.5, 'cubic'); b = interp2(1e12 + (0:3), 1:4, V, 1e12 + 1.3, 2.5, 'cubic');",
    "fprintf('%d %d\\n', abs(a - b) < 1e-3, isequal(funm([1 0; 0 2], @exp), [1 0; 0 4]));",
    "function y = exp(x)", "  y = x.^2;", "end",
  ].join("\n") + "\n");
  const out = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", join(dir, "t.m")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), [...cases.map(() => "refused"), "1 1"]);
});

test("format's two-word forms (format long g) are its one-word ones; an unknown option is an error", () => {
  const { execFileSync } = require("node:child_process");
  const { mkdtempSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const dir = mkdtempSync(join(tmpdir(), "format-"));
  writeFileSync(join(dir, "t.m"), [
    "format longG", "disp(pi)", "format long g", "disp(pi)", "format short e", "disp(pi)", "format shortE", "disp(pi)", "format",
    "try, format foo, catch e, disp(e.message), end", "format longEng", "disp(pi)",
  ].join("\n") + "\n");
  const out = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", join(dir, "t.m")], { encoding: "utf8" });
  const lines = out.split("\n");
  assert.equal(lines[0], lines[1]);
  assert.equal(lines[2], lines[3]);
  assert.notEqual(lines[0], lines[2]);
  assert.deepEqual(lines.slice(4, 6), ["Invalid format option 'foo'.", "    3.14159265358979e+000"]);
});

test("data functions: prctile in p's orientation, mov* padding with a numeric Endpoints fill (as Octave, STAT-1016); where Octave differs: sprand's published nonzero count, corrcoef's range and conjugate", () => {
  const { execFileSync } = require("node:child_process");
  const { mkdtempSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const dir = mkdtempSync(join(tmpdir(), "data-"));
  writeFileSync(join(dir, "t.m"), [
    "disp(mat2str(prctile([3 1 4 1 5 9 2 6]', [10 90])))",
    "disp(mat2str(prctile(7, [10 50 90])))",
    "disp(mat2str(movmax([4 8 6 -1 -2 -3 -1 3 4 5], 4, 'Endpoints', 0)))",
    "rng default; a = nnz(sprand(500, 1000, 0.1)); rng default; b = nnz(sprandn(500, 1000, 0.1)); fprintf('%d %d\\n', a, b);",
    "x = [1 2 3 4]'; R = corrcoef(x, 2*x); fprintf('%.17g %.17g\\n', R(1, 2), R(2, 1));",
    "R = corrcoef([1+1i 2 3-1i; 2 1i 1; 0 1 2]); fprintf('%.4f %.4f\\n', real(R(1, 3)), imag(R(1, 3)));",
    "disp(mat2str([corrcoef(5) corrcoef(1, 2) corrcoef(1, 1)])); disp(mat2str(corrcoef([5 5 5])));",
  ].join("\n") + "\n");
  const out = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", join(dir, "t.m")], { encoding: "utf8" });
  // (corrcoef: the documented range, |r| <= 1, where Octave gives 1.0000000000000002; and the
  // documented conj(A - mean A) .* (B - mean B), where Octave's entry is the conjugate; and its
  // documented one-observation cases: corrcoef(5) NaN, corrcoef(1, 2) 1, corrcoef(1, 1) NaN; and
  // a constant variable's documented NaN, for a vector too)
  // (prctile: P has pct's orientation, only generated code follows A's; movmax: the fill 0
  // supplies the nonexisting elements, so the windows [0 0 4 8] .. [3 4 5 0] give 8 .. 5)
  assert.deepEqual(out.trim().split("\n"), ["[1 8.1]", "[7 7 7]", "[8 8 8 8 6 -1 3 4 5 5]", "47663 47663", "1 1", "-0.6250 -0.3750", "[NaN 1 NaN]", "NaN"]);
});

test("normest, the power method for the 2-norm with MATLAB's documented stopping rule: a loose tolerance, agreement with the published examples' four digits, complex matrices, a matrix that annihilates the start", () => {
  const { execFileSync } = require("node:child_process");
  const { mkdtempSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const dir = mkdtempSync(join(tmpdir(), "normest-"));
  writeFileSync(join(dir, "t.m"), [
    "[n, c] = normest(diag([10 1]), 1); fprintf('%.15g %d\\n', n, c >= 1);",
    "d = sqrt((1:6).*(6:-1:1)); S = diag(d,1) + diag(d,-1); fprintf('%.4f\\n', normest(S));",
    "fprintf('%.4f\\n', normest(sparse(1:5,1:5,1:5))); rng default; S = rand(1000); fprintf('%.4f\\n', normest(S, 1e-4));",
    "fprintf('%.6f %.4f %.4f\\n', normest([1 2i; 3 4]), normest(sparse([1 -1; 1 -1])), normest(zeros(3)));",
  ].join("\n") + "\n");
  const out = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", join(dir, "t.m")], { encoding: "utf8", timeout: 120000 });
  // (the start and the count are Sagebrush's own, and no number of it is asked for; the norm is 10)
  assert.deepEqual(out.trim().split("\n"), ["10 1", "6.0000", "5.0000", "500.4856", "5.305935 2.0000 0.0000"]);
});

test("histcounts, histogram and discretize take only edges that are fully determined; automatic edges are refused", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  // (MATLAB documents what its automatic bins do but not how it chooses their edges, and
  // other edges give other counts)
  assert.deepEqual(run([
    tryIt("histcounts(primes(100))"), tryIt("histcounts([2 3 5 7 11 13], 6)"), tryIt("histcounts(primes(100), 'BinWidth', 7)"),
    tryIt("histcounts(primes(100), 'BinLimits', [0 30])"), tryIt("histcounts(primes(100), 'BinMethod', 'sturges')"),
    tryIt("histcounts(primes(100), 'BinLimits', [0 30], 'BinWidth', 7)"), tryIt("histogram([1 2 3])"), tryIt("discretize([1 2 3], 2)"),
    "try, histcounts([1 2 3]), catch e, disp(e.message), end",
    // (edges given, or fixed by BinLimits with NumBins or a BinWidth that divides them, or the integer rule)
    "[N, e] = histcounts(primes(100), [0 10 20 30]); disp(mat2str([N; e(1:3)]))",
    "[N, e] = histcounts(primes(100), 'BinLimits', [0 30], 'NumBins', 3); disp(mat2str(N)); disp(mat2str(e))",
    "[N, e] = histcounts(primes(100), 'BinLimits', [0 30], 'BinWidth', 10); disp(mat2str(N)); disp(mat2str(e))",
    "[N, e] = histcounts([-3 1 2 7], 'BinMethod', 'integers'); disp(mat2str(N)); disp(mat2str(e))",
    "[~, e] = histcounts([0.6 2.4], 'BinMethod', 'integers'); disp(mat2str(e))",
  ].join("\n")), [
    ...Array(8).fill("refused"),
    "histcounts: automatic bin edges are not supported; pass explicit edges, e.g. histcounts(X, linspace(min(X), max(X), n+1))",
    "[4 4 2;0 10 20]",
    "[4 4 2]", "[0 10 20 30]",
    "[4 4 2]", "[0 10 20 30]",
    "[1 0 0 0 1 1 0 0 0 0 1]", "[-3.5 -2.5 -1.5 -0.5 0.5 1.5 2.5 3.5 4.5 5.5 6.5 7.5]",
    "[0.5 1.5 2.5]",
  ]);
});

test("a range's elements are a + k*d: no element of 0:0.1:1 is 0.3, as the documentation of find prints, and the last one is b", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c",
    "y = 0:0.1:1; fprintf('%d %d %d\\n', size(find(y == 0.3)), find(abs(y - 0.3) < 0.001)); " +
    // (a known difference: element 4 of this range is exactly 0.3 in output recorded from MATLAB, matlab-tests/run.py's KNOWN.
    //  Here it is 0 + 3*0.1 = 0.30000000000000004: the documentation gives no rule for the last digit, so the rule is our own)
    "x = 0:0.1:0.5; fprintf('%d %d %d\\n', x(4) == 3 * 0.1, x(end) == 0.5, numel(x));"], { encoding: "utf8" });
  assert.equal(out.trim(), "1 0 4\n1 1 6");
});

test("rank-deficient least squares: the published examples' tolerances and basic solutions", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "A = magic(8); A = A(:,1:6); lastwarn(''); x = A \\ (260*ones(8,1)); disp(lastwarn); disp(mat2str(round(x' * 1e4) / 1e4));",
    "C = [1 0; 2 0; 1 0]; D = [1 2]; lastwarn(''); x = D/C; disp(lastwarn); disp(mat2str(x));",
  ].join(" ")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), [
    "Rank deficient, rank = 3, tol =  1.882938e-13.", "[3 4 0 0 1 0]",
    "Rank deficient, rank = 1, tol =  1.332268e-15.", "[0 0.5 0]",
  ]);
});

test("magic(8) \\ ones(8,1): MATLAB's singular-matrix warning, on stderr, and its answer (the oracle William ran on 2026-11-04)", () => {
  // Real MATLAB (scratch oracle matlab-magic8-2026-11-04.txt): for A = magic(8), min(abs(diag(U))) and rcond(A) are 0;
  // A\ones(8,1) warns "Matrix is singular to working precision." and gives NaN x5, Inf, -Inf, -0.0312. The pins, per
  // the test review's notes: x(1:5) NaN only (their order is the elimination's), x(6) and x(7) exactly +-Inf, x(8) in
  // [-0.03125, -0.03115); the warning's text, that it goes to stderr, once, and its identifier.
  const { spawnSync } = require("node:child_process");
  const cli = require("node:path").join(__dirname, "..", "src", "cli.js");
  const r = spawnSync(process.execPath, [cli, "--matlab", "-c", "A=magic(8); [L,U,P]=lu(A); min(abs(diag(U))), rcond(A), A\\ones(8,1)"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "Warning: Matrix is singular to working precision.\n");
  const shown = r.stdout.split("\n").map((l: string) => l.trim()).filter((l: string) => l !== "" && l !== "ans =");
  assert.deepEqual(shown, ["0", "0", "NaN", "NaN", "NaN", "NaN", "NaN", "Inf", "-Inf", "-0.0312"]);
  const v = spawnSync(process.execPath, [cli, "--matlab", "-c", [
    "A = magic(8); lastwarn(''); x = A \\ ones(8,1); [msg, id] = lastwarn;",
    "fprintf('%s|%s\\n', msg, id); fprintf('%d', isnan(x(1:5))); fprintf('\\n%d %d\\n', x(6) == Inf, x(7) == -Inf);",
    "fprintf('%d\\n', x(8) >= -0.03125 && x(8) < -0.03115);",
  ].join(" ")], { encoding: "utf8" });
  assert.equal(v.status, 0, v.stderr);
  assert.equal(v.stderr, "Warning: Matrix is singular to working precision.\n");
  assert.deepEqual(v.stdout.trim().split("\n"), ["Matrix is singular to working precision.|MATLAB:singularMatrix", "11111", "1 1", "1"]);
});

test("linspace as MATLAB documents it: n <= 0, n = 1, a non-integer n, NaN, complex ends, single, and the published examples", () => {
  const { execFileSync } = require("node:child_process");
  const run = (e: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", `x = ${e}; disp(mat2str(x, 5))`], { encoding: "utf8" }).trim();
  assert.equal(run("linspace(1, 2, 0)"), "zeros(1,0)");
  assert.equal(run("linspace(1, 2, -3)"), "zeros(1,0)");
  assert.equal(run("linspace(1, 2, 1)"), "2");
  assert.equal(run("linspace(1, 2, 3.7)"), "[1 1.5 2]");
  assert.equal(run("linspace(1, 2, NaN)"), "NaN");
  assert.equal(run("size(linspace(0, 1))"), "[1 100]");
  assert.equal(run("linspace(-5, 5, 7)"), "[-5 -3.3333 -1.6667 0 1.6667 3.3333 5]");
  assert.equal(run("linspace(1+2i, 10+10i, 8)"), "[1+2i 2.2857+3.1429i 3.5714+4.2857i 4.8571+5.4286i 6.1429+6.5714i 7.4286+7.7143i 8.7143+8.8571i 10+10i]");
  assert.equal(run("class(linspace(single(0), 1, 3))"), "'single'");
});

test("the close-to-singular warning prints Higham's estimated RCOND, as the published magic(4) example shows", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c",
    "lastwarn(''); x = magic(4) \\ [34; 34; 34; 34]; disp(lastwarn)"], { encoding: "utf8" });
  // (two spaces before the value, as every published copy of the warning shows: RCOND =  1.30614...)
  assert.equal(out.trim(), "Matrix is close to singular or badly scaled. Results may be inaccurate. RCOND =  1.306145e-17.");
});

test("deconv as documented: long division, least squares for each shape (the least-norm solution), regularization, orientation and the refusals", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "[x, r] = deconv([2 7 4 9], [1 0 1]); disp(mat2str(x)); disp(mat2str(r));",
    "[x, r] = deconv([2 7 4 9]', [1 0 1]); disp(mat2str(size(x))); disp(mat2str(size(r)));",
    "[x, r] = deconv([1 2], [1 2 3]); disp(mat2str(x)); disp(mat2str(r));",
    "y = conv([-1 2], [2 5], 'valid'); [x, r] = deconv(y, [2 5], 'valid', Method='least-squares'); disp(mat2str(x, 4)); disp(abs(r) < 1e-14);",
    "disp(mat2str(conv(x, [2 5]), 4));",
    "xin = [-1 2 3 -2 0 1 2]; h = [2 4 -1 1]; y = conv(xin, h, 'same'); [x, r] = deconv(y, h, 'same', Method='least-squares'); disp(max(abs(x - xin)) < 1e-12); disp(max(abs(r)) < 1e-12);",
    "y = conv([1 2 3], [1 -1 2]); x = deconv(y, [1 -1 2], Method='least-squares'); disp(max(abs(x - [1 2 3])) < 1e-12);",
    "x = deconv(y, [1 -1 2], Method='least-squares', RegularizationFactor=1); disp(norm(x) < norm([1 2 3]));",
    "disp(class(deconv(single([2 7 4 9]), [1 0 1])));",
    "try, deconv([1 2 3], [1 1], 'same'), catch e, disp(e.message), end",
    "try, deconv([1 2 3], [0 1]), catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [
    "[2 7]", "[0 0 2 2]", "[2 1]", "[4 1]", "0", "[1 2]",
    "[-0.1724 -0.06897]", "1", "[-0.3448 -1 -0.3448]", "1", "1", "1", "1", "single",
    "The shape must be \"full\" when Method is \"long-division\".", "First coefficient of h must be non-zero.",
  ]);
});

test("lu's 'vector' form gives P as a row, as the published whos output shows (1x1000 for a 1000-by-1000 A), and lu refuses the sparse-only forms", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "A = magic(4); [L, U, p] = lu(A, 'vector'); disp(mat2str(size(p))); disp(norm(A(p, :) - L*U) < 1e-12);",
    "[L, U, p] = lu(sparse(A), 'vector'); disp(mat2str(size(p))); disp(issparse(p));",
    "try, [L, U, P, Q] = lu(sparse(A)); catch e, disp(e.message), end",
    "try, [L, U, P] = lu(sparse(A), 0.5); catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), ["[1 4]", "1", "[1 4]", "0",
    "lu: the column permutation Q and the scaling D are not supported in Sagebrush.", "lu: pivoting thresholds are not supported in Sagebrush."]);
});

test("qr(S, B) gives C = Q'*B for least squares, as documented (the corpus's sparse example's identity t1 + t2 = 1), and qr refuses what it lacks", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "S = sprand(500, 20, 0.1); b = ones(500, 1); [C, R] = qr(S, b, 'econ'); x = R\\C;",
    "t1 = norm(S*x - b)^2/norm(b)^2; t2 = norm(C)^2/norm(b)^2; disp(abs(t1 + t2 - 1) < 1e-12); disp(norm(x - full(S)\\b) < 1e-10);",
    "try, [C, R, P] = qr(magic(3), ones(3, 1)); catch e, disp(e.message), end",
    "try, C = qr(S, b); catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), ["1", "1",
    "qr: the column permutation P of [C, R, P] = qr(S, B) is not supported in Sagebrush.", "qr(S, B) returns C and R: call it with two outputs."]);
});

test("grouped bars by Sagebrush's rule (a group 0.8 of the spacing, BarWidth of each slot), and pie's labels as Octave's", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "f = figure('visible', 'off');",
    "b = bar(magic(3)); disp(mat2str(b(1).XEndPoints, 6)); disp(mat2str(b(3).XEndPoints, 6));",
    "Y = magic(3); b = bar([1 3 5], Y(:, 1:2), 1); disp(mat2str(b(2).XEndPoints, 6));",
    "pie([0.002 1 2]); t = findobj(gca, 'Type', 'text'); disp(strjoin(get(t, 'String')', ' ')); p = get(t(1), 'Position'); disp(norm(p(1:2)) == 1.2);",
    // (a total just below 1 is a partial pie, its values the slices' areas, as documented and as Octave draws it)
    "pie([0.004999999999999, 0.994999999999501]); t = findobj(gca, 'Type', 'text'); disp(strjoin(get(t, 'String')', ' '));",
    "close all",
  ].join(" ")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), ["[0.733333 1.73333 2.73333]", "[1.26667 2.26667 3.26667]", "[1.4 3.4 5.4]", "67% 33% 0%", "1", "99% 0%"]);
});

test("contour's automatic levels: round multiples of a step near a seventh of the span (the published fcontour example's 0.2:0.2:1.4), and a filled contour's minimum", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "f = figure('visible', 'off');",
    "v = linspace(-5, 5, 71); [X, Y] = meshgrid(v); Z = exp(-(X/3).^2-(Y/3).^2) + exp(-(X+2).^2-(Y+2).^2);",
    "[C, h] = contour(X, Y, Z); disp(mat2str(h.LevelList, 4));",
    "[C, h] = contour(peaks); disp(mat2str(h.LevelList));",
    "[C, h] = contour(magic(5)/3); disp(mat2str(h.LevelList));",
    "[C, h] = contourf(magic(4)); disp(mat2str(h.LevelList));",
    "[C, h] = contour(magic(4)); disp(mat2str(h.LevelList));",
    "[C, h] = contour(peaks, 3); disp(numel(h.LevelList));",
    "close all",
  ].join(" ")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [
    "[0.2 0.4 0.6 0.8 1 1.2 1.4]", "[-6 -4 -2 0 2 4 6 8]", "[1 2 3 4 5 6 7 8]", "[1 2 4 6 8 10 12 14 16]", "[2 4 6 8 10 12 14 16]", "3",
  ]);
});

test("deconv and qr validate as documented: RegularizationFactor one real number, an empty h for 'same' and 'valid', qr's scalar B and an outputForm without P", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "try, deconv([1 2 3], [1 1], Method='least-squares', RegularizationFactor=[1 2]), catch e, disp(e.message), end",
    "try, deconv([1 2 3], [1 1], Method='least-squares', RegularizationFactor=1i), catch e, disp(e.message), end",
    "[x, r] = deconv([1 2 3], [], 'valid', Method='least-squares'); disp(mat2str(x)); disp(mat2str(r));",
    "[x, r] = deconv([1 2 3], [], 'same', Method='least-squares'); disp(mat2str(x));",
    "S = sparse([2 3]); [C, R] = qr(S, 1, 'econ'); disp(mat2str([issparse(C) issparse(R)]));",
    "[Q, R] = qr(sparse([1 2; 3 4]), 0); disp(mat2str([issparse(Q) issparse(R)]));",
    // (a purely imaginary scalar is a right side, not the economy flag 0)
    "S = sparse([2 3]); [C, R] = qr(S, 2i); disp(mat2str([issparse(C) real(C) == 0 abs(abs(C) - 2) < 1e-14]));",
    "try, [Q, R] = qr([1 2; 3 4], 'vector'), catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [
    "RegularizationFactor must be a real number.", "RegularizationFactor must be a real number.",
    "[0 0 0]", "[1 2 3]", "[0 0 0]", "[false true]", "[true true]", "[false true true]",
    "qr: the outputForm argument needs three outputs, [Q, R, P] = qr(...).",
  ]);
});

test("repelem takes a string scalar and string arrays, and only numeric scalar or vector factors, as documented", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "u = repelem(\"x\", 3); disp(class(u)); disp(mat2str(size(u))); disp(u(3));",
    "u = repelem([\"a\" \"b\"], [1 2]); disp(u(3));",
    "disp(mat2str(repelem([1 2], int8(2))));",
    "try, repelem([1 2 3 4], [1 1; 1 1]), catch e, disp(e.message), end",
    "try, repelem([8 9], 'a'), catch e, disp(e.message), end",
    "try, repelem([8 9], true), catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), ["string", "[1 3]", "x", "b", "[1 1 2 2]",
    "Replication factors must be scalars or vectors.", "Replication factors must be numeric.", "Replication factors must be numeric."]);
});

test("optimset and optimget as documented: their pages' examples, solver defaults, partial names, merging and refusals", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "o = optimset('fzero'); disp(o.TolX == eps); disp(o.Display);",
    "disp(strjoin(fieldnames(optimset())', ','));",
    // (the page's merging examples, with MaxIter in place of PlotFcns, which Sagebrush refuses)
    "oldopts = optimset(TolFun=1e-6); options = optimset(oldopts, MaxIter=40, TolX=1e-6); disp(mat2str([options.TolFun options.TolX options.MaxIter]));",
    "oldopts = optimset(Display='iter', TolX=1e-6); newopts = optimset(MaxIter=40, Display='off'); options = optimset(oldopts, newopts); disp(options.Display); disp(options.TolX);",
    "o = optimset(@fminbnd); disp(mat2str([o.MaxFunEvals o.MaxIter o.TolX])); o = optimset('fminsearch'); disp(isempty(o.MaxIter)); disp(o.TolFun);",
    "disp(optimget(optimset('tolx', 3), 'TolX')); disp(optimget(optimset(), 'MaxIter', 7)); disp(optimget(optimset('Display', 'iter'), 'disp'));",
    "try, optimset('Bogus', 1), catch e, disp(e.message), end",
    "try, optimset('Max', 1), catch e, disp(e.message), end",
    "try, optimset('Display', 'loud'), catch e, disp(e.message), end",
    // (each value checked as the listing says, also from a structure; the words stored in lower case)
    "o = optimset('Display', 'ITER', 'FunValCheck', 'ON'); disp([o.Display ' ' o.FunValCheck]);",
    "try, optimset('MaxIter', 1.5), catch e, disp(e.message), end",
    "try, optimset('MaxIter', 1+2i), catch e, disp(e.message), end",
    "try, optimset('TolX', 1+2i), catch e, disp(e.message), end",
    "try, optimset('OutputFcn', 17), catch e, disp(e.message), end",
    "try, optimset('PlotFcns', 'optimplotfval'), catch e, disp(e.message), end",
    "s.MaxIter = 1.5; try, optimset(optimset(), s), catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [
    "1", "notify", "Display,FunValCheck,MaxFunEvals,MaxIter,OutputFcn,PlotFcns,TolFun,TolX",
    "[1e-06 1e-06 40]", "off", "1.0000e-06", "[500 500 0.0001]", "1", "1.0000e-04",
    "3", "7", "iter",
    "optimset: unrecognized parameter name 'Bogus'.", "optimset: ambiguous parameter name 'Max' (MaxFunEvals, MaxIter).",
    "optimset: Display must be 'notify', 'final', 'off', 'none' or 'iter'.",
    "iter on", "optimset: MaxIter must be a positive integer.", "optimset: MaxIter must be a positive integer.",
    "optimset: TolX must be a nonnegative real scalar.",
    "optimset: OutputFcn must be a function handle or a cell array of function handles.",
    "optimset: the PlotFcns option is not supported in Sagebrush.", "optimset: MaxIter must be a positive integer.",
  ]);
});

test("fzero reproduces its published examples: results, output structures and iterative displays", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  // (the doc page's single, interval and double examples: counts and messages)
  const counts = run([
    "f = @(x)cosh(x)-2*sinh(x);",
    "[x,fval,exitflag,output] = fzero(f,single(1)); disp(class(x)); disp(class(exitflag)); fprintf('%.4f %d %d\\n', x, exitflag, output.intervaliterations); disp(output.message);",
    "[x2,fval2,exitflag2,output2] = fzero(f,single([-1,1])); fprintf('%.4f %d %d %d\\n', x2, output2.intervaliterations, output2.iterations, output2.funcCount); disp(output2.message);",
    "[x3,fval3,exitflag3,output3] = fzero(f,[-1,1]); fprintf('%.4f %.4e %d %d %d\\n', x3, fval3, output3.intervaliterations, output3.iterations, output3.funcCount); disp(output3.algorithm);",
    "fun = @(x) exp(-exp(-x)) - x; [x fval exitflag output] = fzero(fun,[0 1]); fprintf('%.4f %g %d %d %d\\n', x, fval, exitflag, output.iterations, output.funcCount);",
  ].join("\n"));
  assert.deepEqual(counts, ["single", "single", "0.5493 1 9", "Zero found in the interval [0.547452, 1.32]",
    "0.5493 0 5 7", "Zero found in the interval [-1, 1]",
    "0.5493 -2.2204e-16 0 7 9", "bisection, interpolation", "0.5671 0 1 5 7"]);
  // (the published displays of humps from an interval and from a point, to the digit)
  const humps = "h = @(x) 1./((x-0.3).^2+0.01) + 1./((x-0.9).^2+0.04) - 6; options = optimset('Display','iter');";
  assert.deepEqual(run(humps + " a = fzero(h,[-1 1],options);"), [
    " Func-count    x          f(x)             Procedure",
    "    2              -1      -5.13779        initial",
    "    3       -0.513876      -4.02235        interpolation",
    "    4       -0.513876      -4.02235        bisection",
    "    5       -0.473635      -3.83767        interpolation",
    "    6       -0.115287      0.414441        bisection",
    "    7       -0.115287      0.414441        interpolation",
    "    8       -0.132562    -0.0226907        interpolation",
    "    9       -0.131666    -0.0011492        interpolation",
    "   10       -0.131618   1.88371e-07        interpolation",
    "   11       -0.131618   -2.7935e-11        interpolation",
    "   12       -0.131618   8.88178e-16        interpolation",
    "   13       -0.131618   8.88178e-16        interpolation",
    "Zero found in the interval [-1, 1]"]);
  assert.deepEqual(run(humps + " a = fzero(h,-0.2,options);"), [
    "Search for an interval around -0.2 containing a sign change:",
    " Func-count    a          f(a)             b          f(b)                    Procedure",
    "    1            -0.2      -1.35385          -0.2      -1.35385               initial interval",
    "    3       -0.194343      -1.26077     -0.205657      -1.44411               search",
    "    5          -0.192      -1.22137        -0.208       -1.4807               search",
    "    7       -0.188686      -1.16477     -0.211314      -1.53167               search",
    "    9          -0.184      -1.08293        -0.216      -1.60224               search",
    "   11       -0.177373     -0.963455     -0.222627      -1.69911               search",
    "   13          -0.168     -0.786636        -0.232      -1.83055               search",
    "   15       -0.154745      -0.51962     -0.245255      -2.00602               search",
    "   17          -0.136     -0.104165        -0.264      -2.23521               search",
    "   18        -0.10949      0.572246        -0.264      -2.23521               search",
    "Search for a zero in the interval [-0.10949, -0.264]:",
    " Func-count    x          f(x)             Procedure",
    "   18        -0.10949      0.572246        initial",
    "   19       -0.140984     -0.219277        interpolation",
    "   20       -0.132259    -0.0154224        interpolation",
    "   21       -0.131617   3.40729e-05        interpolation",
    "   22       -0.131618  -6.79505e-08        interpolation",
    "   23       -0.131618  -2.98428e-13        interpolation",
    "   24       -0.131618   8.88178e-16        interpolation",
    "   25       -0.131618   8.88178e-16        interpolation",
    "Zero found in the interval [-0.10949, -0.264]"]);
  // (the problem structure, the Display levels and an output function)
  assert.deepEqual(run([
    "problem.objective = @(x)sin(cosh(x)); problem.x0 = 1; problem.solver = 'fzero'; problem.options = optimset(@fzero);",
    "fprintf('%.4f\\n', fzero(problem));",
    "x = fzero(@(x) x - 2, [0 4], optimset('Display', 'final')); x = fzero(@(x) x - 2, [0 4]); x = fzero(@(x) x - 2, [0 4], optimset('Display', 'off'));",
    "[x,f,e,o] = fzero(@cos, [1 2], optimset('OutputFcn', @(x, v, s) v.iteration >= 2, 'Display', 'off')); fprintf('%d %d\\n', e, o.iterations);",
  ].join("\n")), ["1.8115", "Zero found in the interval [0, 4]", "-1 2"]);
  // (from x0 = 0: Octave's scale for a zero start, 0.1, in the published step, dx = 0.1/50 times sqrt(2)^k)
  const zero = run("x = fzero(@(x) x - 1, 0, optimset('Display', 'iter'));");
  assert.ok(zero.includes("    3     -0.00282843      -1.00283    0.00282843     -0.997172               search"), zero.slice(0, 5).join("\n"));
  assert.ok(zero.includes("    5          -0.004        -1.004         0.004        -0.996               search"));
});

test("fzero's other exits: no sign change, overflow, a sign change at a pole (-5), and its refusals", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "o = optimset('Display', 'off');",
    "[x,f,e] = fzero(@(x) sqrt(x) - 10, 1, o); disp(mat2str([x f e]));",
    // (an Inf or NaN value at the starting guess is MATLAB's error, as R2026b records it: MATLAB:fzero:ValueAtInitGuessComplexOrNotFinite)
    "try, fzero(@(x) 1./x + 1, 0, o), catch err, disp([err.identifier ' ' err.message]), end",
    "[x,f,e] = fzero(@(x) x.^2 + 1, 1, o); disp(mat2str([x f e]));",
    "[x,f,e] = fzero(@(x) 1 + 0*x, 1, o); disp(mat2str([x f e]));",
    "[x,f,e] = fzero(@tan, [1 2], o); disp(mat2str([abs(x - pi/2) < 1e-15 abs(f) > 1e14 e]));",
    "[x,f,e,out] = fzero(@(x) x.^2, 0, o); disp(mat2str([x f e out.funcCount]));",
    "try, fzero(@(x) x + 2, [0 4]), catch err, disp(err.message), end",
    "try, fzero(@(x) x + 2, [0 Inf]), catch err, disp(err.message), end",
    "try, fzero(@(x) x + 2, [0 1 2]), catch err, disp(err.message), end",
    "try, fzero(@(x) x + 2, 1i), catch err, disp(err.message), end",
    "p = optimset(); p.PlotFcns = @optimplotx; try, fzero(@(x) x + 2, 1, p), catch err, disp(err.message), end",
    "try, fzero(@(x) sqrt(x) - 10, 1, optimset('FunValCheck', 'on')), catch err, disp(err.message), end",
    "q = optimset(); q.FunValCheck = 'ON'; try, fzero(@(x) sqrt(x) - 10, 1, q), catch err, disp(err.message), end",
    "try, fzero(@(x) [x x], 1), catch err, disp(err.message), end",
    "try, p.objective = @sin; p.x0 = 3; fzero(p), catch err, disp(err.message), end",
    "try, fzero(@(x) x - 0.5 + 0 ./ (abs(x - 0.5) >= 0.1), [0 1]), catch err, disp(err.message), end",
    "x = fzero(@(x) x.^2 + 1, 1);",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [
    "[NaN NaN -4]", "MATLAB:fzero:ValueAtInitGuessComplexOrNotFinite Initial function value must be finite and real.", "[NaN NaN -3]", "[NaN NaN -6]", "[1 1 -5]", "[0 0 1 1]",
    "fzero: the function values at the interval endpoints must differ in sign.",
    "fzero: the interval x0 must be finite.",
    "fzero: x0 must be a real scalar or a two-element real vector.",
    "fzero: x0 must be real.",
    "fzero: the PlotFcns option is not supported in Sagebrush.",
    "fzero: the function returned a complex value at x = -0.28 (FunValCheck is on).",
    "fzero: the function returned a complex value at x = -0.28 (FunValCheck is on).",
    "fzero: the function must return a numeric scalar.",
    "fzero: the problem structure needs the field 'solver'.",
    "fzero: the function returned NaN at x = 0.5, inside the interval; fzero cannot continue.",
    "fzero stopped searching for an interval containing a sign change: the function value at x = -1.7162e+154 is Inf.",
  ]);
});

test("fminbnd reproduces its published examples, and its exits and refusals", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const done = ["Optimization terminated:", " the current x satisfies the termination criteria using OPTIONS.TolX of 1.000000e-04"];
  assert.deepEqual(run("options = optimset(Display=\"iter\"); x = fminbnd(@sin,0,2*pi,options);"), [
    " Func-count     x          f(x)         Procedure",
    "    1        2.39996      0.67549        initial",
    "    2        3.88322     -0.67549        golden",
    "    3        4.79993    -0.996171        golden",
    "    4        5.08984    -0.929607        parabolic",
    "    5        4.70582    -0.999978        parabolic",
    "    6         4.7118           -1        parabolic",
    "    7        4.71239           -1        parabolic",
    "    8        4.71236           -1        parabolic",
    "    9        4.71242           -1        parabolic", ...done]);
  assert.deepEqual(run("h = @(x) 1./((x-0.3).^2+0.01) + 1./((x-0.9).^2+0.04) - 6; x = fminbnd(h,0.3,1,optimset('Display','iter'));"), [
    " Func-count     x          f(x)         Procedure",
    "    1       0.567376      12.9098        initial",
    "    2       0.732624      13.7746        golden",
    "    3       0.465248      25.1714        golden",
    "    4       0.644416      11.2693        parabolic",
    "    5         0.6413      11.2583        parabolic",
    "    6       0.637618      11.2529        parabolic",
    "    7       0.636985      11.2528        parabolic",
    "    8       0.637019      11.2528        parabolic",
    "    9       0.637052      11.2528        parabolic", ...done]);
  assert.deepEqual(run([
    "[x,fval,exitflag,output] = fminbnd(@sin,0,2*pi); fprintf('%.4f %.4f %d %d %d\\n', x, fval, exitflag, output.iterations, output.funcCount); disp(output.algorithm); disp(output.message); disp(double(output.message(end)));",
    "fprintf('%.4f\\n', fminbnd(@(x)sin(x-9/7),1,2*pi)); [x fval] = fminbnd(@(x)-tan(cos(x)),3,8); fprintf('%.4f %.4f\\n', x, fval);",
    "o = optimset('Display', 'off');",
    "[x,f,e,o2] = fminbnd(@sin, 2, 1, o); disp(mat2str([x f e o2.funcCount]));",
    "[x,f,e,o2] = fminbnd(@sin, 0, 2*pi, optimset(o, 'MaxFunEvals', 4)); disp(mat2str([e o2.funcCount o2.iterations]));",
    "[x,f,e,o2] = fminbnd(@sin, 0, 2*pi, optimset(o, 'MaxIter', 4)); disp(mat2str([e o2.funcCount o2.iterations]));",
    "[x,f,e,o2] = fminbnd(@sin, 0, 2*pi, optimset(o, 'OutputFcn', @(x,v,s) v.iteration >= 3)); disp(mat2str([e o2.iterations]));",
    "p.objective = @sin; p.x1 = 0; p.x2 = 2*pi; p.solver = 'fminbnd'; fprintf('%.4f\\n', fminbnd(p));",
    "x = fminbnd(@sin, 0, 2*pi, optimset('MaxIter', 2));",
    "try, fminbnd(@(x) sqrt(x - 2), 0, 1), catch err, disp(err.message), end",
    "try, fminbnd(@(x) x, 0, Inf), catch err, disp(err.message), end",
    "try, fminbnd(@(x) x, single(0), 1), catch err, disp(err.message), end",
    "try, fminbnd(@(x) NaN, 0, 1, optimset('FunValCheck', 'on')), catch err, disp(err.message), end",
    "p = optimset(); p.PlotFcns = @optimplotfval; try, fminbnd(@sin, 0, 1, p), catch err, disp(err.message), end",
  ].join("\n")), [
    "4.7124 -1.0000 1 8 9", "golden section search, parabolic interpolation", ...done, "    32",
    "5.9981", "6.2832 -1.5574",
    "[NaN NaN -2 0]", "[0 4 3]", "[0 5 4]", "[-1 3]", "4.7124",
    "fminbnd stopped: it reached the MaxIter limit of 2 before meeting TolX.",
    "fminbnd: the objective function returned a complex value; only real values can be minimized.",
    "fminbnd: the bounds x1 and x2 must be finite.",
    "fminbnd: the bounds x1 and x2 must be double scalars.",
    "fminbnd: the objective function returned NaN (FunValCheck is on).",
    "fminbnd: the PlotFcns option is not supported in Sagebrush.",
  ]);
});

test("fminsearch reproduces its published examples: the iterative display, results, and an output function's history", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const objectivefcn1 = "\nfunction f = objectivefcn1(x)\nf = 0;\nfor k = -10:10\n    f = f + exp(-(x(1)-x(2))^2 - 2*x(1)^2)*cos(x(2))*sin(2*x(2));\nend\nend";
  const rows = [
    [0, 1, "-6.70447", ""], [1, 3, "-6.89837", "initial simplex"], [2, 5, "-7.34101", "expand"], [3, 7, "-7.91894", "expand"],
    [4, 9, "-9.07939", "expand"], [5, 11, "-10.5047", "expand"], [6, 13, "-12.4957", "expand"], [7, 15, "-12.6957", "reflect"],
    [8, 17, "-12.8052", "contract outside"], [9, 19, "-12.8052", "contract inside"], [10, 21, "-13.0189", "expand"],
    [11, 23, "-13.0189", "contract inside"], [12, 25, "-13.0374", "reflect"], [13, 27, "-13.122", "reflect"],
    [14, 28, "-13.122", "reflect"], [15, 29, "-13.122", "reflect"], [16, 31, "-13.122", "contract outside"],
    [17, 33, "-13.1279", "contract inside"], [18, 35, "-13.1279", "contract inside"], [19, 37, "-13.1296", "contract inside"],
    [20, 39, "-13.1301", "contract inside"], [21, 41, "-13.1305", "reflect"], [22, 43, "-13.1306", "contract inside"],
    [23, 45, "-13.1309", "contract inside"], [24, 47, "-13.1309", "contract inside"], [25, 49, "-13.131", "reflect"],
    [26, 51, "-13.131", "contract inside"], [27, 53, "-13.131", "contract inside"], [28, 55, "-13.131", "contract inside"],
    [29, 57, "-13.131", "contract outside"], [30, 59, "-13.131", "contract inside"], [31, 61, "-13.131", "contract inside"],
    [32, 63, "-13.131", "contract inside"], [33, 65, "-13.131", "contract outside"], [34, 67, "-13.131", "contract inside"],
    [35, 69, "-13.131", "contract inside"],
  ].map(([i, n, f, p]) => (String(i).padStart(6) + String(n).padStart(13) + String(f).padStart(17) + "         " + p).trimEnd());
  assert.deepEqual(run("options = optimset(Display=\"iter\"); [x,fval,exitflag,output] = fminsearch(@objectivefcn1,[0.25,-0.25],options);"
    + " fprintf('%.4f %.4f %.4f %d %d %d\\n', x, fval, exitflag, output.iterations, output.funcCount); disp(output.algorithm);" + objectivefcn1), [
    " Iteration   Func-count         f(x)         Procedure", ...rows,
    "Optimization terminated:",
    " the current x satisfies the termination criteria using OPTIONS.TolX of 1.000000e-04",
    " and F(X) satisfies the convergence criteria using OPTIONS.TolFun of 1.000000e-04",
    "-0.1696 -0.5086 -13.1310 1 35 69", "Nelder-Mead simplex direct search"]);
  assert.deepEqual(run([
    "fun = @(x)100*(x(2) - x(1)^2)^2 + (1 - x(1))^2; fprintf('%.4f %.4f\\n', fminsearch(fun,[-1.2,1]));",
    "f = @(x,a)100*(x(2) - x(1)^2)^2 + (a-x(1))^2; a = 3; fprintf('%.4f %.4f\\n', fminsearch(@(x)f(x,a),[-1,1.9]));",
    "x0 = [1,2,3]; fun = @(x)-norm(x+x0)^2*exp(-norm(x-x0)^2 + sum(x)); [x,fval] = fminsearch(fun,x0); fprintf('%.4f %.4f %.4f %.4e\\n', x, fval);",
    "a = fminsearch(@(v) v(1).^2 + 2.5*sin(v(2)) - v(3)^2*v(1)^2*v(2)^2, [-0.6,-1.2,0.135]); fprintf('%.4f %.4f %.4f\\n', abs(a(1)), a(2:3));",
    // (the nested output function's recorded history: its first four points and the solution)
    "o = optimset('OutputFcn', @(x,v,s) isequal(s, 'iter') && isempty(fprintf('%.4f %.4f\\n', x)));",
    "objfun = @(x) exp(x(1))*(4*x(1)^2+2*x(2)^2+x(1)*x(2)+2*x(2)); [x fval] = fminsearch(objfun, [-1 1], o); fprintf('= %.4f %.4f %.4f\\n', x, fval);",
  ].join("\n")).filter((s: string, i: number, all: string[]) => i < 8 || s.startsWith("=") || all[i + 1]?.startsWith("=")), [
    "1.0000 1.0000", "3.0000 9.0000", "1.5359 2.5645 3.5932 -5.9565e+04", "0.0000 -1.5708 0.1803",
    "-1.0000 1.0000", "-1.0000 1.0000", "-1.0750 0.9000", "-1.0125 0.8500", "0.1290 -0.5323", "= 0.1290 -0.5323 -0.5689"]);
});

test("fminsearch's limits, x0's shape, the problem structure and its refusals", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "r = @(x)100*(x(2) - x(1)^2)^2 + (1 - x(1))^2; o = optimset('Display', 'off');",
    "[x,f,e,s] = fminsearch(r, [-1.2 1], optimset(o, 'MaxIter', 10)); disp(mat2str([e s.iterations s.funcCount]));",
    "[x,f,e,s] = fminsearch(r, [-1.2 1], optimset(o, 'MaxFunEvals', 10)); disp(mat2str([e s.iterations s.funcCount]));",
    "[x,f,e,s] = fminsearch(r, [-1.2 1], optimset(o, 'OutputFcn', @(x,v,s) v.iteration >= 5)); disp(mat2str([e s.iterations]));",
    "x = fminsearch(@(x) sum((x - [1 2; 3 4]).^2, 'all'), zeros(2)); disp(mat2str(round(x * 1e3) / 1e3));",
    "x = fminsearch(@(x) abs(x(1)) + abs(x(2) - 1), [1; 3]); disp(mat2str(size(x)));",
    // (the initial simplex takes x0's components in linear-index order)
    "x = fminsearch(@(x) numel(fprintf('%s\\n', mat2str(x))), [1 2; 3 4], optimset(o, 'MaxFunEvals', 3));",
    "p.objective = @(x) (x-1)^2; p.x0 = 5; p.solver = 'fminsearch'; disp(round(fminsearch(p) * 1e3) / 1e3);",
    "x = fminsearch(r, [-1.2 1], optimset('MaxIter', 3));",
    "try, fminsearch(@(x) sqrt(x), -1), catch err, disp(err.message), end",
    "try, fminsearch(@(x) x, []), catch err, disp(err.message), end",
    "try, fminsearch(@(x) x, int8(1)), catch err, disp(err.message), end",
    "try, fminsearch(@(x) [x x], 1), catch err, disp(err.message), end",
    "try, fminsearch(@(x) NaN, 1, optimset('FunValCheck', 'on')), catch err, disp(err.message), end",
    "p = optimset(); p.PlotFcns = @optimplotfval; try, fminsearch(@(x) x, 1, p), catch err, disp(err.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [
    "[0 10 21]", "[0 5 11]", "[-1 5]", "[1 2;3 4]", "[2 1]", "[1 2;3 4]", "[1.05 2;3 4]", "[1 2;3.15 4]", "[1 2.1;3 4]", "[1 2;3 4.2]", "1",
    "fminsearch stopped: it reached the MaxIter limit of 3 before meeting TolX and TolFun.",
    "fminsearch: the objective function returned a complex value; only real values can be minimized.",
    "fminsearch: x0 must be a nonempty double array.", "fminsearch: x0 must be a nonempty double array.",
    "fminsearch: the objective function must return a numeric scalar.",
    "fminsearch: the objective function returned NaN (FunValCheck is on).",
    "fminsearch: the PlotFcns option is not supported in Sagebrush.",
  ]);
});

test("lsqnonneg reproduces its published examples, and its limit, problem structure and refusals", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "C = [0.0372 0.2869; 0.6861 0.7071; 0.6233 0.6245; 0.6344 0.6170]; d = [0.8587; 0.1781; 0.0747; 0.8405];",
    "[x,resnorm,residual,exitflag,output,lambda] = lsqnonneg(C,d);",
    "fprintf('%.4f ', x, resnorm, residual, exitflag, output.iterations, lambda); fprintf('\\n'); disp(output.algorithm); disp(output.message);",
    "fprintf('%.4f %.4f\\n', norm(C*x - d), norm(residual)^2);",
    "x = lsqnonneg(C,d,optimset(Display='final'));",
    "x = lsqnonneg(C,d);",
    "[x,rn,res,e,out] = lsqnonneg(magic(5), [1; -1; 2; -2; 3], optimset('MaxIter', 1, 'Display', 'off')); disp(mat2str([e out.iterations all(x >= 0)]));",
    "x = lsqnonneg(magic(5), [1; -1; 2; -2; 3], optimset('MaxIter', 1));",
    "x = lsqnonneg(sparse([1 0; 0 1]), [1; 2]); disp(mat2str([issparse(x) x']));",
    "p.C = [1 0; 0 1]; p.d = [3; -1]; p.solver = 'lsqnonneg'; disp(mat2str(lsqnonneg(p)'));",
    "try, lsqnonneg([1 2; 3 4], [1; 2; 3]), catch err, disp(err.message), end",
    "try, lsqnonneg([1 2; 3 4], [1 2; 3 4]), catch err, disp(err.message), end",
    "try, lsqnonneg([1i 2; 3 4], [1; 2]), catch err, disp(err.message), end",
    "try, lsqnonneg(single([1 2; 3 4]), [1; 2]), catch err, disp(err.message), end",
    "try, lsqnonneg([1 2; 3 4], [1; 2], optimset('Display', 'iter')), catch err, disp(err.message), end",
    "try, lsqnonneg([1 NaN; 3 4], [1; 2]), catch err, disp(err.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [
    // (the page prints -0.0000 for the last, a multiplier that is 0 but for rounding, and "Optimization terminated.")
    "0.0000 0.6929 0.8315 0.6599 -0.3119 -0.3580 0.4130 1.0000 1.0000 -0.1506 0.0000",
    "active-set", "lsqnonneg: the optimality conditions hold.", "0.9118 0.8315",
    "lsqnonneg: the optimality conditions hold.",
    "[0 1 1]", "lsqnonneg: iteration limit reached.",
    "[0 1 2]", "[3 0]",
    "lsqnonneg: the length of d must be the number of rows of C.",
    "lsqnonneg: d must be a vector.",
    "lsqnonneg: C must be real.",
    "lsqnonneg: C must be a real double matrix.",
    "lsqnonneg: Display 'iter' is not supported; use 'notify', 'final', 'off' or 'none'.",
    "lsqnonneg: C and d must be finite.",
  ]);
});

test("quad: its published example, the evaluation count, trace, warnings and refusals", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "myfun = @(x) 1./(x.^3-2*x-5); fprintf('%.4f\\n', quad(myfun,0,2));",
    // (Simpson's rule is exact for a cubic: Sagebrush's three first pieces, of 5 values and 2 more each, two of them
    // shared, are accepted)
    "[q, n] = quad(@(x) x.^3 - x, 0, 2); disp(mat2str([q n]));",
    "q = quad(@(x) x.^2, 0, 1, [], 1);",
    "[q, n] = quad(@(x) exp(x), 0, 1); disp(abs(q - (exp(1) - 1)) < 1e-6 && n > 5);",
    "disp(quad(@(x) x, 2, 2)); fprintf('%.4f\\n', quad(@(x) x, 1, 0)); disp(class(quad(@(x) x, single(0), 1)));",
    "q = quad(@(x) exp(1i*x), 0, pi); fprintf('%.6f %.6f\\n', real(q), imag(q));",
    "lastwarn(''); q = quad(@(x) 1./sqrt(x), 0, 1); [msg, id] = lastwarn; disp(isempty(msg)); disp(abs(q - 2) < 1e-5);",
    "try, quad(@(x) 1, 0, 1), catch e, disp(e.message), end",
    "try, quad(@(x) x, 0, Inf), catch e, disp(e.message), end",
    "try, quad(@(x) x, 0, 1, -1), catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [
    "-0.4605", "[2 19]",
    "13                0   3.81966011e-01       0.01857603", "13     0.3819660113   2.36067977e-01    0.06011329583",
    "13     0.6180339887   3.81966011e-01     0.2546440075",
    "1", "0", "-0.5000", "single", "0.000000 2.000000", "1", "1",
    "quad: the integrand must return a vector of the same length as its input (use array operators such as .* and ./).",
    "quad: The limits of quad must be finite.",
    "quad: tol must be a nonnegative real scalar.",
  ]);
});

test("integral and quadgk reproduce their published examples", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "fprintf('%.15f\\n', integral(@(x) log(x),0,1));",
    // (published: -1.000000000000010; the exact value is -1, and Sagebrush's last digit differs)
    "fprintf('%.14f\\n', integral(@(x) log(x),0,1,AbsoluteTolerance=1e-12,RelativeTolerance=0));",
    // (published: -14.999999999998360; Sagebrush's last digits differ)
    "q = integral(@(x) x.^5.*exp(-x).*sin(x),0,Inf,AbsoluteTolerance=1e-13,RelativeTolerance=1e-8); fprintf('%.12f\\n', q);",
    "fprintf('%.4f\\n', integral(@(x) exp(-x.^2).*log(x).^2,0,Inf));",
    "fun = @(x,c) 1./(x.^3-2*x-c); fprintf('%.4f\\n', integral(@(x) fun(x,5),0,2));",
    "q = integral(@(z) 1./(2*z-1),0,0,Waypoints=[1+1i,1-1i]); fprintf('%.4f %.4f\\n', abs(real(q)), imag(q));",
    "fprintf('%.4f ', integral(@(x) sin((1:5)*x),0,1,ArrayValued=true)); fprintf('\\n');",
    "fprintf('%.4f\\n', integral(@(x) 2*x-x^2,0,1,Vectorized=false));",
    "fprintf('%.4f\\n', quadgk(@(x) exp(x).*log(x),0,1));",
    "q = quadgk(@(z) 1./(2.*z-1),1,1,'Waypoints',[1+1i 0+1i 0-1i 1-1i]); fprintf('%.4f %.4f\\n', abs(real(q)), imag(q));",
    "[Q,errbnd] = quadgk(@(x) sin(2e4*pi*x),0,pi); fprintf('%.4f %.4f\\n', Q, errbnd);",
    // (published: errbnd 2.6323e-12; Sagebrush's estimate is 2.5e-11, below the tolerance too)
    "[Q,errbnd] = quadgk(@(x) sin(2e4*pi*x),0,pi,'MaxIntervalCount',1e5); fprintf('%.4e %d\\n', Q, errbnd < 1e-10);",
  ].join("\n")], { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
  assert.deepEqual(out.trim().split("\n"), [
    "-1.000000010959678", "-1.00000000000001", "-14.999999999998", "1.9475", "-0.4605", "0.0000 -3.1416",
    "0.4597 0.7081 0.6633 0.4134 0.1433 ", "0.6667", "-1.3179", "0.0000 3.1416", "-0.0082 0.5723", "1.6656e-06 1"]);
});

test("integral: an array-valued integrand's components each meet their own tolerance; a large one does not hide a small one's error", () => {
  const out = require("node:child_process").execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "exact = (1 - cos(1000))/1000; q1 = integral(@(x) sin(1000*x), 0, 1);",
    "q = integral(@(x) [1e12; sin(1000*x)], 0, 1, 'ArrayValued', true); fprintf('%d %d\\n', abs(q(1)/1e12 - 1) < 1e-14, abs(q(2) - exact) < 1e-14);",
    "q = integral(@(x) [sin(1000*x); 1e12], 0, 1, 'ArrayValued', true); fprintf('%d %d\\n', abs(q(1) - exact) < 1e-14, abs(q(1) - q1) < 1e-14);",
    "q = integral(@(x) [1e-8*sin(x); x.^2], 0, pi, 'ArrayValued', true); fprintf('%d %d\\n', abs(q(1) - 2e-8) < 1e-20, abs(q(2) - pi^3/3) < 1e-12);",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), ["1 1", "1 1", "1 1"]);
});

test("integral and quadgk: infinite and reversed limits, waypoints, warnings and refusals", () => {
  const { execFileSync } = require("node:child_process");
  const r = require("node:child_process").spawnSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "disp(abs(integral(@(x) exp(-x.^2), -Inf, Inf) - sqrt(pi)) < 1e-8);",
    "disp(abs(integral(@(x) exp(x), -Inf, 2, 'Waypoints', [-5 0]) - exp(2)) < 1e-9);",
    "disp(abs(integral(@(x) exp(x), 1, 0) + (exp(1) - 1)) < 1e-12);",
    "disp(integral(@(x) x, 2, 2)); disp(class(quadgk(@(x) x, single(0), 1)));",
    "lastwarn(''); [q, e] = quadgk(@(x) sin(2e4*pi*x), 0, pi); disp(lastwarn);",
    "lastwarn(''); q = integral(@(x) sin(2e4*pi*x), 0, pi); disp(lastwarn);",
    "try, integral(@(x) 1, 0, 1), catch err, disp(err.message), end",
    "try, integral(@(x) x, 0, 1, 'MaxIntervalCount', 10), catch err, disp(err.message), end",
    "try, quadgk(@(x) x, 0, 1, 'ArrayValued', true), catch err, disp(err.message), end",
    "try, integral(@(x) x, 0, 1, 'AbsTol', -1), catch err, disp(err.message), end",
    // (a waypoint outside the interval doesn't change the integral)
    "disp(integral(@(x) x, 0, 1, 'Waypoints', 2));",
    "lastwarn(''); q = integral(@(x) NaN*x, 0, 1); disp(isnan(q) && ~isempty(lastwarn));",
    "lastwarn(''); q = integral(@(x) 1./x, 0, 1); disp(regexprep(lastwarn, 'bound is \\S+ ', ''));",
    "try, integral(@(x) x, 0, Inf, 'Waypoints', 1i), catch err, disp(err.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(r.stdout.trim().split("\n").map((s: string) => s.trim()), [
    "1", "1", "1", "0", "single",
    "quadgk: more than the limit of 650 subintervals would be needed. The error bound is 5.7e-01. Check that the integral exists; splitting the interval at hard points can help.",
    "integral: more than the limit of 650 subintervals would be needed. The error bound is 5.7e-01. Check that the integral exists; splitting the interval at hard points can help.",
    "integral: the integrand must return an array the size of its input; use array operators (.*, ./, .^) or set ArrayValued.",
    "integral: unknown option 'MaxIntervalCount'.",
    "quadgk: unknown option 'ArrayValued'.",
    "integral: AbsTol must be a nonnegative real scalar.",
    "0.5000", "1",
    "integral: more than the limit of 650 subintervals would be needed. The error Check that the integral exists; splitting the interval at hard points can help.",
    "integral: With complex limits or waypoints, all limits and waypoints must be finite.",
  ]);
});

test("ode45, ode23, odeset, odeget and deval: the pages' published examples, events, output functions and refusals", () => {
  const r = require("node:child_process").spawnSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    // (deval's published example: ode23's cubic interpolant is exact for t^3/3)
    "sol = ode23(@(t,y) t^2, [0 3], 0); x = linspace(0,3,7); [y,yp] = deval(sol,x); disp(mat2str(round(y * 1e4) / 1e4)); disp(mat2str(round(yp * 1e4) / 1e4));",
    // (the solution structure's fields, as the ode45 page's example shows them)
    "vdp1 = @(t,y) [y(2); (1-y(1)^2)*y(2)-y(1)]; sol = ode45(vdp1,[0 20],[2 0]); disp(strjoin(fieldnames(sol)', ' ')); disp(mat2str(size(sol.y, 1)));",
    "y = deval(sol, [5 10], 1); disp(mat2str(size(y)));",
    // (odeset's published structure: its 23 fields in order, \"on\" stored as 'on')
    "o = odeset(RelTol=1e-8,AbsTol=1e-10); o = odeset(o,AbsTol=1e-9); f = fieldnames(o); disp(numel(f)); disp([f{1} ' ' f{end}]); disp(o.AbsTol); disp(o.RelTol);",
    "o = odeset(RelTol=1e-8,AbsTol=1e-9,Stats=\"on\"); disp(class(o.Stats)); disp(odeget(o, 'Stats')); disp(odeget(o, 'MaxStep', 0.5));",
    // (Refine: 4 by default for ode45, 1 for ode23, the points between each step's ends)
    "[t,y] = ode45(@(t,y) -y, [0 1], 1); [t1,y1] = ode45(@(t,y) -y, [0 1], 1, odeset('Refine', 1)); disp(numel(t) - 1 == 4 * (numel(t1) - 1));",
    "[t,y] = ode45(@(t,y) -y, [0 0.5 1], 1); disp(mat2str(t')); disp(max(abs(y - exp(-t))) < 1e-5);",
    // (a terminal event with a direction: a falling ball reaching the ground)
    "ev = @(t,y) deal(y(1), 1, -1); o = odeset('Events', ev, 'RelTol', 1e-8, 'AbsTol', 1e-10);",
    "[t,y,te,ye,ie] = ode45(@(t,y) [y(2); -9.8], [0 10], [10; 0], o); disp(abs(te - sqrt(20/9.8)) < 1e-8); disp(ie); disp(t(end) == te);",
    "opts = odeset('Stats','on'); [t,y] = ode23(@(t,y) -y, [0 1], 1, opts);",
    // (a pole at t = 1: the steps shrink to the smallest the precision allows,
    // and the integration ends there with a warning instead of stepping across)
    "lastwarn(''); [t,y] = ode45(@(t,y) 1/(1-t), [0 2], 0); disp(t(end) < 1 && t(end) > 1 - 1e-10); disp(~isempty(lastwarn));",
    "lastwarn(''); [t,y] = ode23(@(t,y) 1/(1-t), [0 2], 0); disp(t(end) < 1 && t(end) > 1 - 1e-10); disp(~isempty(lastwarn));",
    "try, ode45(@(t,y) -y, [0 1], 1, odeset('Mass', 1)), catch e, disp(e.message), end",
    "try, ode45(@(t,y) [y; y], [0 1], 1), catch e, disp(e.message), end",
    "try, ode45(@(t,y) -y, [0 1 0.5], 1), catch e, disp(e.message), end",
    "try, odeset('Bogus', 1), catch e, disp(e.message), end",
    "try, odeset('RelTol', -1), catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  const lines = r.stdout.trim().split("\n").map((s: string) => s.trim());
  assert.deepEqual(lines.slice(0, 13), [
    "[0 0.0417 0.3333 1.125 2.6667 5.2083 9]", "[0 0.25 1 2.25 4 6.25 9]",
    "solver extdata x y stats idata", "2", "[1 2]",
    "23", "AbsTol InitialSlope", "1.0000e-09", "1.0000e-08", "char", "on", "0.5000", "1",
  ]);
  assert.deepEqual(lines.slice(13, 18), ["[0 0.5 1]", "1", "1", "1", "1"]);
  assert.match(lines[18], /^\d+ successful steps$/);
  assert.match(lines[19], /^\d+ failed attempts$/);
  assert.match(lines[20], /^\d+ function evaluations$/);
  assert.deepEqual(lines.slice(21, 25), ["1", "1", "1", "1"]);
  assert.match(r.stderr, /ode45: the integration stopped at t = 1: /);
  assert.deepEqual(lines.slice(25), [
    "ode45: the Mass option is not supported in Sagebrush.",
    "ode45: the ODE function must return a vector of length 1 (as y0).",
    "ode45: the entries of tspan must be strictly increasing or strictly decreasing.",
    "odeset: unrecognized property name 'Bogus'.",
    "odeset: RelTol must be a positive scalar.",
  ]);
});

test("integral2 and integral3 reproduce their published examples by the iterated method, and the tiled one where it is asked for", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "fun = @(x,y) 1./(sqrt(x+y).*(1+x+y).^2); fprintf('%.4f\\n', integral2(fun,0,1,0,@(x) 1 - x));",
    "polarfun = @(theta,r) fun(r.*cos(theta),r.*sin(theta)).*r; fprintf('%.4f\\n', integral2(polarfun,0,pi/2,0,@(theta) 1./(sin(theta)+cos(theta))));",
    "a = 3; b = 5; fprintf('%.15e\\n', integral2(@(x,y) a*x.^2+b*y.^2,0,5,-5,0,Method=\"iterated\",AbsoluteTolerance=0,RelativeTolerance=1e-10));",
    "fprintf('%.4f\\n', integral2(@(x,y) log(x^2+y^2),0,2,0,2,Vectorized=false));",
    "fprintf('%.4f\\n', integral3(@(x,y,z) y.*sin(x)+z.*cos(x),0,pi,0,1,-1,1));",
    "fprintf('%.4f\\n', integral3(@(x,y,z) x.*cos(y)+x.^2.*cos(z),-1,1,@(x)-sqrt(1-x.^2),@(x) sqrt(1-x.^2),@(x,y)-sqrt(1-x.^2-y.^2),@(x,y) sqrt(1-x.^2-y.^2)));",
    "fprintf('%.4f\\n', integral2(fun,0,1,0,@(x) 1 - x,Method=\"tiled\"));",
    "try, integral2(@(x,y) x.*y,0,Inf,0,1,Method=\"tiled\"), catch e, disp(e.message), end",
    "try, integral2(@(x,y) x.*y,0,1,0,1,Waypoints={0.5, 0.5}), catch e, disp(e.message), end",
    "try, integral2(@(x,y) 1,0,1,0,1), catch e, disp(e.message), end",
    "try, integral3(@(x,y,z) x,0,1,0,1,0,1,'Bogus',1), catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [
    "0.2854", "0.2854", "1.666666666666667e+03", "2.6010", "2.0000", "0.7796", "0.2854",
    "integral2: the \"tiled\" method needs finite limits; use \"iterated\".",
    "integral2: Waypoints are not supported in Sagebrush.",
    "integral2: the integrand and limit functions must return arrays the size of their inputs; use array operators (.*, ./, .^) or set Vectorized to false.",
    "integral3: unknown option 'Bogus'.",
  ]);
});

test("integral2 and integral3 take complex integrands, and refuse complex limits and a Method that is not text", () => {
  const out = require("node:child_process").execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "p = @(q) fprintf('%.10g %.10g\\n', real(q), imag(q));",
    "p(integral2(@(x,y) (1+2i)*x, 0, 1, 0, 2)); p(integral2(@(x,y) (1+2i)*x, 0, 1, 0, 2, 'Method', 'tiled'));",
    "p(integral3(@(x,y,z) (1+2i)*z, 0, 1, 0, 1, 0, 2, 'Method', 'tiled'));",
    "p(integral2(@(x,y) (1+2i), 0, 1, 0, 1, 'Method', 'tiled', 'Vectorized', false));",
    "try, integral2(@(x,y) x.*y, 0, 1, @(x) 1i*x, 1), catch e, disp(e.message), end",
    "try, integral2(@(x,y) x.*y, 0, 1, 0, 1, 'Method', 17), catch e, disp(e.message), end",
    "try, integral3(@(x,y,z) x, 0, 1, 0, 1, 0, 1, 'Method', 17), catch e, disp(e.message), end",
    "fprintf('%.15g %.15g\\n', integral2(@(x,y) x.*y, 0, 1, 0, @(x) x), integral3(@(x,y,z) x + y + z, 0, 1, 0, 1, 0, 1, 'Method', 'iterated'));",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), ["1 2", "1 2", "2 4", "1 2", "integral2: complex limits are not supported in Sagebrush.",
    'integral2: Method must be "auto", "tiled" or "iterated".', 'integral3: Method must be "auto", "tiled" or "iterated".', "0.125 1.5"]);
});

test("ode45 and ode23: OutputFcn in the solution-structure form too; deval only on the solution's own interval", () => {
  const r = require("node:child_process").spawnSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    // (a stop request ends the integration whatever the outputs, with OutputSel too)
    "for solver = {@ode45, @ode23}",
    "  o = odeset('OutputFcn', @(t,y,flag) isempty(flag), 'MaxStep', .2);",
    "  s = solver{1}(@(t,y) 1, [0 2], 0, o); [t, y] = solver{1}(@(t,y) 1, [0 2], 0, o);",
    "  o2 = odeset(o, 'OutputSel', 2); s2 = solver{1}(@(t,y) [1; 2], [0 2], [0; 0], o2);",
    "  fprintf('%.12g %.12g %.12g\\n', s.x(end), t(end), s2.x(end));",
    "end",
    // (a terminal event inside a step: deval at, just inside, and beyond the end; forward and backward)
    "s = ode45(@(t,y) 1, [0 2], 0, odeset('Events', @(t,y) deal(t - .35, 1, 1), 'MaxStep', .2));",
    "fprintf('%.12g %.12g %.12g\\n', s.x(end), deval(s, .35), deval(s, .3499)); try, deval(s, .36), catch e, disp(e.message), end",
    "s = ode45(@(t,y) -1, [2 0], 2, odeset('Events', @(t,y) deal(t - 1.65, 1, 0), 'MaxStep', .2));",
    "fprintf('%.12g %.12g %.12g\\n', s.x(end), deval(s, 1.65), deval(s, 1.6501)); try, deval(s, 1.64), catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(r.stdout.trim().split("\n"), [
    "0.0001 0.0001 0.0001", "0.0001 0.0001 0.0001",
    "0.35 0.35 0.3499", "deval: the points must lie in the interval of integration, [sol.x(1) sol.x(end)].",
    "1.65 2.35 2.3499", "deval: the points must lie in the interval of integration, [sol.x(1) sol.x(end)].",
  ]);
});

test("quad stops at 100000 evaluations, Sagebrush's own limit, with a warning and the value so far", () => {
  const r = require("node:child_process").spawnSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "[q, n] = quad(@(x) sin(1e6*x), 0, 1, 1e-14); disp(n > 10001 && n <= 100000);",
    "[q, n] = quad(@(x) exp(x), 0, 1); disp(n < 10001);",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(r.stdout.trim().split("\n").map((s: string) => s.trim()), ["1", "1"]);
  assert.match(r.stderr, /Warning: quad: stopped after \d+ function evaluations; the result may miss the tolerance\./);
});

test("lsqnonneg keeps a solution of any scale: positivity tested exactly, as Lawson and Hanson's steps 6 to 11", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    // (a scaled identity: TolX grows with C, but x = 1e-8 is a solution, not a zero)
    "[x,r,res,e,o,l] = lsqnonneg(1e8*eye(2), ones(2,1)); fprintf('%.15g %.15g %.15g %d %.15g %.15g\\n', x, r, e, l);",
    // (mixed active and passive variables, at two scales: the same x, the duals scaled, optimality held)
    "[x,r,res,e,o,l] = lsqnonneg(eye(2), [1;-2]); fprintf('%.15g %.15g %.15g %d %.15g %.15g\\n', x, r, e, l);",
    "[x,r,res,e,o,l] = lsqnonneg(1e8*eye(2), 1e8*[1;-2]); fprintf('%.15g %.15g %.15g %d %.15g %.15g\\n', x, r, e, l);",
    "C = [0.0372 0.2869; 0.6861 0.7071; 0.6233 0.6245; 0.6344 0.6170]; d = [0.8587; 0.1781; 0.0747; 0.8405];",
    "[x1,r1] = lsqnonneg(C, d); [x2,r2,~,e2,~,l2] = lsqnonneg(1e-6*C, d);",
    "fprintf('%d %d %d\\n', abs(x2(2)*1e-6 - x1(2)) < 1e-12, abs(r2 - r1) < 1e-12, e2); disp(all(x2 >= 0) && all(l2 <= 1e-10) && abs(l2(2)) < 1e-10);",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), ["1e-08 1e-08 0 1 0 0", "1 0 4 1 0 -2", "1 0 4e+16 1 0 -2e+16", "1 1 1", "   1"]);
});

test("eigs: the page's output orders, k beyond n, failure treatment and flag, option structures, a Cholesky B, and the refusals", () => {
  const r = require("node:child_process").spawnSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "n = 100; e = ones(n,1); T = spdiags([-e 2*e -e], -1:1, n, n);",
    "disp(mat2str(round(eigs(T, 3, 'smallestabs')' * 1e6) / 1e6));",
    "disp(mat2str(round(eigs(T, 3, 'smallestreal')' * 1e6) / 1e6));",
    "disp(mat2str(round(eigs(diag(1:10), 5, 'bothendsreal')')));",
    "R = [0 -5; 5 0]; C = blkdiag(R, 2*R, diag(1:20));",
    "disp(mat2str(round(imag(eigs(C, 3, 'bothendsimag', 'SubspaceDimension', 12))')));",
    "disp(mat2str(round(imag(eigs(C, 2, 'largestimag', 'SubspaceDimension', 12))')));",
    "disp(mat2str(size(eigs(diag(1:5), 9))));",
    "d = eigs(T, 6, 'largestabs', 'MaxIterations', 1, 'SubspaceDimension', 8); disp(mat2str(isnan(d')));",
    "[V, D, flag] = eigs(T, 6, 'largestabs', 'MaxIterations', 1, 'SubspaceDimension', 8); disp(flag);",
    "d = eigs(T, 6, 'largestabs', 'MaxIterations', 1, 'SubspaceDimension', 8, 'FailureTreatment', 'drop'); disp(numel(d) < 6);",
    "d = eigs(T, 6, 'largestabs', 'MaxIterations', 1, 'SubspaceDimension', 8, 'FailureTreatment', 'keep'); disp(any(isnan(d)));",
    "opts.tol = 1e-10; opts.p = 30; disp(round(eigs(T, 1, 'largestabs', opts) * 1e6) / 1e6);",
    "B = spdiags([e 4*e e], -1:1, n, n); Rb = chol(full(B)); d1 = eigs(T, B, 3); d2 = eigs(T, Rb, 3, 'largestabs', 'IsCholesky', true); disp(max(abs(d1 - d2)) < 1e-10);",
    "disp(class(eigs(single(diag(1:30)), 2)));",
    "try, eigs(T, 3, 'bogus'), catch err, disp(err.message), end",
    "try, eigs(T, 3, 'si'), catch err, disp(err.message), end",
    "try, eigs(T, 10, 'largestabs', 'SubspaceDimension', 10), catch err, disp(err.message), end",
    "try, eigs(T + 1i*speye(n), 3), catch err, disp(err.message), end",
    "try, eigs(diag(1:20), 3, 4), catch err, disp(err.message), end",
    "try, eigs(T, 3, 'largestabs', 'Tolerance', -1), catch err, disp(err.message), end",
    // (the smallest subspace the page allows, k+1 (Hermitian) or k+2: the vectors returned match the values)
    "[V,D,flag] = eigs(T,6,'largestabs','SubspaceDimension',7,'FailureTreatment','keep'); disp(max(abs(diag(V'*T*V) - diag(D))) < 1e-10);",
    "N = spdiags([(1:60)' ones(60,1) -ones(60,1)], [0 1 -1], 60, 60); [V,D,flag] = eigs(N,3,'largestabs','SubspaceDimension',5,'FailureTreatment','keep');",
    "r = 0; for j = 1:3, r = max(r, norm(N*V(:,j) - D(j,j)*V(:,j))); end, disp(r < 1e-6 || flag == 1);",
    "try, eigs(diag(1:10),2,'largestimag'), catch err, disp(err.message), end",
    // (shift-invert needs no inverse of B, which may then be singular; tiny but nonsingular A - sigma*B is fine)
    "disp(eigs(diag([1 2 3 4]), diag([1 1 0 0]), 1, 0.5, 'IsSymmetricDefinite', true));",
    "disp(mat2str(eigs(diag([1 2 3 4]*1e-100), 2, 0)' * 1e100, 6));",
    // (a repeated eigenvalue: V is still B-orthonormal)
    "Bm = [2 1 0;1 2 1;0 1 2]; [V,D] = eigs(3*Bm, Bm, 3); disp(max(max(abs(V'*Bm*V - eye(3)))) < 1e-12);",
    // (single precision from A, B, StartVector or Afun's result only)
    "disp(class(eigs(diag(1:30), single(2)))); disp(class(eigs(diag(1:30), 2, 'largestabs', 'StartVector', single(ones(30,1)))));",
    "disp(class(eigs(@(x) single(diag(1:30))*x, 30, 2)));",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(r.stdout.trim().split("\n").map((s: string) => s.trim()), [
    "[0.000967 0.003869 0.008701]", "[0.000967 0.003869 0.008701]", "[1 2 8 9 10]", "[10 -10 5]", "[10 5]", "[5 1]",
    "[true true true true true true]", "1", "1", "0", "3.9990", "1", "single",
    "eigs: unknown sigma 'bogus'.",
    "eigs: unknown sigma 'si' (for a real A, 'si' is not one of the page's names).",
    "eigs: SubspaceDimension must be at least k+1 (k+2 when the problem is not Hermitian).",
    "eigs: complex matrices, shifts and start vectors are not supported in Sagebrush.",
    "eigs: the shifted operator A - sigma*B is singular; sigma may not be an eigenvalue. Use a sigma near the eigenvalue instead.",
    "eigs: Tolerance must be a positive number.",
    "1", "1", "eigs: 'largestimag' is for nonsymmetric problems; a symmetric (Hermitian) problem's eigenvalues are real.",
    "1", "[1 2]", "1", "double", "single", "single",
  ]);
  // (the warning when not every value converged and flag is not asked for)
  assert.equal((r.stderr.match(/Warning: eigs: 0 of the 6 requested eigenvalues converged\./g) || []).length, 3);
});

test("eigs: a complex Afun refused; complex pairs through real solves; CholeskyPermutation; FailureTreatment's values", () => {
  const r = require("node:child_process").spawnSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    // (an operator with complex results: refused, in the dense and the iterative paths, never a wrong answer)
    "try, eigs(@(x) 1i*x, 4, 1), catch err, disp(err.message), end",
    "try, eigs(@(x) 1i*x, 40, 1), catch err, disp(err.message), end",
    "disp(eigs(@(x) [2 0; 0 3]*x, 2, 1));",
    // (generalized and shift-invert problems with a complex pair: the real LU keeps the Ritz vectors' imaginary parts)
    "A = blkdiag([0 -5; 5 0], diag(1:25)); [V,D,f] = eigs(A, eye(27), 2, 'LI', 'SubspaceDimension', 26, 'MaxIterations', 3, 'Tolerance', 1e-8);",
    "disp(f); disp(mat2str(round(sort(imag(diag(D)))'))); disp(norm(A*V - V*D, 'fro') < 1e-6);",
    "A = blkdiag([0 -1; 1 0], diag(5:29)); [V,D,f] = eigs(A, 2, 'SM', 'MaxIterations', 3);",
    "disp(f); disp(mat2str(round(sort(imag(diag(D)))'))); disp(norm(A*V - V*D, 'fro') < 1e-10);",
    "fn = @(x) A \\ x; [V,D,f] = eigs(fn, 27, 2, 'SM', 'MaxIterations', 3); disp(f); disp(mat2str(round(sort(imag(diag(D)))')));",
    // (CholeskyPermutation p: R'*R = B(p, p); a nonidentity factor and permutation give B's eigenvalues)
    "disp(mat2str(eigs(diag(1:4), eye(4), 2, 'LM', 'IsCholesky', true, 'CholeskyPermutation', [2 1 3 4])'));",
    "Bm = [4 1 0 0; 1 3 1 0; 0 1 5 2; 0 0 2 6]; Am = diag([1 2 3 4]) + 0.1*ones(4); p = [3 1 4 2]; R = chol(Bm(p,p));",
    "disp(max(abs(eigs(Am, Bm, 2) - eigs(Am, R, 2, 'largestabs', 'IsCholesky', true, 'CholeskyPermutation', p))) < 1e-12);",
    "try, eigs(diag(1:4), eye(4), 2, 'smallestabs', 'IsCholesky', true, 'CholeskyPermutation', [2 1 3 4]), catch err, disp(err.message), end",
    "try, eigs(diag(1:4), eye(4), 2, 'LM', 'IsCholesky', true, 'CholeskyPermutation', [1 1 3 4]), catch err, disp(err.message), end",
    "try, eigs(diag(1:4), eye(4), 2, 'LM', 'CholeskyPermutation', [2 1 3 4]), catch err, disp(err.message), end",
    // (FailureTreatment: one of the three words, as a name-value pair or a field)
    "try, eigs(diag(1:5), 2, 'LM', 'FailureTreatment', 17), catch err, disp(err.message), end",
    "o.fail = 17; try, eigs(diag(1:5), 2, 'LM', o), catch err, disp(err.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.equal(r.stderr, "");
  assert.deepEqual(r.stdout.trim().split("\n").map((s: string) => s.trim()), [
    "eigs: Afun returned complex values: complex operators are not supported in Sagebrush.",
    "eigs: Afun returned complex values: complex operators are not supported in Sagebrush.",
    "3",
    "0", "[-5 5]", "1",
    "0", "[-1 1]", "1",
    "0", "[-1 1]",
    "[4 3]",
    "1",
    "eigs: CholeskyPermutation cannot be used with 'smallestabs' or a numeric sigma, as the documentation says.",
    "eigs: CholeskyPermutation must be a permutation of 1:n.",
    "eigs: CholeskyPermutation is for IsCholesky true (B given as its Cholesky factor).",
    "eigs: FailureTreatment must be 'replacenan', 'keep' or 'drop'.",
    "eigs: FailureTreatment must be 'replacenan', 'keep' or 'drop'.",
  ]);
});

test("numgrid and delsq reproduce the published L-shaped grids, counts and nonzeros, and refuse the regions nothing pins", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "g = numgrid('L',10); disp(mat2str(g(2:9, 2:9)));",
    "G = numgrid('L',32); disp(sum(G(:)>0));",
    "A = delsq(numgrid('L',65)); disp(mat2str(size(A))); disp(nnz(A)); disp(issparse(A));",
    "disp(size(delsq(numgrid('L',12)), 1)); disp(nnz(delsq(numgrid('S',200))));",
    "disp(mat2str(full(delsq(numgrid('S',4)))));",
    "try, numgrid('C', 10), catch e, disp(e.message), end",
    "try, numgrid('Q', 10), catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [
    "[1 5 9 13 17 25 33 41;2 6 10 14 18 26 34 42;3 7 11 15 19 27 35 43;4 8 12 16 20 28 36 44;0 0 0 0 21 29 37 45;0 0 0 0 22 30 38 46;0 0 0 0 23 31 39 47;0 0 0 0 24 32 40 48]",
    "675", "[2945 2945]", "14473", "1", "75", "195228",
    "[4 -1 -1 0;-1 4 0 -1;-1 0 4 -1;0 -1 -1 4]",
    "numgrid: the region 'C' is not supported in Sagebrush (only 'S' and 'L').",
    "numgrid: unknown region 'Q'.",
  ]);
});

test("eig uses B, its options and the left eigenvectors as documented, and refuses what it cannot do", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    // (the page's examples: left eigenvectors, a generalized pair with complex eigenvalues)
    "A = [1 7 3; 2 9 12; 5 22 7]; [V,D,W] = eig(A); disp(mat2str(round(sort(diag(D))' * 1e4) / 1e4)); disp(max(max(abs(W'*A - D*W'))) < 1e-12);",
    "A = [1/sqrt(2) 0; 0 1]; B = [0 1; -1/sqrt(2) 0]; [V,D] = eig(A,B); disp(mat2str(round(imag(diag(D))'))); disp(max(max(abs(A*V - B*V*D))) < 1e-12);",
    "T = [2 -1 0; -1 2 -1; 0 -1 2]; Bs = [4 1 0; 1 4 1; 0 1 4]; [V, D, W] = eig(T, Bs); disp(max(max(abs(V'*Bs*V - eye(3)))) < 1e-12); disp(isequal(V, W));",
    "disp(mat2str(size(eig(T, 'matrix')))); [V, D] = eig(T, 'vector'); disp(mat2str(size(D)));",
    "disp(round(sort(eig(eye(2), [3 6; 4 8]))' * 1e10) / 1e10);",
    "[V,D] = eig(Bs, T, 'qz'); disp(max(max(abs(Bs*V - T*V*D))) < 1e-12); disp(max(abs(sort(diag(D)) - eig(Bs, T))) < 1e-12);",
    // (complex: 2 -+ sqrt(1 + 2i))
    "disp(mat2str(round(sort(eig([1 1i; 2 3])) * 1e4) / 1e4));",
    "try, eig(eye(2), 'bogus'), catch e, disp(e.message), end",
    "try, eig(eye(2), 'chol'), catch e, disp(e.message), end",
    // (one output: NaN for each eigenvalue, the page's result for an Inf or NaN since R2021b; eigenvectors are refused)
    "disp(mat2str(eig([1 NaN; 0 1]))); disp(mat2str(eig([Inf 0; 0 1])));", "try, [V, D] = eig([1 NaN; 0 1]); catch e, disp(e.message), end",
    "A = [1 2;3 4]; B = [1 1;1 1+2^-40]; [V,D] = eig(A, B); disp(max(max(abs(A*V/D - B*V))) < 1e-14);",
    // (single inputs give single outputs; a symmetric but indefinite pencil's W is not V)
    "disp(class(eig(single([1 2;3 4])))); disp(class(eig(single([1 0;0 2]), single(eye(2)))));",
    "[V,D,W] = eig(single([1 2;3 4])); disp([class(V) ' ' class(D) ' ' class(W)]);",
    "[V,D,W] = eig([0 1;1 0],[1 0;0 -1]); disp(isequal(V,W)); disp(max(max(abs(W'*[0 1;1 0] - D*W'*[1 0;0 -1]))) < 1e-12);",
    // ("chol" is refused, not replaced by B \\ A, when A is not symmetric or B not positive definite)
    "try, eig([1 2; 3 4], eye(2), 'chol'), catch e, disp(e.message), end",
    "try, eig(eye(2), diag([1 -1]), 'chol'), catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [
    "[-7.9759 -0.5789 25.5548]", "1", "[1 -1]", "1", "1", "1", "[3 3]", "[3 1]",
    "0.0909       Inf", "1", "1",
    "[0.728-0.7862i;3.272+0.7862i]",
    "eig: invalid option 'bogus'.", "eig: invalid option 'chol'.",
    "[NaN;NaN]", "[NaN;NaN]", "eig: the input must not contain Inf or NaN.",
    "1",
    "single", "single", "single single single", "0", "1",
    ...Array(2).fill("eig: the \"chol\" algorithm needs a symmetric A and a symmetric positive definite B; Sagebrush does not fall back to another algorithm when it is asked for."),
  ]);
});

test("qz, ordqz and ordeig: the factors, both modes, the vectors, each kind of order, and what is refused", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    // (the page's examples)
    "A = [10 -7; -3 2]; B = [7 3; 12 9]; [AA,BB,Q,Z,V,W] = qz(A, B); disp(round(abs(V)*1e4)/1e4), disp(round(abs(W)*1e4)/1e4)",
    "a = diag(AA); b = diag(BB); disp([norm(Q*A*Z-AA) norm(Q*B*Z-BB) norm(A*V*diag(b)-B*V*diag(a))/10 norm(diag(b)*W'*A-diag(a)*W'*B)/10] < 1e-13)",
    "A = [1/sqrt(2) 1 0; 0 1 1; 0 1/sqrt(2) 1]; B = [0 1 1; -1/sqrt(2) 0 1; 1 -1/sqrt(2) 0];",
    "[AA,BB,Q,Z] = qz(A, B); disp([isreal(AA) istriu(AA) istriu(BB) norm(Q*A*Z-AA) < 1e-13])",
    "[AA,BB,Q,Z,V,W] = qz(A, B, 'real'); disp([isreal(AA) istriu(AA) isreal(V) norm(Q*B*Z-BB) < 1e-13]), e = ordeig(AA, BB); disp(round(sort(real(e))'*1e4)/1e4)",
    "for i = 1:2, if AA(i+1,i) ~= 0, V(:,i:i+1) = V(:,i:i+1)*[1 1;1i -1i]; W(:,i:i+1) = W(:,i:i+1)*[1 1;1i -1i]; end, end",
    "disp([norm(A*V-B*V*diag(e)) norm(W'*A-diag(e)*W'*B)] < 1e-13)",
    // (each order: the leading eigenvalues; a singular B's infinite one counts to 'rhp' and 'udo', one on the circle to 'udo')
    "D = diag([3 -2 0.5 -0.25 1 7]); E = diag([1 1 1 1 1 0]); [AA,BB,Q,Z] = qz(D, E); e = ordeig(AA, BB);",
    "for k = {'lhp','rhp','udi','udo'}, [S,T,U,X] = ordqz(AA,BB,Q,Z,k{1}); disp(mat2str(ordeig(S,T)')), disp(norm(U*D*X-S) < 1e-13), end",
    "[S,T] = ordqz(AA,BB,Q,Z,[1 2 3 1 2 3]); disp(mat2str(ordeig(S,T)')); [S,T] = ordqz(AA,BB,Q,Z,e == 1); f = ordeig(S,T); disp(f(1))",
    "disp(class(qz(single(A), B))); disp(mat2str(ordeig([1 2;0 3])))",
    "try, ordeig([1 2;3 4;5 6]), catch e, disp(e.message), end", "try, ordeig(magic(3)), catch e, disp(e.message), end",
    "try, qz([1 NaN;0 1], eye(2)), catch e, disp(e.message), end", "try, qz(eye(2), eye(2), 'x'), catch e, disp(e.message), end",
    "try, ordqz(AA,BB,Q,Z,[1 2]), catch e, disp(e.message), end", "try, ordqz(AA,BB,2*Q,Z,'lhp'), catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim().replace(/ +/g, " ")), [
    "0.7031 0.6960",
    "1.0000 1.0000",
    "1.0000 0.2929",
    "0.4537 1.0000",
    "1 1 1 1",
    "0 1 1 1",
    "1 0 1 1",
    "0.1381 0.5000 0.5000",
    "1 1",
    "[-2 -0.25 3 0.5 1 Inf]",
    "1",
    "[3 0.5 1 Inf -2 -0.25]",
    "1",
    "[0.5 -0.25 3 -2 1 Inf]",
    "1",
    "[3 -2 1 Inf 0.5 -0.25]",
    "1",
    "[0.5 Inf -2 1 3 -0.25]",
    "1",
    "single",
    "[1;3]",
    "ordeig: the Schur form must be a square matrix.",
    "ordeig: T is not a Schur form (upper triangular; for a real one, with 2-by-2 blocks on the diagonal).",
    "qz: the matrices must not contain infs or NaNs.",
    "qz: the mode must be 'complex' or 'real'.",
    "ordqz: select or clusters must have an element for each eigenvalue.",
    "ordqz: the matrices are no factors of a qz decomposition.",
  ]);
});

test("psi, beta, betaln, erfcx, erfinv, erfcinv and expint keep their documented domains and Sagebrush's choices", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    // (values where Octave's are less accurate: mpmath's are 26.2094699605161, 15.0655747025926, 6.60158062235514)
    "fprintf('%.14g %.14g %.14g\\n', erfcinv(1e-300), erfcinv(1e-100), erfcinv(1e-20));",
    "fprintf('%.16g %.16g\\n', -psi(1), psi(1, 2));",
    // (the right-hand limits at 0, and psi(Inf), where Octave gives NaN and -0.5772)
    "disp([psi(0) psi(1, 0) psi(2, 0) psi(Inf) psi(1, Inf)]);",
    "try, psi(-1), catch e, disp(e.message), end",
    "try, psi(1i), catch e, disp(e.message), end",
    "try, psi(1.5, 2), catch e, disp(e.message), end",
    "try, psi([1 2], 2), catch e, disp(e.message), end",
    "try, psi(101, 2), catch e, disp(e.message), end",
    "try, beta(-1, 2), catch e, disp(e.message), end",
    "try, betaln(2, -0.5), catch e, disp(e.message), end",
    "try, beta([1 2], [1 2 3]), catch e, disp(e.message), end",
    "try, erfinv(0.5i), catch e, disp(e.message), end",
    "try, erfcx(int8(3)), catch e, disp(e.message), end",
    "disp(class(expint(single(2)))); disp(isreal(expint(2))); disp(isreal(expint(-2)));",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim().replace(/\s+/g, " ")), [
    "26.209469960516 15.065574702593 6.6015806223551",
    "0.5772156649015329 0.6449340668482264",
    "-Inf Inf -Inf Inf 0",
    "psi: X must be real and nonnegative.",
    "psi: X must be real and nonnegative.",
    "psi: k must be a nonnegative integer scalar.",
    "psi: k must be a nonnegative integer scalar.",
    "psi: Sagebrush covers k <= 100.",
    "beta: Z must be real and nonnegative.",
    "betaln: W must be real and nonnegative.",
    "beta: Z and W must be the same size, or one of them a scalar.",
    "erfinv: x must be real.",
    "Undefined function 'erfcx' for input arguments of type 'int8'.",
    "single", "1", "0",
  ]);
});

test("ellipke, ellipj and legendre keep their documented domains", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    // (a high order next to 1, where Octave's value is less accurate: mpmath's is 4.83973510425242e-18)
    "Q = legendre(12, 0.999999); fprintf('%.14g\\n', Q(11));",
    "[K, E] = ellipke(1); disp([K E]);",
    "try, ellipke(-0.1), catch e, disp(e.message), end",
    "try, ellipke(2), catch e, disp(e.message), end",
    "try, ellipke(0.5, -1), catch e, disp(e.message), end",
    "try, ellipj(1, 1.5), catch e, disp(e.message), end",
    "try, ellipj(1i, 0.5), catch e, disp(e.message), end",
    "try, ellipj([1 2], [0.1 0.2 0.3]), catch e, disp(e.message), end",
    "try, legendre(2, 1.5), catch e, disp(e.message), end",
    "try, legendre(-1, 0.5), catch e, disp(e.message), end",
    "try, legendre(1.5, 0.5), catch e, disp(e.message), end",
    "try, legendre(2, 0.5, 'bogus'), catch e, disp(e.message), end",
    "try, ellipj(Inf, 0.5), catch e, disp(e.message), end",
    "disp(class(legendre(2, single(0.3)))); [s, c, d] = ellipj(single(1), 0.5); disp(class(d));",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim().replace(/\s+/g, " ")), [
    "4.8397351042524e-18",
    "Inf 1",
    "ellipke: M must be in the range 0 <= M <= 1.",
    "ellipke: M must be in the range 0 <= M <= 1.",
    "ellipke: tol must be a nonnegative real scalar.",
    "ellipj: M must be in the range 0 <= M <= 1.",
    "ellipj: U must be real.",
    "ellipj: U and M must be the same size, or one of them a scalar.",
    "legendre: X must be real and in the range -1 <= X <= 1.",
    "legendre: n must be a nonnegative integer scalar.",
    "legendre: n must be a nonnegative integer scalar.",
    "legendre: normalization must be 'unnorm', 'sch' or 'norm'.",
    "ellipj: U must be finite in Sagebrush.",
    "single", "single",
  ]);
});

test("MATLAB stem keeps its series color, markers and legend without a pyplot baseline", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  await s.handle({ id: 1, code: "close all; stem([1 2], [-1 2]); legend('samples')", matlab: true });
  const svg = msgs.find((m) => m.id === 1 && m.display).display["image/svg+xml"];
  assert.doesNotMatch(svg, /stroke="#d62728"/);
  assert.match(svg, /<path d="M[\d. ]+L[\d. ]+M[\d. ]+L[\d. ]+" fill="none" stroke="#0072bd" stroke-width="1\.2"/);
  assert.equal((svg.match(/<circle [^>]*r="4" fill="#0072bd"/g) ?? []).length, 2);
  assert.match(svg, /<g class="sb-legend">.*>samples<\/text>/);
});

test("a legend in 3-D axes is drawn: surfaces' swatches (colormapped at the middle of CLim), lines, markers, stems", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  const cells = [
    // (the colormap's middle color: row floor(m / 2) + 1 of m)
    // (close all: the session's figures are those earlier tests left)
    "close all; surf(peaks(20)); legend('peaks'); cm = colormap; fprintf('#%02x%02x%02x %d\\n', round(cm(floor(size(cm, 1) / 2) + 1, :) * 255), size(cm, 1))",
    "mesh(peaks(20)); legend('m')",
    "surf(peaks(5)); shading interp; legend('i')",
    "surf(peaks(5), 'FaceColor', 'r'); hold on; t = 0:0.1:5; plot3(t, t, t, 'k--'); scatter3([1 2], [1 2], [1 2], 'filled');\n" +
      "stem3([1 2], [2 1], [3 4]); legend('surface', 'line', 'points', 'stems', 'Location', 'northwest'); hold off",
    "plot3(1:3, 1:3, 1:3); legend('a'); legend('off')",
  ];
  for (let i = 0; i < cells.length; i++) await s.handle({ id: i + 1, code: cells[i], matlab: true });
  const legend = (id: number) => {
    const svg = msgs.find((m) => m.id === id && m.display)?.display["image/svg+xml"] ?? "";
    return svg.match(/<g class="sb-legend">.*?<\/g>/)?.[0] ?? null;
  };
  const swatch = (id: number) => legend(id)?.match(/<rect x="[^"]*" y="[^"]*" width="22" height="10"([^/]*)\/>/)?.[1].trim();
  const [mid, rows] = msgs.filter((m) => m.id === 1 && m.stream === "stdout").map((m) => m.text).join("").trim().split(" ");
  assert.match(mid, /^#[0-9a-f]{6}$/);
  assert.equal(rows, "256");
  assert.equal(swatch(1), `fill="${mid}" stroke="#000000" stroke-width="1"`);
  assert.match(legend(1)!, />peaks<\/text>/);
  assert.equal(swatch(2), `fill="#ffffff" stroke="${mid}" stroke-width="1"`);
  assert.equal(swatch(3), `fill="${mid}"`);
  const four = legend(4)!;
  assert.deepEqual([...four.matchAll(/>([a-z]+)<\/text>/g)].map((m) => m[1]), ["surface", "line", "points", "stems"]);
  assert.match(four, /<rect x="27" y="28" width="22" height="10" fill="#ff0000" stroke="#000000"/);
  assert.match(four, /stroke="#000000" stroke-width="[\d.]+" stroke-dasharray/);
  assert.equal((four.match(/<circle /g) ?? []).length, 2);
  assert.equal(legend(5), null);
});

test("titles are bold by default (TitleFontWeight), subtitles not, on a line under the title; title(t, s)", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  const cells = [
    // (close all: the session's figures are those earlier tests left)
    "close all; plot(1:3); title('Two'); disp(get(get(gca, 'Title'), 'FontWeight')); disp(get(get(gca, 'Subtitle'), 'FontWeight'))",
    "surf(peaks(5)); title('Three')",
    "plot(1:3); title('Main'); subtitle('Sub')",
    "plot(1:3); title('Plain', 'FontWeight', 'normal')",
    "plot(1:3); subtitle('Only')",
    "plot(1:3); [t, s] = title('Top', 'Below', 'Color', 'r'); disp(t.String), disp(s.String), disp(t.Color), disp(s.Color)",
    "plot(1:3); title('Top')",
    "xlabel('a', 'b')",
    "surf(peaks(5)); title('Top', 'Below')",
    "surf(peaks(5)); [t, s] = title('Top', 'Below'); s.FontWeight = 'bold';",
    // (plain cla keeps the title's formatting; cla reset and a new plot reset it)
    "plot(1:3); t = title('Old', 'Color', 'r'); cla; disp(t.Color); cla reset; disp(t.Color); try, cla('again'), catch e, disp(e.message), end",
  ];
  for (let i = 0; i < cells.length; i++) await s.handle({ id: i + 1, code: cells[i], matlab: true });
  const title = (id: number) => {
    const svg = msgs.find((m) => m.id === id && m.display)?.display["image/svg+xml"] ?? "";
    return svg.match(/<text [^>]*text-anchor="middle" font-size="[^"]*"[^>]*>(?:(?!<\/text>).)*<\/text>/g)?.find((t: string) => !/rotate/.test(t))
      ?.replace(/^<text [^>]*?font-size="[^"]*"/, "<text");
  };
  assert.equal(msgs.filter((m) => m.id === 1 && m.stream === "stdout").map((m) => m.text).join(""), "bold\nnormal\n");
  assert.equal(title(1), '<text font-weight="bold">Two</text>');
  assert.equal(title(2), '<text font-weight="bold">Three</text>');
  // (the subtitle: a second line, under the title, which stays where it was; the axes one line shorter)
  const texts = (id: number) => {
    const svg = msgs.find((m) => m.id === id && m.display)?.display["image/svg+xml"] ?? "";
    return [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" text-anchor="middle"[^>]*>([A-Za-z]+)<\/text>/g)].map((m) => [m[3], +m[2]]);
  };
  const [[t3, y3], [s3, ys3]] = texts(3);
  assert.deepEqual([t3, s3, ys3 > y3], ["Main", "Sub", true]);
  assert.equal(texts(7)[0][1], y3);
  assert.equal(title(3), '<text font-weight="bold">Main</text>');
  assert.match(msgs.find((m) => m.id === 3 && m.display).display["image/svg+xml"], /<text x="[\d.]+" y="[\d.]+" text-anchor="middle" font-size="[\d.]+">Sub<\/text>/);
  // (title(titletext, subtitletext, Name, Value): the properties are both lines', as the documented example's Color)
  assert.equal(msgs.filter((m) => m.id === 6 && m.stream === "stdout").map((m) => m.text).join(""), "Top\nBelow\n     1     0     0\n     1     0     0\n");
  assert.deepEqual(texts(6).map((t) => t[0]), ["Top", "Below"]);
  assert.match(msgs.filter((m) => m.id === 8 && m.stream === "stderr").map((m) => m.text).join(""), /Too many input arguments/);
  // (the interactive 3-D view: the subtitle a line of its own too; a new plot's title is bold
  // again, the axes reset as NextPlot 'replace' says)
  const scene = JSON.parse(msgs.find((m) => m.id === 9 && m.display).display["application/vnd.sagebrush.scene3d+json"]);
  assert.deepEqual([scene.title, scene.subtitle, scene.title_weight, scene.subtitle_weight], ["Top", "Below", "bold", "normal"]);
  const bolder = JSON.parse(msgs.find((m) => m.id === 10 && m.display).display["application/vnd.sagebrush.scene3d+json"]);
  assert.equal(bolder.subtitle_weight, "bold");
  assert.equal(msgs.filter((m) => m.id === 11 && m.stream).map((m) => m.text).join(""), "     1     0     0\n     0     0     0\ncla: the only option is 'reset'.\n");
  assert.equal(title(4), "<text>Plain</text>");
  assert.equal(title(5), "<text>Only</text>");
});

test("a newline in a struct's text field or a string array's element is displayed as ↵, as MATLAB's published displays show it", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "err = struct('message', sprintf('Error using average>check_inputs (line 11)\\nInput must be a vector.'), 'identifier', 'AVG:NotAVector')",
    "s = struct('n', \"x\" + newline)",
    "t = [\"This is line one.\" + newline; \"Here is line two.\" + newline]",
    // (a missing string in a struct: <missing>, as in a string array)
    "m = [\"a\", \"b\"]; m(4) = \"x\"; v = struct('a', m(3))",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.split("\n").filter((s: string) => s.trim() !== "" && !/=|with fields|string array/.test(s)), [
    "       message: 'Error using average>check_inputs (line 11)↵Input must be a vector.'",
    "    identifier: 'AVG:NotAVector'",
    "    n: \"x↵\"",
    "    \"This is line one.↵\"",
    "    \"Here is line two.↵\"",
    "    a: <missing>",
  ]);
});

test("clear: a cleared variable's name is the function again at the top level; in a function, clear undefines the names", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "upper = 7; clear; disp(upper('abc'))",
    "lower = 3; clear lower; disp(lower('XY'))",
    "max = [5 9 2]; disp(max(2)); clearvars max; disp(max([5 9 2]))",
    "try, clear; disp(nosuchthing), catch e, disp(e.message), end",
    "disp(f1()); disp(f2()); disp(f3())",
    "try, f4(), catch e, disp(e.message), end",
    // (an anonymous function's parameters are its own, even where a workspace variable has the name)
    "x = 5; g = @(x) x + 1; h = @(v) v(2); disp(g(2)); disp(h([4 5])); clear x; disp(g(3))",
    "function r = f1()\n a = 1; b = 2;\n clear a\n a = 10;\n r = a + b;\nend",
    "function r = f2()\n a = 5;\n clear\n r = exist('a', 'var');\nend",
    "function r = f3()\n abc = 1; xyz = 3;\n clear ab*\n r = xyz;\nend",
    "function f4()\n upper = 7;\n clear upper\n upper('fn')\nend",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((l: string) => l.trim()), [
    "ABC", "xy", "9", "9", "Unrecognized function or variable 'nosuchthing'.", "12", "0", "3",
    // (static resolution in a function: once cleared, upper is an undefined variable, not 7)
    "Unrecognized function or variable 'upper'.",
    "3", "5", "4",
  ]);
});

test("clear in a function: a variable named like an ItemType is the one cleared; clearvars' arguments are always names (CORR-8398-1)", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "disp(mat2str([f5() f6() f7() f8() f9() f10()]))",
    "function r = f5()\n a = 5; all = 9;\n clear all\n r = [exist('a', 'var') exist('all', 'var')];\nend",
    "function r = f6()\n a = 5;\n clear all\n r = exist('a', 'var');\nend",
    "function r = f7()\n a = 5;\n clearvars all\n r = exist('a', 'var');\nend",
    "function r = f8()\n a = 5; variables = 1;\n clear variables\n r = [exist('a', 'var') exist('variables', 'var')];\nend",
    "function r = f9()\n a = 5;\n clear functions\n r = exist('a', 'var');\nend",
    // (all is assigned only on a path not taken: at the clear it doesn't exist, so the keyword)
    "function r = f10()\n a = 5;\n if false, all = 1; end\n clear all\n r = exist('a', 'var');\nend",
  ].join("\n")], { encoding: "utf8" });
  assert.equal(out.trim(), "[1 0 0 1 1 0 1 0]");
});

test("clear and clearvars at the top level look exact names up directly: 3000 names against 3000 variables is quick (HARD-282-1)", () => {
  const { execFileSync } = require("node:child_process");
  const code = [
    // (3000 variables v1 .. v3000, through a MAT-file: a structure's fields saved as variables, then loaded)
    "names = arrayfun(@(k) sprintf('v%d', k), 1:3000, 'UniformOutput', false);",
    "S = cell2struct(num2cell(1:3000), names, 2); f = [tempname '.mat']; save(f, '-struct', 'S'); clear S; load(f); delete(f)",
    "missing = arrayfun(@(k) sprintf('w%d', k), 1:3000, 'UniformOutput', false);",
    "keep1 = 1; v_keep = 2;",
    "clearvars(names{1:1500}); clear(names{1501:end}, missing{:})",
    "disp([exist('v1', 'var') exist('v3000', 'var') exist('keep1', 'var') exist('v_keep', 'var')])",
    "clear v_k* keep?",
    "disp([exist('keep1', 'var') exist('v_keep', 'var')])",
  ].join("\n");
  const t0 = Date.now();
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code], { encoding: "utf8", timeout: 60000 });
  const ms = Date.now() - t0;
  assert.deepEqual(out.trim().split("\n").map((l: string) => l.trim().split(/\s+/).join(" ")), ["0 0 1 1", "0 0"]);
  // (before: 3000 names took over 30 s; the eval loop that makes the variables is most of this)
  assert.ok(ms < 20000, `${ms} ms`);
});

test("cells and structures: orderfields takes only a permutation, cellfun and arrayfun equal sizes, cell2struct keeps the other dimensions, structfun a scalar structure (CSTRUCT-1016-1..4)", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  const s = "struct('oak',2,'elm',5)";
  // (orderfields: an order that drops, repeats or invents a field is refused)
  assert.deepEqual(run([`[1]`, `[1 1]`, `[0 1]`, `[1.5 2]`, `{'elm'}`, `{'elm','elm'}`, `struct('elm',1)`].map((o) => tryIt(`orderfields(${s}, ${o})`)).join("\n")),
    Array(7).fill("refused"));
  assert.deepEqual(run(`disp(strjoin(fieldnames(orderfields(${s}, [2 1]))', ' ')); disp(strjoin(fieldnames(orderfields(${s}, {'elm','oak'}))', ' ')); disp(strjoin(fieldnames(orderfields(${s}, struct('elm',0,'oak',0)))', ' '))`),
    ["elm oak", "elm oak", "elm oak"]);
  // (cellfun and arrayfun: a row and a column of two are different sizes)
  assert.deepEqual(run([tryIt("cellfun(@plus, {2,5}, {7;11})"), tryIt("arrayfun(@plus, [2 5], [7;11])"),
    "disp(mat2str(cellfun(@plus, {2;5}, {7;11}))); disp(mat2str(arrayfun(@plus, [2 5], [7 11])))"].join("\n")),
    ["refused", "refused", "[9;16]", "[9 16]"]);
  // (cell2struct: the structure array has the cell array's other dimensions)
  assert.deepEqual(run([
    "C = reshape(num2cell(1:12), [2 3 2]);",
    "S = cell2struct(C, {'oak','elm'}, 1); disp(mat2str(size(S))); disp(mat2str([S(:).oak; S(:).elm]))",
    "S = cell2struct(C, {'a','b','c'}, 2); disp(mat2str(size(S))); disp(mat2str([S(:).a; S(:).b; S(:).c]))",
    "S = cell2struct(C, {'p','q'}, 3); disp(mat2str(size(S))); disp(mat2str([S(:).p; S(:).q]))",
    "S = cell2struct({1 2; 3 4}, {'u','v'}, 2); disp(mat2str(size(S))); disp(mat2str([S.u; S.v]))",
    tryIt("cell2struct({2 5;7 11}, {'oak','elm'}, 0)"), tryIt("cell2struct({2 5;7 11}, {'oak','elm','ash'}, 1)"),
  ].join("\n")), [
    "[3 2]", "[1 3 5 7 9 11;2 4 6 8 10 12]",
    "[2 2]", "[1 2 7 8;3 4 9 10;5 6 11 12]",
    "[2 3]", "[1 2 3 4 5 6;7 8 9 10 11 12]",
    "[2 1]", "[1 3;2 4]",
    "refused", "refused",
  ]);
  // (structfun: a structure array is refused; several outputs, each a structure)
  assert.deepEqual(run([tryIt("structfun(@numel, struct('x', {2, [7 11]}))"),
    "[a, b] = structfun(@(x) deal(x, x + 1), struct('oak', 2, 'elm', 5), 'UniformOutput', false); disp(mat2str([a.oak a.elm b.oak b.elm]))",
    "[m, n] = structfun(@size, struct('p', [1 2 3], 'q', [4; 5])); disp(mat2str([m n]))"].join("\n")),
    ["refused", "[2 5 3 6]", "[1 3;2 1]"]);
});

test("statistics as documented: moving windows padded by 'Endpoints', quantile in p's orientation, complex median by magnitude (astra2's STAT-1016-1..3)", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "x = [2 7 1 8 3];",
    // (the padded windows [0 2 7] and [8 3 0]; [2 2 7] and [8 3 2])
    "fprintf('%.6g ', movmean(x, 3, 'Endpoints', 0)); fprintf('\\n');",
    "f = {@movmean, @movmedian, @movmax, @movsum, @movprod, @movvar, @movstd};",
    "for k = 1:numel(f), y = f{k}(x, 3, 'Endpoints', 2); fprintf('%.6g %.6g|', y(1), y(end)); end; fprintf('\\n');",
    "y = movmin(x, 3, 'Endpoints', 99); fprintf('%g %g\\n', y(1), y(end));",
    "fprintf('%.6g ', movmean(x, 3, 'Endpoints', 'fill'), movmean(x, 3, 'omitnan', 'Endpoints', 'fill')); fprintf('\\n');",
    "fprintf('%g ', movsum([1 2; 3 4; 5 6], 2, 'Endpoints', true)); fprintf('\\n');",
    "fprintf('%d %d|', size(quantile([2 4 8], [0.25; 0.75])), size(quantile([2; 4; 8], [0.25 0.75])), size(prctile([2 4 8], [25; 75])), size(prctile([2; 4; 8], [25 75])), size(quantile(9, [0 0.5 1]))); fprintf('\\n');",
    "fprintf('%g ', quantile([1 2; 3 4; 5 6], [0.25 0.75])); fprintf('\\n');",
    "m = [median([1+2i 3-1i -2+4i]), median([1+2i 3-1i -2+4i 4]), median([1i -1i 1 -1 2]), median([1+2i NaN 3-1i], 'omitnan')];",
    "fprintf('%g%+gi ', [real(m); imag(m)]); fprintf('\\n');",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((l: string) => l.trim()), [
    "3 3.33333 5.33333 4 3.66667",
    "3.66667 4.33333|2 3|7 8|11 13|28 48|8.33333 10.3333|2.88675 3.21455|",
    "2 3",
    "NaN 3.33333 5.33333 4 NaN 4.5 3.33333 5.33333 4 5.5",
    "2 4 8 3 6 10",
    "2 1|1 2|2 1|1 2|1 3|",
    "1.5 4.5 2.5 5.5",
    // (sort's order for complex numbers: by magnitude, then phase angle)
    "3-1i 3.5-0.5i 0+1i 2+0.5i",
  ]);
});

test("moving statistics with a fill take the window's outside positions as the fill, no padded copy: as quick as 'shrink' (HARD-755-1)", () => {
  const { execFileSync } = require("node:child_process");
  const t0 = Date.now();
  // (one 1 and 10000 filled zeros: the mean 1/10001; the sum 1; the max 1; with a NaN fill and omitnan, 1)
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c",
    "fprintf('%.12g %.12g %.12g %.12g\\n', movmean(1, [5000 5000], 'Endpoints', 0), movsum(2, [5000 5000], 'Endpoints', 0), movmax(-1, [5000 5000], 'Endpoints', 0), movmean(1, [5000 5000], 'omitnan', 'Endpoints', 'fill'))"],
    { encoding: "utf8", timeout: 60000 });
  const ms = Date.now() - t0;
  assert.equal(out.trim(), "9.99900009999e-05 2 0 1");
  assert.ok(ms < 15000, `${ms} ms`);
});

test("clearvars -except and -regexp, and clear with patterns or computed names in a function; globals and persistents there refused", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const ex = (ns: string) => `disp(mat2str([${ns.split(" ").map((n) => `exist('${n}', 'var')`).join(" ")}]))`;
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  assert.deepEqual(run([
    // (top level: -except keeps what it names, exactly or by wildcard; function syntax too)
    "p = 1; q = 2; clearvars -except p", ex("p q"),
    "p = 1; px = 2; q = 3; clearvars p* -except px", ex("p px q"),
    "p = 1; q = 2; r = 3; clearvars('-except', 'q', 'r')", ex("p q r"),
    "kA = 1; kB = 2; m1 = 3; clearvars -regexp ^k -except kB", ex("kA kB m1"),
    "s1 = 1; s22 = 2; clear -regexp ^s\\d$", ex("s1 s22"),
    // (a variable named like clear's words: clearvars all is the variable; clear all too when it exists)
    "all = 9; a = 5; clearvars all", ex("a all"),
    "all = 9; a = 5; clear all", ex("a all"),
    "disp(mat2str([f1() f2() f3()]))",
    "function r = f1()\n abc = 5; xyz = 7;\n clear ab*\n r = [exist('abc', 'var') xyz];\nend",
    "function r = f2()\n a = 5; b = 7; n = 'a';\n clear(n)\n r = [exist('a', 'var') b];\nend",
    "function r = f3()\n a = 1; b = 2; c = 3;\n clearvars -except b\n r = [exist('a', 'var') exist('b', 'var') exist('c', 'var')];\nend",
  ].join("\n")), ["[1 0]", "[0 1 1]", "[0 1 1]", "[0 1 1]", "[0 1]", "[1 0]", "[1 0]", "[0 7 0 7 0 1 0]"]);
  // (refused, not done wrongly: a function's global or persistent, and options Sagebrush doesn't have)
  assert.deepEqual(run([
    tryIt("g1()"), tryIt("g2()"), tryIt("g3()"), tryIt("clearvars -global x"), tryIt("clear -bogus x"),
    // (clear global in a function with its own global: refused, in each form)
    tryIt("g4()"), tryIt("g5()"), tryIt("g6()"),
    // (a -regexp that could backtrack exponentially, here on a 31-character name, is refused, not run)
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaab = 1;", tryIt("clear -regexp ^(a+)+$"), tryIt("clearvars -except -regexp (a|aa)*b"),
    // (a sequence's weight is the product of its repetitions' lengths, an alternation's the sum of
    // its branches': past 10^5, refused, whether unbounded, optional, bounded, or alternation groups)
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa = 2;",
    tryIt("clear -regexp ^a*a*a*a*a*a*a*a*a*a*a*a*a*a*a*b$"), tryIt("clear -regexp a*a*a*a*"), tryIt("clear -regexp a*a*a*b"),
    tryIt("clear -regexp ^" + "a?".repeat(50) + "b$"), tryIt("clear('-regexp', '" + "a{0,31}".repeat(8) + "b')"),
    tryIt("clear -regexp " + "(a|b)".repeat(19) + "c"),
    "function g4()\n global G\n G = 7;\n clear global\nend",
    "function g5()\n global G\n G = 7;\n clear('global')\nend",
    "function g6()\n global G\n G = 7; n = 'global';\n clear(n)\nend",
    "function g1()\n global G\n G = 7;\n clear G\nend",
    "function g2()\n persistent P\n P = 7;\n clear\nend",
    "function g3()\n global G\n G = 1; ab = 2;\n clear a* G*\nend",
  ].join("\n")), Array(16).fill("refused"));
  // (up to the bound they're allowed, and quick even against a 63-character name that doesn't match;
  // simple selectors are far below it)
  const t0 = Date.now();
  assert.deepEqual(run(["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa = 1; q = 2;",
    "clear('-regexp', 'a*a*b', '" + "a?".repeat(16) + "b', '" + "a{0,31}".repeat(3) + "b', '(ab)+c', '^Mon\\d{3}$', '^q$')",
    "disp(mat2str([exist('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'var') exist('q', 'var')]))"].join("\n")), ["[1 0]"]);
  assert.ok(Date.now() - t0 < 10000, `${Date.now() - t0} ms`);
  // (the expressions' weights times the workspace's names count against 4,000,000, -except's
  // with the targets': half the expressions run, all of them, or split by -except, are refused)
  const half = "p = repmat({'a*a*b'}, 1, 200); x1 = 1; x2 = 2;";
  assert.deepEqual(run([
    half, tryIt("clearvars('-regexp', p{:})"),
    half, tryIt("clearvars('-regexp', p{:}, p{:})"),
    half, tryIt("clearvars('-regexp', p{:}, '-except', '-regexp', p{:})"),
  ].join("\n")), ["ran", "refused", "refused"]);
  // (clear global in a function without globals of its own: the global store is cleared)
  assert.deepEqual(run([
    "global H\nH = 7; zap(); disp(readback())",
    "function zap()\n clear global\nend",
    "function r = readback()\n global H\n r = isempty(H);\nend",
  ].join("\n")), ["   1"]);
});

test("command syntax: a comma or semicolon inside a word's brackets is refused, pointing to function syntax; brackets without one stay text", () => {
  for (const code of ["clear -regexp a{0,31}", "clear -regexp ^x(1,2)$", "clear -regexp a[;]b"]) {
    assert.throws(() => matlabToPython(code), (e: any) => e instanceof MatlabSyntaxError && /use function syntax/.test(e.message), code);
  }
  assert.doesNotThrow(() => matlabToPython("clear -regexp a{2}b ^x(1)$, y = 1;"));
  assert.doesNotThrow(() => matlabToPython("disp 'a{0,31}'"));
});

test("text: strncmp past the end and with a negative n, strcmp's sizes and scalar cells, regexp's token extents, strcat of character matrices (TEXT-1016-1..4)", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  // (strncmp: equal text shorter than n is equal; a negative n counts as zero)
  assert.deepEqual(run("disp(mat2str([strncmp('elm','elm',7) strncmpi('Elm','eLM',7) strncmp('oak','elm',-1) strncmp('el','elm',7) strncmp('elm','elf',2) strncmp('elm','elf',3)]))"),
    ["[true true true false true false]"]);
  // (strcmp: a one-element cell against each element; otherwise the same size)
  assert.deepEqual(run([tryIt("strcmp({'oak','elm'}, {'oak';'elm'})"),
    "disp(mat2str(strcmp({'oak'}, {'oak','elm'}))); disp(mat2str(strcmpi({'OAK';'elm'}, {'oak'}))); disp(mat2str(strcmp({'oak';'elm'}, {'oak';'ash'}))); disp(mat2str(strncmp({'oak','elm'}, 'oa', 2)))"].join("\n")),
    ["refused", "[true false]", "[true;false]", "[true;false]", "[true false]"]);
  // (regexp: a match's token extents, one row per token; 'once' gives the matrix itself)
  assert.deepEqual(run([
    "e = regexp('xAB-357y', '(AB)-(357)', 'tokenExtents'); disp(class(e)); disp(mat2str(e{1}))",
    "e = regexp('xAB-357y AB-1', '(AB)-(\\d+)', 'tokenExtents'); disp(mat2str(size(e))); disp(mat2str(e{2}))",
    "e = regexp('xAB-357y', '(AB)-(357)', 'tokenExtents', 'once'); disp(class(e)); disp(mat2str(e))",
    "t = regexp('xAB-357y', '(AB)-(357)', 'tokens'); disp(strjoin(t{1}, ','))",
    tryIt("regexp('xAB357y', 'AB[0-9]+', 'tokens')"), tryIt("regexp('xAB357y', '(?:AB)[0-9]+', 'tokenExtents')"),
    "disp(regexp('xAB357y', 'AB[0-9]+', 'match', 'once'))",
  ].join("\n")), ["cell", "[2 3;5 7]", "[1 2]", "[10 11;13 13]", "double", "[2 3;5 7]", "AB,357", "refused", "refused", "AB357"]);
  // (strcat: character matrices row by row)
  assert.deepEqual(run(["x = strcat(['oak';'elm'], ['_a';'_b']); disp(mat2str(size(x))); disp(x)", tryIt("strcat(['oak';'elm'], ['_a';'_b';'_c'])"), "disp(strcat('oak  ', '_a'))"].join("\n")),
    ["[2 5]", "oak_a", "elm_b", "refused", "oak_a"]);
});

test("strcmp and its relatives: a character matrix's rows against a cell or string array (CORR-C4D9-1)", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  assert.deepEqual(run([
    "C = ['ab'; 'cd'];",
    "disp(mat2str(strcmp({'ab'; 'cd'}, C))); disp(mat2str(strcmp(C, {'ab'; 'xx'}))); disp(mat2str(strcmpi({'AB'; 'cD'}, C)))",
    "disp(mat2str(strncmp({'ax'; 'cd'}, C, 1))); disp(mat2str(strncmpi({'AX'; 'Cy'}, C, 1)))",
    // (a one-element cell against each row; a string array of the rows' shape)
    "disp(mat2str(strcmp({'ab'}, C))); disp(mat2str(strcmp([\"ab\"; \"zz\"], C)))",
    // (two character arrays: compared whole)
    "disp(mat2str([strcmp(C, ['ab'; 'cd']) strcmp(C, 'ab') strcmp(C, ['ab'; 'ce'])]))",
    // (rows as stored, padding blanks included: char('a', 'bb') has the row 'a ')
    "M = char('a', 'bb'); disp(mat2str([strcmp({'a '; 'bb'}, M) strcmp({'a'; 'bb'}, M) strncmp({'a'; 'b'}, M, 1) strncmpi(M, {'A'; 'BX'}, 1) strncmp(M, {'a'; 'bb'}, 2)]))",
    tryIt("strcmp({'ab'; 'cd'; 'ef'}, C)"), tryIt("strncmp(C, ['ab'; 'cd'], 1)"), tryIt("strcmp(\"ab\", C)"),
  ].join("\n")), [
    "[true;true]", "[true;false]", "[true;true]", "[true;true]", "[true;true]",
    "[true;false]", "[true;false]", "[true false false]",
    "[true false true true false;true true true true true]",
    "refused", "refused", "refused",
  ]);
});

test("exact int64 literals, std/var flags, integer classes kept, strfind's [], NaN in ismember and unique, atanh's branch, c{:} displayed", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  assert.deepEqual(run([
    // (int64/uint64 of an integer literal: its exact value, not the nearest double's; 2^53 + 1 is odd)
    // (an integer literal's exact value up to 2^53, where Sagebrush's 64-bit integers stop
    // being exact: beyond it, refused rather than rounded, decimal or hex)
    "fprintf('%d %d\\n', int64(9007199254740992) == 2^53, mod(int64(-9007199254740991), int64(2)))",
    tryIt("int64(9007199254740993)"), tryIt("uint64(18446744073709551615)"), tryIt("x = 0x20000000000001s64"),
    // (std and var with only a flag: the flag is not the weight)
    "fprintf('%.4f ', std([2 NaN; NaN 3; 4 5], 'omitmissing'), std([7; NaN], 'omitnan'), var([NaN 1 3], 'omitnan')); fprintf('\\n')",
    // (median, factorial, nchoosek and primes keep an integer class)
    "m = median(int16([10 20 31 40])); fprintf('%s %d\\n', class(m), m); m = median(uint8([1 2])); fprintf('%s %d\\n', class(m), m)",
    "f = factorial(uint8([3 6])); fprintf('%s %d %d\\n', class(f), f)",
    "c = nchoosek(uint8([4 7 9]), 2); fprintf('%s %s\\n', class(c), mat2str(double(c)))",
    "p = primes(int32(10)); fprintf('%s %s\\n', class(p), mat2str(double(p)))",
    // (strfind with no match: [])
    "disp(mat2str(size(strfind('abc', 'z')))); disp(strfind('abc', 'b'))",
    // (NaN is never a member; unique keeps each NaN unless TreatMissingAsDistinct is false)
    "[tf, loc] = ismember([NaN 2 NaN], [2 NaN]); disp(mat2str(tf)); disp(mat2str(loc))",
    "disp(mat2str(unique([3 NaN 1 NaN]))); [u, ia, ic] = unique([3 NaN 1 NaN], 'TreatMissingAsDistinct', false); disp(mat2str(u)); disp(mat2str(ia')); disp(mat2str(ic'))",
    tryIt("unique([1 2], 'bogus')"),
    // (atanh of a real x < -1: the conjugate branch, so atanh is odd on the reals)
    "z = atanh([5 -5]); fprintf('%.4f %.4f %.4f %.4f\\n', real(z(1)), imag(z(1)), real(z(2)), imag(z(2)))",
    // (c{:} alone: each element displayed as ans)
    "c = {7, 'two'}; c{:}",
    "c{2:-1:1};", "disp(ans)",
  ].join("\n")), [
    "1 1", "refused", "refused", "refused",
    "1.4142 1.4142 0.0000 2.0000",
    "int16 26", "uint8 2",
    "uint8 6 255",
    "uint8 [4 7;4 9;7 9]",
    "int32 [2 3 5 7]",
    "[0 0]", "     2",
    "[false true false]", "[0 1 0]",
    "[1 3 NaN NaN]", "[1 3 NaN]", "[3 1 2]", "[2 3 1 3]",
    "refused",
    "0.2027 1.5708 -0.2027 -1.5708",
    "ans =", "     7", "ans =", "    'two'",
    "     7",
  ]);
});

test("factorial's integer limits exact; unique's NaN rows and stable order; scalar nchoosek's class; set options checked (CORR-3E7-1)", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  assert.deepEqual(run([
    // (factorial: exact up to the class's limit; a 64-bit limit Sagebrush can't hold is refused)
    "v = factorial(int64(20)); disp(class(v)); fprintf('%d\\n', v)",
    "v = factorial(int8(6)); disp(class(v)); fprintf('%d\\n', v)",
    tryIt("factorial(int64(21))"), tryIt("factorial(uint64(21))"), tryIt("factorial(-1)"), tryIt("factorial(2.5)"),
    // (unique: NaN after every number; equal when TreatMissingAsDistinct is false, rows matching on the rest)
    "[C, ia] = unique([NaN 1; NaN 2; NaN 1], 'rows', 'TreatMissingAsDistinct', false); disp(mat2str(C)); disp(mat2str(ia'))",
    "disp(mat2str(unique([NaN 1; NaN 2; NaN 1], 'rows'))); disp(mat2str(unique([2 0; 1 NaN], 'rows')))",
    "[C, ia, ic] = unique([NaN 2 NaN 1], 'stable', 'TreatMissingAsDistinct', false); disp(mat2str(C)); disp(mat2str(ia')); disp(mat2str(ic'))",
    "disp(mat2str(unique([NaN 2 NaN 1], 'stable'))); disp(mat2str(unique([NaN 2 NaN 1])))",
    // (scalar nchoosek: an integer or single n or k gives that class; past an integer class's range, refused)
    "v = nchoosek(int8(10), 3); disp(class(v)); fprintf('%d\\n', v)",
    "disp(class(nchoosek(single(5), 2))); disp(class(nchoosek(5, int16(2))))",
    tryIt("nchoosek(int8(11), 5)"),
    // (set options: text only; 'first' and 'last' are unique's)
    tryIt("unique([1 2], 5)"), tryIt("union(1, 2, 'first')"), tryIt("unique([1 1], 'first')"),
  ].join("\n")), ["int64", "2432902008176640000", "int8", "127", "refused", "refused", "refused", "refused",
    "[NaN 1;NaN 2]", "[1 2]", "[NaN 1;NaN 1;NaN 2]", "[1 NaN;2 0]",
    "[NaN 2 1]", "[1 2 4]", "[1 2 1 3]", "[NaN 2 NaN 1]", "[1 2 NaN NaN]",
    "int8", "120", "single", "int16", "refused", "refused", "refused", "ran"]);
});

test("asec, acsc, acot, asech, acsch and acoth: the base inverse function of 1./X, as their pages define them", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  assert.deepEqual(run([
    "fprintf('%.4f ', [asec(2) acsc(2) acot(1) acot(0) asech(0.5) acsch(1) acoth(2)]); fprintf('\\n')",
    // (outside the real domain the result is the base function's: complex, with its conventions)
    "disp(mat2str([isequal(asec(0.5), acos(2)) isequal(acsc(-0.5), asin(-2)) isequal(asech(2), acosh(0.5)) isequal(acoth(-0.5), atanh(-2)) isequal(acoth(0.5), atanh(2))]))",
    "disp(mat2str([isequal(asec([2 -4; 0.5 1]), acos(1 ./ [2 -4; 0.5 1])) isequal(acot(1+2i), atan(1 / (1+2i)))]))",
    "disp(class(asec(single(2)))); disp(mat2str(size(acot(zeros(2, 3)))))",
    tryIt("asec(int8(2))"), tryIt("acot({1})"),
  ].join("\n")), ["1.0472 0.5236 0.7854 1.5708 1.3170 0.8814 0.5493", "[true true true true true]", "[true true]", "single", "[2 3]", "refused", "refused"]);
});

test("asin, acos, atanh and the reciprocal inverses on the real axis outside the domain, as the pages' examples; the poles of atanh and atan (CORR-EB2-1, -2, -3)", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  // (+ 0 turns a negative zero into 0, as MATLAB's display shows it)
  const z = (e: string) => `z = ${e}; fprintf('%.4f%+.4fi ', [real(z(:)).' + 0; imag(z(:)).' + 0]); fprintf('\\n')`;
  assert.deepEqual(run([
    // (the functions' own examples: real elements, in a real or a complex array)
    z("acos([2 -3 1+2i])"), z("asin([2 -3 1+2i])"), z("atanh([2 -3 1+2i])"),
    z("acos([2 -3])"), z("asin([2 -3])"),
    // (the reciprocal inverses: asec(0.5) is acos(2), acsc(0.5) asin(2), asech's example)
    z("[asec(0.5) acsc(0.5) asec(-0.5)]"), z("asech([2 -3 1+2i])"), z("asech(single([2 -3]))"),
    // (atanh's poles in a complex array, and acoth's example; atan's poles)
    z("acoth([-pi/2 -1 0 1/2 1 pi/2])"), z("acoth([1 0.5])"), z("[atan(1i) atan(-1i) acot(1i)]"),
    // (a complex zero as a real zero: acsch's numeric example, and each reciprocal inverse at complex(0, 0))
    z("acsch([-2i 0 2i/sqrt(3) 1/2 1i 3])"),
    z("[acsch(complex(0, 0)) acot(complex(0, 0)) acoth(complex(0, 0)) asech(complex(0, 0))]"),
    // (atan of a complex array with an infinite entry, so acot with a zero one: pi/2, as for a scalar)
    z("atan([Inf 1i])"), z("acot([0 1i])"), z("acot(single([0 1+2i]))"),
  ].join("\n")), [
    "0.0000+1.3170i 3.1416-1.7627i 1.1437-1.5286i",
    "1.5708-1.3170i -1.5708+1.7627i 0.4271+1.5286i",
    "0.5493+1.5708i -0.3466-1.5708i 0.1733+1.1781i",
    "0.0000+1.3170i 3.1416-1.7627i",
    "1.5708-1.3170i -1.5708+1.7627i",
    "0.0000+1.3170i 1.5708-1.3170i 3.1416-1.3170i",
    "0.0000+1.0472i 0.0000+1.9106i 0.3966-1.3845i",
    "0.0000+1.0472i 0.0000+1.9106i",
    "-0.7525+0.0000i -Inf+0.0000i 0.0000+1.5708i 0.5493+1.5708i Inf+0.0000i 0.7525+0.0000i",
    "Inf+0.0000i 0.5493+1.5708i",
    "0.0000+Infi 0.0000-Infi 0.0000-Infi",
    "0.0000+0.5236i Inf+0.0000i 0.0000-1.0472i 1.4436+0.0000i 0.0000-1.5708i 0.3275+0.0000i",
    "Inf+0.0000i 1.5708+0.0000i 0.0000+1.5708i Inf+0.0000i",
    "1.5708+0.0000i 0.0000+Infi",
    "1.5708+0.0000i 0.0000-Infi",
    "1.5708+0.0000i 0.2318-0.4024i",
  ]);
});

test("asind, acosd, atand, asecd, acscd, acotd, secd, cscd and cotd: the radian functions in degrees", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  const z = (e: string) => `z = ${e}; fprintf('%.4f%+.4fi ', [real(z(:)).'; imag(z(:)).']); fprintf('\\n')`;
  assert.deepEqual(run([
    "fprintf('%.4f ', [asind(0.5) acosd(0.5) atand(1) asecd(2) acscd(2) acotd(1) secd(60) cscd(30) cotd(45)]); fprintf('\\n')",
    // (exact where the radian function is: the ends of the domains, and the zeros of sind and cosd)
    "disp(mat2str([asind(1) acosd(-1) atand(Inf) acotd(0) secd(90) cscd(0) cotd(90) cotd(0)]))",
    // (outside the real domain: the radian function's complex value, in degrees)
    z("[asind(2) acosd(2) asecd(0.5) acscd(0.5)]"),
    "disp(class(asind(single(0.5)))); disp(class(secd(single(60)))); disp(mat2str(size(acotd(ones(2, 3)))))",
    tryIt("asind(int8(1))"), tryIt("acosd({1})"),
    // (complex results with an infinite part: each part in degrees on its own, no NaN)
    z("[asind(Inf) asecd(0) atand(1i)]"),
    // (the angle reduced exactly in degrees: near a pole, and large angles; cotd's page example)
    "fprintf('%.4e ', cotd([180-eps(180) 180 180+eps(180)])); fprintf('\\n')",
    "fprintf('%.4f ', [secd(1e10) cscd(1e10) cotd(1e10) sind(1e10) sind(30) cosd(60)]); fprintf('\\n')",
    "disp(mat2str([sind(30) cosd(60) tand(45) sind(180) cosd(90) tand(-90)]))",
    // (tand near a pole, against 50-digit values: the complement keeps the distance; tand(60) as Octave's)
    // (relative error against 60-digit values, not the build's last digit)
    "r = [tand(90-eps(90)) tand(270-eps(270)) tand(90-1e-10) tand(89) tand(80)];",
    "ref = [4031832051015931.8601 1007958012753982.965 572947570131.58048318 57.289961630759424687 5.671281819617709531];",
    "disp(mat2str(abs(r - ref) ./ abs(ref) < 4e-16))",
    "fprintf('%.17g ', [tand(60) tand(-45) tand(0)]); fprintf('\\n')",
  ].join("\n")), [
    "30.0000 60.0000 45.0000 60.0000 30.0000 45.0000 2.0000 2.0000 1.0000",
    "[90 180 90 90 Inf Inf 0 Inf]",
    "90.0000-75.4561i 0.0000+75.4561i 0.0000+75.4561i 90.0000-75.4561i",
    "single", "single", "[2 3]", "refused", "refused",
    "90.0000-Infi 0.0000+Infi 0.0000+Infi",
    "-2.0159e+15 -Inf 2.0159e+15",
    "5.7588 -1.0154 -0.1763 -0.9848 0.5000 0.5000",
    "[0.5 0.5 1 0 0 -Inf]",
    "[true true true true true]",
    "1.7320508075688767 -0.99999999999999989 0",
  ]);
});

test("sqrt(-0) is +0; 1.^NaN and NaN.^0 are NaN; log1p, log10 and log2 with a pole or Inf in a complex array (CORR-3DB-1..5); the FFTs keep single", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const z = (e: string) => `z = ${e}; fprintf('%.4f%+.4fi ', [real(z(:)).' + 0; imag(z(:)).' + 0]); fprintf('\\n')`;
  assert.deepEqual(run([
    "disp(mat2str([1./sqrt(-0) 1./sqrt([-0 0])])); disp(mat2str(1./sqrt(single(-0))))",
    "disp(mat2str([1.^NaN NaN.^0 1^NaN NaN^0 power(1, NaN)])); disp(mat2str([1 2].^[NaN NaN])); disp(mat2str([NaN NaN].^[0 1]))",
    "disp(mat2str(single(1).^single(NaN))); disp(mat2str(single(NaN).^single(0))); disp(class(single(NaN).^single(0))); disp(mat2str([2 1].^[0 3]))",
    z("log1p([-2 -1 0 1])"), z("log10([-10 0 1 10])"), z("log2([-1 0 Inf])"),
    "z = log1p([1e-16 -2]); fprintf('%.6g\\n', real(z(1)))",
    // (the FFTs keep single: fft2, ifft2, fftn, ifftn, real or complex results)
    "x = single(magic(3)); disp(strjoin({class(fft2(x)), class(ifft2(fft2(x))), class(fftn(x)), class(ifftn(x, 'symmetric')), class(fft2(x, 4, 4))}, ' '))",
    "disp(class(fft2(magic(3))))",
  ].join("\n")), [
    "[Inf Inf Inf]", "Inf",
    "[NaN NaN NaN NaN NaN]", "[NaN NaN]", "[NaN NaN]",
    "NaN", "NaN", "single", "[1 1]",
    "0.0000+3.1416i -Inf+0.0000i 0.0000+0.0000i 0.6931+0.0000i",
    "1.0000+1.3644i -Inf+0.0000i 0.0000+0.0000i 1.0000+0.0000i",
    "0.0000+4.5324i -Inf+0.0000i Inf+0.0000i",
    "1e-16",
    "single single single single single",
    "double",
  ]);
});

test("regexp with a cell array of expressions, strrep with cell arrays of OLD or NEW, as the pages describe; other forms refused", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  assert.deepEqual(run([
    // (one text, two expressions: a cell of the expressions' shape)
    "m = regexp('oak elm', {'o.k', 'e.m'}, 'match'); disp(mat2str(size(m))); disp([m{1}{1} ' ' m{2}{1}])",
    "s = regexp('oak elm', {'o'; 'm'}, 'start'); disp(mat2str(size(s))); disp(mat2str([s{1} s{2}]))",
    // (two texts, two expressions: pairwise)
    "m = regexp({'ab12', 'cd34'}, {'\\d+', '[a-z]+'}, 'match', 'once'); disp([m{1} ' ' m{2}])",
    tryIt("regexp({'ab', 'cd'}, {'a'; 'c'}, 'match')"), tryIt("regexp(\"oak\", {'o'}, 'match')"),
    // (strrep: each element with the corresponding OLD and NEW; a scalar goes with every element)
    "c = strrep({'v=?'; 'w=?'}, '?', {'3'; '8'}); disp(mat2str(size(c))); disp([c{1} ' ' c{2}])",
    "c = strrep('a-b', {'-', 'a'}, {'+', 'A'}); disp([c{1} ' ' c{2}])",
    tryIt("strrep({'a', 'b'}, '?', {'1'; '2'})"), tryIt("strrep(\"x?\", '?', {'1'})"),
  ].join("\n")), ["[1 2]", "oak elm", "[2 1]", "[1 7]", "12 cd", "refused", "refused", "[2 1]", "v=3 w=8", "a+b A-b", "refused", "refused"]);
});

test("strrep's cell forms count overlapping matches; regexp's cell forms give every match's names; character matrices refused there (CORR-6CE-1, -2, -3)", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  assert.deepEqual(run([
    // (every place OLD starts gives one NEW, overlaps included, as for a character vector)
    "c = strrep('aaaa', {'aa'}, 'X'); disp(c{1})",
    "c = strrep('ababa', {'aba'}, 'X'); disp(c{1})",
    "c = strrep({'aaaa'; 'ababa'}, {'aa'; 'aba'}, {'X'; 'Y'}); disp([c{1} ' ' c{2}])",
    "c = strrep('aaa', {'aa'}, {'aa'}); disp(c{1})",
    // (names: a 1-by-n structure array per expression, in regexpi and as the sixth output too)
    "n = regexp('ABC', {'(?<letter>[A-Z])'}, 'names'); disp(mat2str(size(n{1}))); disp([n{1}.letter])",
    "n = regexpi('abc', {'(?<l>[A-Z])'}, 'names'); disp(mat2str(size(n{1}))); disp([n{1}.l])",
    "[s, e, te, m, t, nm] = regexp('ABC', {'(?<letter>[A-Z])'}); disp(mat2str(size(nm{1}))); disp(mat2str(s{1}))",
    "n = regexp('ABC', {'(?<letter>[A-Z])'}, 'names', 'once'); disp(n{1}.letter)",
    // (a character matrix as a text or an expression: refused, not its rows joined)
    tryIt("regexp({char('ab', 'cd')}, {'bc'})"), tryIt("regexp(char('AB', 'CD'), {'BC'})"), tryIt("regexp('ABCD', {char('AB', 'CD')})"),
  ].join("\n")), ["XXX", "XX", "XXX YY", "aaaa", "[1 3]", "ABC", "[1 3]", "abc", "[1 3]", "[1 2 3]", "A", "refused", "refused", "refused"]);
});

test("strrep and regexp with cell arrays: the text built or searched, all elements together, admitted before the work (HARD-180-1)", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  const t0 = Date.now();
  assert.deepEqual(run([
    // (100 copies of a 1,000,000-character text: refused at once rather than built)
    "s = char(97*ones(1, 1000000)); old = cell(1, 100); old(:) = {char(98)};",
    tryIt("strrep(s, old, char(120))"),
    // (one result past the limit: 'a' -> 20 characters over 1,000,000 characters)
    tryIt("strrep(s, {'a'}, {repmat('x', 1, 20)})"),
    tryIt("regexp(s, old)"),
    // (within it, as before)
    "c = strrep(s(1:10), {'a', 'aa'}, 'x'); disp([c{1} ' ' c{2}])",
    "r = regexp('abab', {'a', 'b'}); disp(mat2str([r{1} r{2}]))",
  ].join("\n")), ["refused", "refused", "refused", "xxxxxxxxxx xxxxxxxxx", "[1 3 2 4]"]);
  assert.ok(Date.now() - t0 < 30000, `${Date.now() - t0} ms`);
});

test("64-bit values beyond 2^53 and complex of integers refused; regexprep's dynamic expressions and options refused; true/false like sparse, regexp's repeated token names, primes and str2num as the pages", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  assert.deepEqual(run([
    // (64-bit values Sagebrush can't hold exactly, beyond 2^53: refused, the limits and results alike;
    // the exact ones kept, -2^63 among them, and saturation to it; the six other maxima as before)
    tryIt("intmax('uint64')"), tryIt("intmax('int64')"), tryIt("int64(2)^62"), tryIt("uint64(2^53) + 1"), tryIt("int64(1e19)"),
    // (intmin('int64') + k rounds back to -2^63 in double: refused, not shown as intmin)
    "m = intmin('int64');", tryIt("m + int64(1)"), tryIt("m + 511"), tryIt("sum([m int64(1)], 'native')"),
    "fprintf('%d %d %d %d\\n', intmin('int64'), int64(-1e30), int64(2)^52, uint64(2^53 - 1))",
    "fprintf('%d ', intmax('int8'), intmax('uint8'), intmax('int16'), intmax('uint16'), intmax('int32'), intmax('uint32')); fprintf('\\n')",
    // (complex integers aren't represented: refused; single stays single)
    tryIt("complex(uint8([1;2]), uint8([2;2]))"), "disp(class(complex(single(1), single(2))))",
    // (true and false like a sparse prototype: sparse)
    "A = logical(sparse(5, 3)); F = false(4, 'like', A); T = true(2, 'like', A); disp(mat2str([issparse(F) islogical(F) nnz(F) issparse(T) nnz(T)]))",
    tryIt("true(2, 3, 'like', sparse(1+2i))"), tryIt("false(2, 'like', sparse(5))"),
    // (the names output, matches times names, admitted before it is built: 800 x 800 refused)
    "p = ['(?<g0>a)' strjoin(arrayfun(@(k) sprintf('(?<g%d>b)?', k), 1:399, 'UniformOutput', false), '')];",
    "disp(numel(regexp(repmat('a', 1, 300), p, 'start')))", tryIt("regexp(repmat('a', 1, 300), p, 'names')"),
    "q = ['(?<g0>a)' strjoin(arrayfun(@(k) sprintf('(?<g%d>b)?', k), 1:799, 'UniformOutput', false), '')];",
    tryIt("regexp(repmat('a', 1, 800), q, 'start')"), "disp(regexp('xaay', q, 'start', 'once'))",
    // (the outputs asked for are counted too: all seven of 200,000 matches refused; one of 20,000 kept)
    tryIt("[a, b, c, d, e, f, g] = regexp(repmat(char(97), 1, 200000), char(97))"), "fprintf('%d\\n', numel(regexp(repmat('a', 1, 20000), 'a')))",
    tryIt("regexp(repmat({repmat('a', 1, 20000)}, 1, 10), 'a')"),
    // (a token name in two alternatives: the fields in first appearance, the matching alternative's value)
    "n = regexp('01/11/2000  20-02-2020', ['(?<month>\\d+)/(?<day>\\d+)/(?<year>\\d+)|' '(?<day>\\d+)-(?<month>\\d+)-(?<year>\\d+)'], 'names');",
    "disp(strjoin(fieldnames(n)', ',')); disp([n(1).month ' ' n(1).day ' ' n(2).month ' ' n(2).day ' ' n(2).year])",
    // (comments don't count as groups: (?#...), and # lines with freespacing or (?x))
    "n = regexp('a', '(?#()(?<x>a)', 'names'); m = regexp('a', sprintf('# (fake\\n(?<x>a)'), 'names', 'freespacing'); k = regexp('a', sprintf('(?x)# (fake\\n(?<x>a)'), 'names'); j = regexp('a', sprintf('(?ix)# (fake\\n(?<x>a)'), 'names', 'literalspacing'); disp([n.x m.x k.x j.x])",
    // (regexprep: dynamic expressions and options it doesn't have refused, not ignored)
    tryIt("regexprep('here. there', '(^|\\.)\\s*.', '${upper($0)}')"), tryIt("regexprep('May', 'M(\\w+)y', 'April', 'preservecase')"),
    "disp(regexprep('aBa', 'b', 'x', 'ignorecase'))",
    // (primes takes a scalar; str2num reads numbers and true/false, logical when all are, and evaluates other
    // text as MATLAB does: its own test below)
    tryIt("primes(1:10)"), "disp(mat2str(primes(10)))",
    "X = str2num('false true true false'); disp(class(X)); disp(mat2str(X)); disp(class(str2num('1 2')))",
    "disp(mat2str(str2num('2+3')))",
  ].join("\n")), ["refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused",
    "-9223372036854775808 -9223372036854775808 4503599627370496 9007199254740991",
    "127 255 32767 65535 2147483647 4294967295", "refused", "single",
    "[1 1 0 1 4]", "refused", "refused", "   300", "refused", "refused", "     2", "refused", "20000", "refused", "month,day,year", "01 11 02 20 2020", "aaaa",
    "refused", "refused", "axa", "refused", "[2 3 5 7]", "logical", "[false true true false]", "double", "5"]);
});

test("regexp: a token name in several alternatives takes the one that matched; two tokens of one match with one name are refused", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  assert.deepEqual(run([
    "n = regexp('a1b2c3', 'a(?<d>\\d)|b(?<d>\\d)|c(?<d>\\d)', 'names'); disp([n.d])",
    "t = regexp('a1b2', 'a(?<d>\\d)|b(?<d>\\d)', 'match'); disp([t{:}])",
    tryIt("regexp('12', '(?<x>\\d)(?<x>\\d)', 'names')"),
  ].join("\n")), ["123", "a1b2", "refused"]);
});

test("abs of an integer class's minimum saturates, as MATLAB's; int64's is refused (CORR-D265-ABS-1)", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  assert.deepEqual(run([
    "fprintf('%d ', abs(int8(-128)), abs(intmin('int16')), abs(intmin('int32')), abs(int64(-5)), abs(uint8(7))); fprintf('\\n')",
    "disp(class(abs(int8(-128)))); disp(class(abs(uint16(3))))",
    tryIt("abs(intmin('int64'))"), tryIt("-intmin('int64')"),
  ].join("\n")), ["127 32767 2147483647 5 7", "int8", "uint16", "refused", "refused"]);
});

test("nchoosek's N and K the same class or one double; unique's TreatMissingAsDistinct refused with 'legacy' (CORR-24A-1, CORR-24A-2)", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trimEnd()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  assert.deepEqual(run([
    tryIt("nchoosek(int8(10), uint8(3))"), tryIt("nchoosek(single(5), int8(2))"),
    tryIt("nchoosek(int8(10), int8(3))"), tryIt("nchoosek(int8(10), 3)"), tryIt("nchoosek(10, single(3))"),
    tryIt("unique([1 1], 'legacy', 'TreatMissingAsDistinct', false)"), tryIt("unique([1 1], 'legacy')"),
    tryIt("unique([1 NaN], 'TreatMissingAsDistinct', false)"),
  ].join("\n")), ["refused", "refused", "ran", "ran", "ran", "refused", "ran", "ran"]);
});

test("nchoosek refuses mixed classes and results past their class's range, and keeps exact results near the limits", () => {
  const { spawnSync } = require("node:child_process");
  const tryIt = (e: string) => `try, x = ${e}; disp(class(x)), catch err, m = err.message; disp(['refused: ' m(1:min(numel(m), 24))]), end`;
  const code = [
    tryIt("nchoosek(int32(2000000000), uint32(1000000000))"), tryIt("nchoosek(single(1e7), int8(100))"),
    tryIt("nchoosek(int32(2000000000), int32(1000000000))"), tryIt("nchoosek(1e9, 5e8)"), tryIt("nchoosek(2000, 1000)"),
    tryIt("nchoosek(1030, 515)"), tryIt("nchoosek(single(300), 150)"), tryIt("nchoosek(5, 7)"), tryIt("nchoosek(5, -1)"),
    tryIt("nchoosek(1e307, 5e306)"), tryIt("nchoosek(realmax, floor(realmax / 2))"), tryIt("nchoosek(1e300, 2)"),
    "x = nchoosek(int64(2^53 - 1), 1); disp([class(x) ' ' sprintf('%d', x)])", "x = nchoosek(uint64(2^53 - 1), 1); disp([class(x) ' ' sprintf('%d', x)])",
    "x = nchoosek(int64(2^53 - 1), int64(2^53 - 2)); disp([class(x) ' ' sprintf('%d', x)])",
    "disp(num2str([nchoosek(realmax, 1) == realmax, nchoosek(2^1020, 1) == 2^1020, nchoosek(1e307, 1) == 1e307]))",
    "disp(nchoosek(30, 15)), disp(nchoosek(int8(10), 3)), disp(nchoosek(1e9, 1))",
  ].join("\n");
  const r = spawnSync(process.execPath, [MATLAB_HEAP, require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.split("\n").map((s: string) => s.trim()).filter((s: string) => s !== ""), [
    "refused: nchoosek: N and K must b", "refused: nchoosek: N and K must b",
    "refused: nchoosek: the result, at", "refused: nchoosek: the result, at", "refused: nchoosek: the result, ab",
    "refused: nchoosek: the result, ab", "refused: nchoosek: the result, at", "refused: nchoosek: K must be an i", "refused: nchoosek: K must be an i",
    "refused: nchoosek: the result, at", "refused: nchoosek: the result, at", "refused: nchoosek: the result, at",
    "int64 9007199254740991", "uint64 9007199254740991", "int64 9007199254740991", "1  1  1",
    "155117520", "120", "1.0000e+09"]);
});

test("sum and prod 'native' of logical, sprintf's %s of character codes, strsplit's options refused, interp1's methods and grid, rand's classes and rng's generator and seed", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trim()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  const show = (e: string) => `x = ${e}; disp([class(x) ' ' mat2str(x)])`;
  assert.deepEqual(run([
    show("sum([true true], 'native')"), show("prod([true false], 'native')"), show("sum(int8([1 2]), 'native')"), show("sum([true true])"),
    tryIt("sum('ab', 'native')"), tryIt("mean([true false], 'native')"),
  ].join("\n")), ["logical true", "logical false", "int8 3", "double 2", "refused", "refused"]);
  assert.deepEqual(run([
    "disp(sprintf('%s', [72 105]))", "disp(sprintf('%s|', [65 66 67]))", "disp(sprintf('%s', 65.5))", "disp(sprintf('%c', 65.5))",
    "disp(sprintf('%c%c', 72, 105))", "disp(sprintf('%s:%d', [72 105], 7))", "disp(sprintf('%s-%s', 65, 66))", "disp(sprintf('[%3s|%d]', 65, 66))", "disp(sprintf('%s and %d', [72 105], 3.5))", "disp(sprintf('[%5s]', 65))", "disp(sprintf('%d %s', 1, 'x'))",
    tryIt("sprintf('%s', -1)"), tryIt("sprintf('%a', 1)"), tryIt("sprintf('%bx', 1)"), tryIt("sprintf('%y')"),
  ].join("\n")), ["Hi", "ABC|", "6.550000e+01", "6.550000e+01", "Hi", "Hi:7", "A-B", "[  A|66]", "Hi and 3.500000e+00", "[    A]", "1 x", "refused", "refused", "ran", "ran"]);
  assert.deepEqual(run([
    "disp(strjoin(strsplit('a,,b', ',', 'DelimiterType', 'Simple'), '|'))",
    "disp(strjoin(strsplit('a,,b', ',', 'CollapseDelimiters', false), '|'))",
    tryIt("strsplit('a1b22c', '\\d+', 'DelimiterType', 'RegularExpression')"),
    tryIt("strsplit(repmat('a', 1, 40), '(a+)+$', 'DelimiterType', 'RegularExpression')"),
    tryIt("strsplit('a b', ' ', 'Foo', 1)"), tryIt("strsplit('a b', ' ', 'CollapseDelimiters')"), tryIt("strsplit('a b', ' ', 'DelimiterType', 'glob')"),
  ].join("\n")), ["a|b", "a||b", "refused", "refused", "refused", "refused", "refused"]);
  assert.deepEqual(run([
    "disp(interp1([1 2 3], [10 20 30], 2.5))", "disp(interp1([1 2 3 4], [1 4 9 16], 2.5, 'cubic'))",
    // ('cubic' is cubic convolution since R2020b, exact for a parabola, not pchip's value; makima is documented)
    tryIt("interp1([1 2 3 4], [1 4 9 16], 2.5, 'makima')"), tryIt("interp1([1 2 3], [1 4 9], 'linear', 'pp')"), tryIt("interp1([1 2 3], [1 2 3], 1.5, 'linaer')"),
    tryIt("interp1([1 2 2], [1 2 3], 1.5)"), tryIt("interp1([1 2 3], [1 2], 1.5)"), tryIt("interp1(1, 2, 1)"), tryIt("interp1([1 NaN 3], [1 2 3], 2)"),
    tryIt("interp1([1 2 3], [1 2 3], 2, 'linear', 'nearest')"),
  ].join("\n")), ["25", "6.2500", "ran", "refused", "refused", "refused", "refused", "refused", "refused", "refused"]);
  assert.deepEqual(run([
    tryIt("rand(2, 'like', 1i)"), tryIt("rand(2, 'int8')"), tryIt("rand(2, 'like', sparse(1))"), tryIt("randn(1, 'like', 1i)"), tryIt("rand(1, 'like', true)"),
    tryIt("randi(10, 1, 'like', 1i)"), tryIt("randi([3 2])"), tryIt("randi(0)"), tryIt("randi(2.5)"), tryIt("randi(2^60)"),
    "disp(class(randi(10, 1, 'int8')))", "disp(class(rand(1, 'like', single(1))))", "disp(class(randn(2, 'single')))",
    show("randi([300 300], 1, 'int8')"), show("randi([-10 -10], 1, 'uint8')"), show("randi([1 1], 1, 'logical')"),
  ].join("\n")), ["refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "int8", "single", "single",
    "int8 127", "uint8 0", "logical true"]);
  assert.deepEqual(run([
    tryIt("rng(1, 'philox')"), tryIt("rng('philox')"), tryIt("rng('shuffle', 'combRecursive')"), tryIt("rng(-1)"), tryIt("rng(2.5)"), tryIt("rng(struct('State', 99))"),
    "rng(3); s = rng; disp(s.Seed)", "rng(7, 'twister'); s = rng; disp(s.Seed)", "rng('default'); s = rng; disp(s.Seed)",
    "rng(5); s = rng; a = rand; rng(9); rng(s); b = rand; t = rng; disp([a == b, t.Seed])",
    "rng(0); a = rand; rng(0, 'twister'); disp(a == rand)",
    "rng(0, 'twister'); a = rand; rng(9); rng('twister'); b = rand; s = rng; disp([a == b, s.Seed])",
  ].join("\n")), ["refused", "refused", "refused", "refused", "refused", "refused", "3", "7", "0", "1     5", "1", "1     0"]);
  assert.deepEqual(run([tryIt("linspace(int8(0), int8(10), 3)"), tryIt("linspace(0, uint8(10), 3)"), "disp(class(linspace(single(0), 1, 3)))"].join("\n")),
    ["refused", "refused", "single"]);
});

test("a workspace function giving no value refuses an assignment; exist needs an argument; repmat's counts, empty results and strings; round keeps its class and refuses options; mod and rem of complex refused", () => {
  const { execFileSync } = require("node:child_process");
  const { mkdtempSync, readdirSync, rmSync } = require("node:fs");
  // (in an empty directory: x = save must write nothing, here or anywhere)
  const dir = mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "sb-ws-"));
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8", cwd: dir }).split("\n").map((s: string) => s.trim()).filter((s: string) => s !== "");
  const msg = (e: string) => `try, ${e}; disp('ran'), catch err, disp(err.message), end`;
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch, disp('refused'), end`;
  const show = (e: string) => `x = ${e}; disp([class(x) ' ' mat2str(size(x))])`;
  try {
    assert.deepEqual(run([
      msg("x = save"), msg("x = exist"), "y = 5; disp(exist('y'))",
      show("repmat([1 2], 0, 1)"), show("repmat([1 2], -1, 1)"), show("repmat({1}, 0, 3)"), show("repmat('ab', 0, 1)"), show("repmat(\"ab\", 1, 2)"),
      tryIt("repmat([1 2], 2.5)"), tryIt("repmat([1 2], [2 NaN])"), "disp(mat2str(repmat([1 2], 2, 1)))",
      show("round(single(pi), 2)"), "disp(round(single(pi), 2) == single(3.14))", tryIt("round(int8(5), -1)"),
      "disp(round(pi, 2, 'Significant'))", tryIt("round(2.5, 'TieBreaker', 'even')"), tryIt("round(pi, 2, 'foo')"), "disp(round(123.456, -1))",
      tryIt("mod(1i, 2)"), tryIt("rem(2, 1i)"), "disp(mat2str(mod([5 7], 3)))",
    ].join("\n")), [
      "Too many output arguments.", "Not enough input arguments.", "1",
      "double [0 2]", "double [0 2]", "cell [0 3]", "char [0 2]", "string [1 2]",
      "refused", "refused", "[1 2;1 2]",
      "single [1 1]", "1", "refused",
      "3.1000", "refused", "refused", "120",
      "refused", "refused", "[2 1]"]);
    assert.deepEqual(readdirSync(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("repmat refuses a result past its limits (8 MiB numeric, 200,000 objects), at the boundary for complex and a one-axis repeat; a 16-million-cell result is refused before it is made (it would exhaust the 128 MiB heap)", () => {
  const { spawnSync } = require("node:child_process");
  const tryIt = (e: string) => `try, x = ${e}; disp(numel(x)), catch err, m = err.message; disp(['refused: ' m(1:min(numel(m), 30))]), end`;
  const code = [
    tryIt("repmat(1, 100000, 100000)"), tryIt("repmat(1, 2001, 2000)"), tryIt("repmat('a', 1e9, 1)"), tryIt("repmat(true, [10 10 10 10 10 10 10 10])"),
    tryIt("repmat({1}, 1000, 1000)"), tryIt("repmat({1}, 4000, 4000)"), tryIt("repmat(struct('a', 1), 1, 200001)"), tryIt("repmat(\"ab\", 500, 500)"), tryIt("repmat([1 2; 3 4], 1e300, 1e300)"),
    tryIt("repmat(1, 1000, 1000)"), tryIt("repmat({1}, 400, 500)"), tryIt("repmat([1 2], 0, 1e9)"),
    tryIt("repmat(1i, 1, 524288)"), tryIt("repmat(1i, 1, 524289)"), tryIt("repmat(1, 1, 1048576)"), tryIt("repmat(1, 1048577, 1)"),
  ].join("\n");
  const r = spawnSync(process.execPath, [MATLAB_HEAP, require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.split("\n").map((s: string) => s.trim()).filter((s: string) => s !== ""), [
    "refused: repmat: a result of 1000000000", "refused: repmat: a result of 4002000 el", "refused: repmat: a result of 1000000000", "refused: repmat: a result of 100000000", "refused: repmat: a result of 1000000 el", "refused: repmat: a result of 16000000 e", "refused: repmat: a result of 200001 ele", "refused: repmat: a result of 250000 ele", "refused: Requested array exceeds the ma", "1000000", "200000", "0",
    "524288", "refused: repmat: a result of 524289 ele", "1048576", "refused: repmat: a result of 1048577 el"]);
});

test("a MATLAB function Sagebrush lacks is refused with the catalog's alternative in the message; perms, xcorr and rat", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trim()).filter((s: string) => s !== "");
  const msg = (e: string) => `try, ${e}; disp('ran'), catch err, disp(err.message), end`;
  const out = run([msg("s = sym(1/4)"), msg("g = graph([1 2], [2 3])"), msg("d = readtable('a.csv')"), msg("y = rats"), msg("z = not_a_function_at_all(2)")].join("\n"));
  assert.match(out[0], /^Unrecognized function or variable 'sym'\. sym is not in Sagebrush; instead: Sage mode .*rat\(X\)/);
  assert.match(out[1], /^Unrecognized function or variable 'graph'\. graph is not in Sagebrush; instead: Sage mode's Graph/);
  // (containers.Map was the example of a dotted name; Sagebrush has it now)
  assert.match(out[2], /^Unrecognized function or variable 'readtable'\. readtable is not in Sagebrush; instead: load reads a n/);
  assert.match(out[3], /^Unrecognized function or variable 'rats'\. rats is not in Sagebrush; instead: \[N, D\] = rat\(X\)/);
  assert.equal(out[4], "Unrecognized function or variable 'not_a_function_at_all'.");
  const show = (e: string) => `x = ${e}; disp([class(x) ' ' mat2str(x, 6)])`;
  assert.deepEqual(run([
    show("perms([2 4 6])"), show("perms(int8([1 2]))"), show("size(perms(1:8))"), show("size(perms(int8(1:9)))"), msg("perms(1:9)"), msg("perms(1:1000)"), show("perms('ab')"),
    "[r, l] = xcorr([1 2 3], [0 1 2]); disp(mat2str([r; l]))", "[r, l] = xcorr([1 0 0], [0 1 0]); [~, k] = max(r); disp(l(k))",
    "disp(mat2str(xcorr([1 2 3], 'unbiased'), 5))", "r = xcorr([1i 2], [1 1i]); disp(mat2str([real(r); imag(r)]))", "[r, l] = xcorr([1 2], 3); disp(mat2str([r; l]))",
    "r = xcorr([1 2 3]', [1 1 1]'); disp(mat2str(size(r)))", msg("xcorr([1 2; 3 4])"), msg("xcorr([1 2 3], [1 2], 'biased')"), msg("xcorr(int8([1 2]))"), "try, xcorr([1 2], 1e12); disp('ran'), catch err, disp(err.identifier), end", "r = xcorr([1 2], 600000); disp(mat2str([numel(r) sum(r) r(600001)]))", "disp(xcorr(ones(1, 1e6), 0))", "disp(xcorr([1 0 2^53 -2^53 0 0 0 0], ones(1, 8), 0))", "disp(sum(xcorr(ones(1, 6000))))", msg("xcorr([], [], 5)"),
    "[n, d] = rat(pi); disp([n d])", "[n, d] = rat([0.75 -0.5 Inf NaN 2]); disp(mat2str([n; d]))", "[n, d] = rat(0.333, 0.01); disp([n d])", msg("rat(0.5)"),
    msg("[n, d] = rat(pi, [1 2])"), msg("[n, d] = rat(pi, -1)"), "try, [n, d] = rat(pi, 0); disp('ran'), catch err, disp(err.message(1:31)), end", "[n, d] = rat(0.5, 0); disp([n d])",
    "disp(mat2str(xcorr(1e80 * [1 2 3], 'normalized') * 14, 12))", "disp(mat2str(xcorr(1e-100 * [1 2 3], 'normalized') * 14, 12))", msg("xcorr([0 0], 'normalized')"),
  ].join("\n")), [
    "double [6 4 2;6 2 4;4 6 2;4 2 6;2 6 4;2 4 6]", "int8 [2 1;1 2]", "double [40320 8]", "double [362880 9]",
    "perms of 9 elements is not supported in Sagebrush: its result is limited to 8388608 bytes (8 elements of a double vector); loop over the permutations instead.",
    "perms of 1000 elements is not supported in Sagebrush: its result is limited to 8388608 bytes (8 elements of a double vector); loop over the permutations instead.", "char ['ba';'ab']",
    "[2 5 8 3 0;-2 -1 0 1 2]", "-1",
    "[3 4 4.6667 4 3]", "[1 0 2;0 -1 0]", "[0 0 2 5 2 0 0;-3 -2 -1 0 1 2 3]",
    "[5 1]", "xcorr of a matrix (the correlations of all its columns) is not supported in Sagebrush; give it vectors.",
    "xcorr: with scaleopt 'biased', x and y must have the same length.", "xcorr of int8 input is not supported; it takes double or single vectors.",
    "MATLAB:nomem", "[1200001 9 5]", "1000000", "1", "36000000", "xcorr of empty vectors is not supported in Sagebrush.",
    "355   113", "[3 -1 1 0 2;4 2 0 0 1]", "1     3",
    "rat with one output (the continued fraction as text) is not supported in Sagebrush; use [N, D] = rat(X), which gives X as N./D.",
    "rat: tol must be a real nonnegative scalar.", "rat: tol must be a real nonnegative scalar.", "rat: the tolerance 0 cannot be", "1     2",
    "[3 8 14 8 3]", "[3 8 14 8 3]", "xcorr: 'normalized' needs vectors that are finite and not all zero."]);
});

test("perms and xcorr are made within their limits, and refused past them", () => {
  const { spawnSync } = require("node:child_process");
  const tryIt = (e: string) => `try, x = ${e}; disp(mat2str(size(x))), catch err, m = err.message; disp(['refused: ' m(1:min(numel(m), 24))]), end`;
  const code = [
    tryIt("perms(1:8)"), tryIt("perms(int8(1:9))"), tryIt("perms('abcdefghi')"), tryIt("perms(1:9)"), tryIt("perms(1:1e5)"), tryIt("xcorr([1 2], 499999)"),
  ].join("\n");
  const free = [
    tryIt("xcorr([1 2], 499999)"), tryIt("xcorr([1 2], 500000)"), tryIt("xcorr([1 2], 1e10)"), tryIt("xcorr([], [], 1e9)"), tryIt("xcorr(ones(1, 3000))"), tryIt("xcorr(ones(1, 4000))"),
  ].join("\n");
  const run = (heap: string[], text: string) => {
    const r = spawnSync(process.execPath, [...heap, require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", text],
      { encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.split("\n").map((l: string) => l.trim()).filter((l: string) => l !== "");
  };
  assert.deepEqual(run([MATLAB_HEAP], code), [
    "[40320 8]", "[362880 9]", "refused: perms of 9 elements is n", "refused: perms of 9 elements is n", "refused: perms of 100000 elements",
    "refused: Not enough memory for th"]);
  assert.deepEqual(run([], free), [
    "[1 999999]", "[1 1000001]", "refused: Not enough memory for th", "refused: xcorr of empty vectors i", "[1 5999]", "[1 7999]"]);
});

test("end inside a function call within an index is the enclosing indexed variable's: x(min(end, 5)), A(end, min(end, 2)), and y's in x(y(end))", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trim()).filter((s: string) => s !== "");
  const tryIt = (e: string) => `try, ${e}; disp('ran'), catch err, disp(err.message), end`;
  assert.deepEqual(run([
    "x = 10:10:80; disp(mat2str(x(min(end, 5))))", "x = 10:10:30; disp(mat2str(x(1:min(end, 5))))", "x = 10:10:80; disp(mat2str(x(end-1:end)))",
    "x = 10:10:80; y = [1 2 3]; disp(mat2str(x(y(end))))", "A = magic(4); disp(mat2str(A(end, min(end, 2))))", "A = magic(4); disp(mat2str(A(min(end, 3), end)))",
    "x = 1:10; disp(mat2str(x(max(1, end-2):end)))", "x = 1:10; disp(mat2str(x(round(end / 2))))", "x = 1:10; disp(mat2str(x(numel(x(1:min(end, 4))))))",
    "s = 'hello'; disp(s(1:min(end, 3)))", "c = {1, 2, 3}; disp(mat2str(c{min(end, 2)}))", "x = 1:10; x(min(end, 3)) = 0; disp(mat2str(x(1:4)))",
    "f = @(v) v(min(end, 2)); disp(f([7 8 9]))",
    tryIt("disp(min(end, 5))"), tryIt("x = 1:3; disp(x(min(abs(end), 2)))"),
    "function r = g(v)\nr = v(min(end, 2));\nend",
  ].join("\n").replace("function r = g(v)", "disp(g([4 5 6]))\nfunction r = g(v)")), [
    "50", "[10 20 30]", "[70 80]",
    "30", "14", "12",
    "[8 9 10]", "5", "4",
    "hel", "2", "[1 2 0 4]",
    "8",
    "'end' cannot be used with a function call.", "2", "ran",
    "5"]);
});

test("an index's computed base is made once when an end refers to it: s(tick()).a(min(end, 5)), c{tick()}{min(end, 3)} and the assignment s(tick()).a(min(end, 5)) = v call tick once", () => {
  const { execFileSync } = require("node:child_process");
  const code = [
    "global calls",
    "calls = 0; s(1).a = 10:10:80; s(2).a = [1 2]; disp(s(tick()).a(min(end, 5))); disp(calls)",
    "calls = 0; c = {10:10:80, [1 2]}; disp(c{tick()}(min(end, 5))); disp(calls)",
    "calls = 0; y = [1 2 3]; disp(c{tick()}(y(end))); disp(calls)",
    "calls = 0; disp(s(tick()).a(end)); disp(calls)",
    "calls = 0; disp(c{tick()}(end)); disp(calls)",
    "f = @(k) s(k).a(min(end, 2)); disp(f(2))",
    "calls = 0; d = {{10, 20, 30}, {1, 2}}; disp(d{tick()}{min(end, 3)}); disp(calls)",
    "calls = 0; disp([d{tick()}{min(end, 3)}]); disp(calls)",
    "calls = 0; s(tick()).a(min(end, 5)) = 99; disp(mat2str(s(1).a)); disp(mat2str(s(2).a)); disp(calls)",
    "calls = 0; s(tick()).a(end) = 7; disp(mat2str(s(1).a)); disp(calls)",
    "g_test()",
    "function g_test()",
    "  global calls gs gc",
    "  calls = 0; gs(1).a = 10:10:80; gs(2).a = [1 2]; gs(tick()).a(min(end, 5)) = 99; disp(mat2str(gs(1).a)); disp(calls)",
    "  calls = 0; gc = {10:10:80, [1 2]}; gc{tick()}(min(end, 5)) = 99; disp(mat2str(gc{1})); disp(calls)",
    "end",
    "function r = tick()",
    "  global calls",
    "  calls = calls + 1;",
    "  r = calls;",
    "end",
  ].join("\n");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code], { encoding: "utf8" })
    .split("\n").map((s: string) => s.trim()).filter((s: string) => s !== "");
  assert.deepEqual(out, ["50", "1", "50", "1", "30", "1", "80", "1", "80", "1", "2",
    "30", "1", "30", "1", "[10 20 30 40 99 60 70 80]", "[1 2]", "1", "[10 20 30 40 99 60 70 7]", "1",
    "[10 20 30 40 99 60 70 80]", "1", "[10 20 30 40 99 60 70 80]", "1"]);
});

test("edge values from the catalog probe: rem(x, 0), prod of complex, polyval with Inf and single, find(0), inv(-0), median of logical, max/min argument forms, size arguments, and inputs refused where the pages list other classes", () => {
  const { execFileSync } = require("node:child_process");
  const run = (code: string) => execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8" }).split("\n").map((s: string) => s.trim()).filter((s: string) => s !== "");
  const show = (e: string) => `x = ${e}; disp([class(x) ' ' mat2str(size(x)) ' ' mat2str(x, 6)])`;
  const tryIt = (e: string) => `try, x = ${e}; disp('ran'), catch err, disp('refused'), end`;
  assert.deepEqual(run([
    show("rem(5, 0)"), show("prod([1+2i 3])"), show("polyval([1 0], Inf)"), show("polyval(single([1 2]), 2)"), show("find(0)"), show("find([0 0])"),
    show("inv(-0)"), show("median([true false true])"), show("max([1 5; 7 2], [], [1 2])"), show("max([true false], [false false])"),
    show("ones(2, 'like', int16(1))"), show("zeros([])"), show("eye(2, 'like', single(1))"), "disp(strjoin(strsplit('a  b', ' ', 'CollapseDelimiters', true), '|'))",
  ].join("\n")), [
    "double [1 1] NaN", "double [1 1] 3+6i", "double [1 1] Inf", "single [1 1] 4", "double [0 0] []", "double [1 0] zeros(1,0)",
    "double [1 1] -Inf", "logical [1 1] true", "double [1 1] 7", "logical [1 2] [true false]",
    "int16 [2 2] [1 1;1 1]", "double [0 0] []", "single [2 2] [1 0;0 1]", "a|b",
  ]);
  assert.deepEqual(run([
    tryIt("rem(5, Inf)"), tryIt("sum([1 2; 3 4], zeros(1, 0))"), tryIt("sum([1 2; 3 4], [1 2; 3 4])"), tryIt("max([1 5; 7 2], 'all', 2)"),
    tryIt("max([1 5; 7 2], [], [1 2; 3 4])"), tryIt("max([1 5], [])"), tryIt("max([1 5], [2 3], 2)"), tryIt("ones(1, '', 'like', int16(1))"),
    tryIt("ones(1, [2 3])"), tryIt("eye([2 2 2])"), tryIt("reshape(1:6, [6])"), tryIt("median([true false])"), tryIt("median('abc')"), tryIt("mode('abc')"),
    tryIt("norm(int8(3))"), tryIt("inv(true)"), tryIt("eig(int8(2))"), tryIt("var(int8([1 2]))"), tryIt("std('abc')"), tryIt("polyfit(int32([1 2 3]), [1 2 3], 1)"),
    tryIt("fzero(@(x) cos(x) - x, int8(1))"), tryIt("interp1([1 2 3], [10 20 30], 4, 'linear', 1 + 2i)"), tryIt("interp1([1 2 3], [10 20 30], 4, 'linear', [1 2])"),
    tryIt("strrep({1, 2}, 'a', 'b')"), tryIt("strcat(1, 'b')"), tryIt("strsplit('a b', '')"), tryIt("strsplit('a b', ' ', 'CollapseDelimiters', [1 2])"),
    tryIt("arrayfun(@(x) x, 1:3, 'UniformOutput', [])"), tryIt("num2str(pi, -1)"), tryIt("linspace(Inf, 1, 5)"), tryIt("linspace(0, 1, [2 3])"),
    tryIt("polyfit([1 2 3], [1 2 3], -1)"), tryIt("cell('abc')"), tryIt("sprintf(5)"), tryIt("1:'c'"), tryIt("isfield(5, 'a')"),
    tryIt("norm([1 2; 3 4], [1 2; 3 4])"), tryIt("norm([1 2], 0)"), tryIt("max([1 5], [1+2i 3])"), tryIt("polyfit(1:3, [1 2 3], 3)"),
    tryIt("interp1([1 2 3], [10 20 30], 1 + 2i)"), tryIt("cumsum([1 2; 3 4], 'all')"), tryIt("sum([1 2; 3 4], [])"),
    tryIt("mod(5, Inf)"), tryIt("mod([1 2], [Inf 1])"),
  ].join("\n")), [
    // (rem(5, Inf), mod(5, Inf) and mod([1 2], [Inf 1]) run: MATLAB gives their values, observed MATLAB R2026b,
    // 2026-11-21; test/matlab-elementwise-corpus.test.ts pins them)
    "ran", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused",
    "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused",
    // (linspace(Inf, 1, 5) runs: the limits of its points, Sagebrush's own rule)
    "refused", "refused", "ran", "refused", "refused", "refused", "refused", "refused", "ran",
    "refused", "refused", "refused", "refused", "refused", "refused", "refused", "ran", "ran",
  ]);
  assert.deepEqual(run([
    "disp(isfield(5, 'a'))", "disp(isfield(struct('a', 1), 5))", show("sprintf('%d', 1 + 2i)"), show("sprintf('')"), show("linspace(0, 1, NaN)"),
    "s = regexp('xyz', '(?<d>\\d+)', 'names'); disp(mat2str(size(s)))", show("det(single(2))"), show("cumsum(int8([100 100]))"),
    "disp(sprintf('%5.2f|', 'ab'))", show("mode(zeros(1, 0))"), show("max([1 5; 7 2], [], 'all')"),
    show("prod(complex(zeros(1, 0)))"), show("prod(complex(zeros(0, 3)))"), show("prod(complex(zeros(3, 0)), 2)"), show("prod([1+2i 3; 2 1i], 2)"),
    show("max([1 NaN 3], 'omitnan')"), show("min([4 NaN 2], 'omitnan')"),
  ].join("\n")), ["0", "0", "char [1 1] '1'", "char [1 0] char(zeros(1,0))", "double [1 1] NaN", "[0 0]", "single [1 1] 2", "int8 [1 2] [100 127]",
    "97.00|98.00|", "double [1 1] NaN", "double [1 1] 7",
    "double [1 1] 1", "double [1 3] [1 1 1]", "double [3 1] [1;1;1]", "double [2 1] [3+6i;0+2i]",
    "double [1 1] 3", "double [1 1] 2"]);
});

test("a matrix product with an Inf or NaN is refused (dense, sparse, mixed and mpower), since where Inf and NaN land depends on how it is computed; a scalar factor, finite matrices and A^1 are not", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "try, x = complex([Inf 2; 3 4], [Inf 6; 7 8]) * eye(2); catch e, disp(e.message), end",
    "try, x = [Inf 2; 3 4] * eye(2); catch e, disp(e.message), end",
    "try, x = eye(2) * [1 2; NaN 4]; catch e, disp(e.message), end",
    "try, x = [Inf 0] * [0; 1]; catch e, disp(e.message), end",
    "try, x = single([Inf 2; 3 4]) * eye(2); catch e, disp(e.message), end",
    "disp(mat2str(Inf * eye(2))); disp(mat2str([1 2; 3 4] * [5; 6])); disp(mat2str(2 * [1 NaN]))",
    "A = complex([Inf 2; 3 4], [Inf 6; 7 8]);",
    "try, x = sparse(A) * speye(2); catch e, disp(e.message), end",
    "try, x = [Inf 2; 3 4] * speye(2); catch e, disp(e.message), end",
    "try, x = speye(2) * [Inf 2; 3 4]; catch e, disp(e.message), end",
    "try, x = [Inf 2; 3 4]^2; catch e, disp(e.message), end",
    "try, x = [Inf 2; 3 4]^3; catch e, disp(e.message), end",
    "disp(mat2str([Inf 2; 3 4]^1)); disp(mat2str([Inf 2; NaN 4]^0)); disp(mat2str([2 0; 0 4]^-1)); disp(mat2str([1 2; 3 4]^3))",
    "disp(mat2str(full(sparse([1 2; 3 4]) * speye(2)))); disp(mat2str(full(2 * sparse([Inf 1]))))",
    "disp(mat2str(size([Inf 1] * zeros(2, 0)))); disp(mat2str(zeros(2, 0) * zeros(0, 3))); disp(mat2str(size(zeros(0, 2) * [Inf 1; 2 3])))",
    "warning('off', 'all'); disp(isequal([1 1; 1 1]^-1, inv([1 1; 1 1]))); disp(isequal([1 0; 0 0]^-1, inv([1 0; 0 0])));",
    "disp(isequal(full(sparse(A)^1), A)); disp(mat2str(full(sparse([1 2; 3 4])^2))); disp(mat2str(full(sparse([1 2; 3 4])^0)))",
    "try, x = sparse([Inf 2; 3 4])^sparse(2); catch e, disp(e.message), end",
    "try, x = [Inf 2; 3 4]^sparse(2); catch e, disp(e.message), end",
    "try, x = [1e200 0; 0 1e200]^3; catch e, disp(e.message), end",
    "try, x = sparse([1e200 0; 0 1e200])^3; catch e, disp(e.message), end",
    "try, x = [1 1; 1 1]^-2; catch e, disp(e.message), end",
    "try, x = [Inf 2; 3 4]^-1; catch e, disp(e.message), end",
    "C = complex([1 2; 3 5], [1 0; 0 -1]); d = @(X) max(abs(X(:))); disp(d(C^-1 * C - eye(2)) < 1e-12); disp(d(C^-2 * C^2 - eye(2)) < 1e-12); disp(d(C^-3 * C^3 - eye(2)) < 1e-12)",
    "disp(isequal(complex([1 1; 1 1], [1 1; 1 1])^-1, Inf(2)))",
    "try, x = single([1e20 0; 0 1e20])^3; catch e, disp(e.message), end",
    "try, x = single([1e20 0; 0 1e20])^4; catch e, disp(e.message), end",
    "disp(class(single([1 2; 3 4])^3)); disp(mat2str(single([1 2; 3 4])^3))",
    "try, x = single([1e-40 0; 0 1e-40])^-2; catch e, disp(e.message), end",
    "Y = single(C)^-2; fprintf('%.17g %.17g\\n', imag(Y(1, 2)), imag(Y(2, 1)))",
    "X = single([0.1 0.2; 0.3 0.5])^3; fprintf('%.17g\\n', double(X(2, 1)))",
    "Z = [1 + 2^-24 0; 0 1]^single(2); fprintf('%s %.17g\\n', class(Z), double(Z(1, 1)))",
    "S = single(C); disp(class(S^-2)); disp(d(double(S^-1 * S) - eye(2)) < 1e-5); disp(d(full(sparse(C)^-1 * C) - eye(2)) < 1e-12)",
  ].join("\n")], { encoding: "utf8" });
  const refused = "Matrix multiplication of values that include Inf or NaN is not supported in Sagebrush: " +
    "where Inf and NaN appear in the result depends on how the product is computed. Multiply finite values, or write the sums out with .* and sum.";
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [refused, refused, refused, refused, refused,
    "[Inf NaN;NaN Inf]", "[17;39]", "[2 NaN]", refused, refused, refused, refused, refused,
    "[Inf 2;3 4]", "[1 0;0 1]", "[0.5 0;0 0.25]", "[37 54;81 118]", "[1 2;3 4]", "[Inf 2]", "[1 0]", "[0 0 0;0 0 0]", "[0 2]",
    "1", "1", "1", "[7 10;15 22]", "[1 0;0 1]", refused, refused, refused, refused, refused,
    "A negative matrix power of values that include Inf or NaN is not supported in Sagebrush: it is inv(A), whose result for them is not certified.",
    "1", "1", "1", "1", refused, refused, "single", "[37 54;81 118]", refused, "-2.6367796834847468e-16 -4.163336342344337e-16", "0.11100000888109207", "single 1.0000001192092896", "single", "1", "1"]);
});

test("inv, \\ and / refuse values that include Inf or NaN (no certified answer for them); scalars and finite systems are unchanged; isequaln compares complex parts with NaN equal to NaN", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "try, x = inv([Inf 2; 3 4]); catch e, disp(e.message), end",
    "try, x = [Inf 2; 3 4] \\ [1; 2]; catch e, disp(e.message), end",
    "try, x = [1 2; 3 4] \\ [NaN; 2]; catch e, disp(e.message), end",
    "try, x = [1 2] / [Inf 2; 3 4]; catch e, disp(e.message), end",
    "try, x = sparse([Inf 2; 3 4]) \\ [1; 2]; catch e, disp(e.message), end",
    "try, x = [NaN; 1] \\ [1; 2]; catch e, disp(e.message), end",
    "disp(mat2str(size([Inf 2; 3 4] \\ zeros(2, 0)))); disp(mat2str(size(zeros(0, 2) / [Inf 3; 2 4]))); disp(mat2str(size(sparse([Inf 2; 3 4]) \\ zeros(2, 0))))",
    "disp(inv(Inf)); disp(mat2str([2 0; 0 4] \\ [2; 4])); disp(mat2str([Inf 2] / 2)); disp(mat2str(4 \\ [Inf 8]))",
    "disp(isequaln(complex(1, NaN), complex(1, NaN))); disp(isequaln(single(complex(1, NaN)), complex(1, NaN))); disp(isequaln(complex(NaN, 1), complex(NaN, 2))); disp(isequaln([NaN 1], [NaN 1])); disp(isequal(complex(1, NaN), complex(1, NaN)))",
  ].join("\n")], { encoding: "utf8" });
  const msg = (what: string) => what + " of values that include Inf or NaN is not supported in Sagebrush: its result for them is not certified. Solve with finite values.";
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [msg("inv"), msg("A linear solve (\\)"), msg("A linear solve (\\)"), msg("A linear solve (/)"), msg("A linear solve (\\)"), msg("A linear solve (\\)"),
    "[2 0]", "[0 2]", "[2 0]", "0", "[1;1]", "[Inf 1]", "[Inf 2]", "1", "1", "0", "1", "0"]);
});

test("interp1's pchip and spline methods with single values are refused (their slopes would need single arithmetic at each step); linear and nearest are not", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "try, y = interp1(single([1 2 3]), single([4 5 7]), single(1.5), 'pchip'); catch e, disp(e.message), end",
    "try, y = interp1([1 2 3], single([4 5 7]), 2.5, 'spline'); catch e, disp(e.message), end",
    "disp(class(interp1(single([1 2 3]), single([4 5 7]), single(1.5)))); disp(interp1(single([1 2 3]), single([4 5 7]), single(1.4), 'nearest'))",
  ].join("\n")], { encoding: "utf8" });
  const msg = (m: string) => "interp1's '" + m + "' method with single values is not supported in Sagebrush: its slopes would have to be computed in single arithmetic at each step.";
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [msg("pchip"), msg("spline"), "single", "4"]);
});

test("polyval, conv and interp1 in single: a double query distance stays double, the work is capped before the loops start (a large double interp1 is not), cubic setups are bounded only for data the kernels don't take, and makima gives its page's value", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "y = interp1([0 2], single([0 3]), 1+2^-24); disp(sprintf('%s %.17g', class(y), y))",
    "y = polyval(single([1 0]), single(3), [], [1 2]); disp(sprintf('%s %.17g', class(y), y))",
    "try, y = conv(single(ones(1, 5000)), single(ones(1, 5000))); catch e, disp(e.message), end",
    "try, y = polyval(single(ones(1, 5000)), single(ones(1, 5000))); catch e, disp(e.message), end",
    "try, y = interp1([1 2], single(ones(2, 5000)), ones(1, 5000)); disp(all(y(:) == 1) && isequal(size(y), [5000 5000])); catch e, disp(e.message), end",
    "try, y = interp1([1 2], ones(2, 1000), ones(1, 1001), 'pchip'); disp(mat2str([size(y) min(y(:)) max(y(:))])), catch e, disp(e.message), end",
    "disp(sprintf('%.6f', interp1([1 2 3], [4 5 7], 1.5, 'makima')))",
    "try, y = interp1([1:1000 Inf], 1:1001, 1.5, 'spline'); catch e, disp(e.message), end",
    "try, y = interp1([1:999 Inf], complex(1:1000, 1), 2.5, 'spline'); catch e, disp(e.message), end",
    "try, y = interp1(1:1000001, 1:1000001, 2.5, 'pchip'); disp(y), catch e, disp(e.message), end",
    "disp(sprintf('%.6g', interp1(1:1000, (1:1000).^2, 2.5, 'spline')))",
    "y = interp1([1 2], ones(2, 4500), 1.5 * ones(1, 4500)); disp(mat2str(size(y))); disp(y(4500, 4500))",
    "c = conv(single(ones(1, 3)), single(ones(1, 4000))); disp(mat2str(double(c(1:4)))); disp(mat2str(interp1([1 2 3], [4 5 7], [0 1.5 NaN 3.5], 'linear', 9)))",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), ["single 1.5000001192092896", "single 1",
    "conv of single vectors of 5000 and 5000 elements is not supported in Sagebrush: too much work.",
    "polyval of a single polynomial with 5000 coefficients at 5000 points is not supported in Sagebrush: too much work.",
    "1" /* a large linear interp1, single as double, is computed */,
    "[1001 1000 1 1]", "4.384375"  /* the page's formula: slopes 0.375 and 1.3, so 4.5 + (0.375 - 1.3)/8 */,
    "interp1's 'spline' method with 1001 sample points for 1 column of values is not supported in Sagebrush: its dense solve would be too much work.",
    "interp1's 'spline' method with 1000 sample points for 1 column of values is not supported in Sagebrush: its dense solve would be too much work.",
    "2.5000",
    "6.25", "[4500 4500]", "1", "[1 2 3 3]", "[9 4.5 NaN 9]"]);
});

test("spline and pchip take a million data sites, and refuse, before setting up slopes, splines whose dense solve (with a site that is not finite) would be too much work", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "try, y = spline([1:1000 Inf], 1:1001, 1.5); catch e, disp(e.message), end",
    "try, y = spline([1:999 Inf], complex(1:1000, 1), 1.5); catch e, disp(e.message), end",
    "try, y = spline([1:1000 Inf], [0 1:1001 0], 1.5); catch e, disp(e.message), end",
    "try, y = spline([1:799 Inf], [1:800; 1:800], 1.5); catch e, disp(e.message), end",
    "try, y = pchip(1:1000001, 1:1000001, 2.5); disp(y), catch e, disp(e.message), end",
    "try, y = pchip(1:500001, [1:500001; 1:500001], 2.5); disp(mat2str(y)), catch e, disp(e.message), end",
    "try, y = spline(1:3, 1:4, 2); catch e, disp(e.message), end",
    "disp(sprintf('%.6g', spline(1:1000, (1:1000).^2, 2.5))); disp(sprintf('%.6g', spline(1:3, [1 4 9], 2.5))); disp(sprintf('%.6g', pchip(1:4, [1 2 3 4], 2.5)))",
    "y = pchip(1:400000, 1:400000, [2.5 7]); disp(mat2str(y))",
  ].join("\n")], { encoding: "utf8" });
  const msg = (f: string, n: number, rows: string, dense: boolean) => f + " with " + n + " data sites for " + rows + " of values is not supported in Sagebrush: " +
    (dense ? "its dense solve would be too much work." : "too much work.");
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [msg("spline", 1001, "1 row", true), msg("spline", 1000, "1 row", true),
    msg("spline", 1001, "1 row", true), msg("spline", 800, "2 rows", true), "2.5000", "[2.5;2.5]",
    "The number of sites, 3, is incompatible with the number of values, 4.", "6.25", "6.25", "2.5", "[2.5 7]"]);
});

test("spline and interp1's spline solve their tridiagonal system in its band, with numpy.linalg.solve's values: large splines are made, and a system with a site that is not finite is still solved densely", () => {
  const { execFileSync } = require("node:child_process");
  const path = require("node:path");
  const cli = path.join(__dirname, "..", "src", "cli.js");
  // (the banded solve against the dense one, value for value, on systems that pivot)
  const exact = execFileSync(process.execPath, [cli, "-c", [
    "import random, numpy as np, _matlab_numeric as mn",
    "random.seed(3)",
    "differ = swapped = 0",
    "for t in range(400):",
    "    n = random.randint(2, 30)",
    "    sc = lambda: random.choice([1.0, 1e-8, 1e8, 3.7]) * random.uniform(-1, 1)",
    "    sub, diag, sup, r = [sc() for _ in range(n)], [sc() for _ in range(n)], [sc() for _ in range(n)], [sc() for _ in range(n)]",
    "    sub[0] = sup[-1] = 0.0",
    "    if t % 9 == 0: r[random.randrange(n)] = float('inf')",
    "    A = np.zeros((n, n))",
    "    for k in range(n):",
    "        A[k, k] = diag[k]",
    "        if k: A[k, k - 1] = sub[k]",
    "        if k + 1 < n: A[k, k + 1] = sup[k]",
    "    swapped += any(abs(sub[k + 1]) > abs(diag[k]) for k in range(n - 1))",
    "    differ += [repr(float(v)) for v in np.linalg.solve(A, np.array(r))] != [repr(v) for v in mn._tridiag_solve(sub, diag, sup, r)]",
    "print(differ, swapped > 300)",
  ].join("\n")], { encoding: "utf8", cwd: path.join(__dirname, "..", "..", "lib") }).trim();
  assert.equal(exact, "0 True");
  const out = execFileSync(process.execPath, [cli, "--matlab", "-c", [
    "disp(interp1(1:1001, 1:1001, 1.5, 'spline')), disp(interp1(1:1000, complex(1:1000, 1), 2.5, 'spline'))",
    "disp(spline(1:1001, 1:1001, 1.5)), disp(sprintf('%.4f ', spline(1:800, [1:800; 1:800], 1.5))), disp(sprintf('%.4f', spline(1:1001, [0 1:1001 0], 1.5)))",
    "x = linspace(0, 10, 100000); disp(abs(spline(x, sin(x), 2.5) - sin(2.5)) < 1e-9), disp(max(abs(interp1(x, sin(x), [2.5 7.25], 'spline') - sin([2.5 7.25]))) < 1e-9)",
    "try, y = spline([1:5 Inf], 1:6, 2.5); catch e, disp(e.message), end",
    "try, y = spline(1:200001, 1:200001, 2.5); disp(y), catch e, disp(e.message), end",
    "try, y = interp1(1:100001, [1:100001; 1:100001]', 2.5, 'spline'); disp(mat2str(y)), catch e, disp(e.message), end",
    "try, y = pchip(1:200001, 1:200001, [2.5 7]); disp(mat2str(y)), catch e, disp(e.message), end",
    // (beyond a short last step, against rational arithmetic)
    "x = [0:6 6+1e-8]; y = [.3 -1.2 .8 .1 1.4 -.6 .5 .9]; disp(sprintf('%.9g', spline(x, y, 12), interp1(x, y, 12, 'spline')))",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()).filter((s: string) => s !== ""),
    ["1.5000", "2.5000 + 1.0000i", "1.5000", "1.5000 1.5000", "1.3415", "1", "1", "Singular matrix",
    "2.5000", "[2.5 2.5]", "[2.5 7]", "9.05900469e+099.05900469e+09"]);
});

test("atan2 at signed zeros as MATLAB gives them (0 for every pair of zeros, unlike IEEE and Octave; observed MATLAB R2026b, 2026-11-21, for (-0, 0)); deconv refused in words; gamma(-Inf) is Inf", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "disp([atan2(0, -0), atan2(-0, -0), 1 / atan2(0, -0), 1 / atan2(-0, -0)])",
    "disp([atan2(0, 0), 1 / atan2(-0, 0), atan2(1, -0), atan2(-1, -0)])",
    "disp(class(atan2(single(0), single(-0)))), disp(atan2(single(-0), single(-0)))",
    "try, [q, r] = deconv([Inf 2 3], [1 2]); catch e, disp(e.message), end",
    "try, q = deconv([1 2 3], [NaN 2]); catch e, disp(e.message), end",
    "[q, r] = deconv([1 2 3], [1 2]); disp(mat2str([q r]))",
    "y = gamma([1 -Inf]); disp(y)",
    "disp([gamma(Inf), 1 / gamma(0)])",
  ].join("\n")], { encoding: "utf8" });
  const refused = "deconv of values that include Inf or NaN is not supported in Sagebrush: its result for them is not certified. Divide finite values.";
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()).filter((s: string) => s !== ""), [
    "0     0   Inf   Inf", "0       Inf    1.5708   -1.5708", "single", "0", refused, refused, "[1 0 0 0 3]",
    "1   Inf", "Inf     0"]);
});

test("trapz with a scalar spacing X is X*trapz(Y), as MathWorks documents, where X/2 or half a pair sum is subnormal (Octave departs there)", () => {
  const { execFileSync } = require("node:child_process");
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "x = 5e-324; y = [1e300 1e300]; disp(sprintf('%.17g %d', trapz(x, y), isequal(trapz(x, y), x*trapz(y))))",
    "x = 1e300; y = [5e-324 0]; disp(sprintf('%.17g %d', trapz(x, y), isequal(trapz(x, y), x*trapz(y))))",
    "x = single(1e-45); y = single([1e38 1e38]); q = trapz(x, y); disp(sprintf('%s %.9g %d', class(q), q, isequal(q, x*trapz(y))))",
    "x = single(1e30); y = single([1e-45 0]); q = trapz(x, y); disp(sprintf('%s %.9g %d', class(q), q, isequal(q, x*trapz(y))))",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [
    "4.9406564584124657e-24 1", "0 1", "single 1.40129842e-07 1", "single 0 1"]);
});

test("trapz returns Inf and NaN without NumPy reduction warnings", () => {
  const { spawnSync } = require("node:child_process");
  const cli = require("node:path").join(__dirname, "..", "src", "cli.js");
  const r = spawnSync(process.execPath, [cli, "--matlab", "-c", [
    "disp(trapz([1e308 0 1e308]))", // test_sweep50.matlab.out
    "disp(trapz([0 1 2 3], [8e307 8e307 8e307 8e307]))",
    "disp(trapz([Inf 0 -Inf]))",
  ].join("\n")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  assert.deepEqual(r.stdout.trim().split(/\s+/), ["Inf", "Inf", "NaN"]);
});

test("trapz in single admits its steps' work before making them: refused in words past the budget, made below it", () => {
  const { execFileSync } = require("node:child_process");
  const path = require("node:path");
  const cli = path.join(__dirname, "..", "src", "cli.js");
  // (the bound itself, and its two sides with the budget lowered, on small arrays: an 11-by-10
  // single array is (11 - 1) * 10 = 100 steps, a 12-by-10 one 110; stored transposed)
  const unit = execFileSync(process.execPath, [cli, "-c", [
    "import numpy as np, _matlab as m, _matlab_poly as p",
    "print(p._SINGLE_STEPS_WORK)",
    "p._SINGLE_STEPS_WORK = 100",
    "q = p.trapz_n(m._finish(np.ones((10, 11)), 'single'))",
    "print(m.class_(q), m._dims(q), float(m._farr(q).reshape(-1)[0]))",
    "try:",
    "    p.trapz_n(m._finish(np.ones((10, 12)), 'single'))",
    "except m.MatlabError as e:",
    "    print(e)",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(unit.trim().split("\n").map((s: string) => s.trim()), ["20000000", "single (1, 10) 10.0",
    "trapz of single values with 12 points for 10 columns is not supported in Sagebrush: too much work."]);
  const out = execFileSync(process.execPath, [cli, "--matlab", "-c", [
    "q = trapz(single(ones(1001, 20))); disp([class(q) ' ' mat2str(size(q)) ' ' num2str(q(1))])",
    "try, q = trapz([1 2 3], single([1 2])); catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [
    "single [1 20] 1000",
    "Point spacing must be a scalar specifying uniform spacing or a vector of x-coordinates with length equal to the size of Y along the integration dimension."]);
});

test("complex .^ past the floating-point range gives each part's true value (Octave's are not), and a complex zero to a negative or imaginary power is refused in words", () => {
  const { execFileSync } = require("node:child_process");
  // (each part printed with + 0, so that a zero's sign, which nothing documents, is not compared)
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", [
    "p = @(w) disp(sprintf('%g %g', real(w) + 0, imag(w) + 0));",
    "p((3e5-2e-4i) .^ 98), p((3e5+2e-4i) .^ 98), p((3e5-2e-4i) .^ 99), p((-3e5-2e-4i) .^ 98)",
    "p((3e5-2e-4i) .^ 120), p((3e5-2e-4i) .^ 98.5), p((1e200+1e200i) .^ 2), p((1e300i) .^ 3)",
    "p(complex(1e300, 0) .^ 3), p((2+3i) .^ 1000), p((1e-200+1e-200i) .^ -2)",
    "p((1e-200+1e-200i) .^ -7), p((1e-200+1e-200i) .^ -3)",
    "p((1+2i) .^ 3), p(complex(0, 0) .^ 2), p(complex(0, 0) .^ (1+1i)), p((0+0i) .^ -3), disp(isreal((0+0i) .^ -3))",
    "try, p(complex(0, 0) .^ -3), catch e, disp(e.message), end",
    "try, p(complex(0, 0) .^ -0.5), catch e, disp(e.message), end",
    "try, p(complex(0, 0) .^ (-1+1i)), catch e, disp(e.message), end",
    "try, p(complex(0, 0) .^ 1i), catch e, disp(e.message), end",
    "try, p(0 .^ complex(-1, 1)), catch e, disp(e.message), end",
    "try, p([0, 1i] .^ -3), catch e, disp(e.message), end",
    "C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4);",
    "try, w = C .^ -3; p(full(w(2, 1))), catch e, disp(e.message), end",
    "try, p((1e300+1e-10i) .^ 2), catch e, disp(e.message), end",
    // (the correctness review's probes: a part that the scaling would turn into 0, a log-modulus that rounds to 0
    // under a huge imaginary exponent, an angle that underflows to 0 under a large power)
    "try, p(complex(1e300, 5e-324) .^ 2), catch e, disp(e.message), end",
    "try, p(complex(-1e300, 5e-324) .^ 2), catch e, disp(e.message), end",
    "try, p(complex(1, 1e-8) .^ complex(0, -1e12)), catch e, disp(e.message), end",
    "try, p(complex(1e300, 5e-324) .^ 100), catch e, disp(e.message), end",
  ].join("\n")], { encoding: "utf8" });
  const zero = "power: a complex zero to a power with a negative real part, or to an imaginary power, is not supported in Sagebrush: MATLAB does not document its value (its modulus is infinite or undefined and its direction undefined).";
  const sign = "power: a complex power past the floating-point range with a part that cannot be computed accurately (its sign or its digits) is not supported in Sagebrush.";
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()).filter((s: string) => s !== ""), [
    "Inf -Inf", "Inf Inf", "Inf -Inf", "Inf Inf",
    "Inf -Inf", "Inf -Inf", "0 Inf", "0 -Inf",
    "Inf 0", "-Inf Inf", "0 -Inf",
    "Inf Inf", "-Inf -Inf",
    "-11 -2", "0 0", "0 0", "Inf 0", "1",
    // (2e300 1e-10, and 2e300 times the smallest double, 4.94066e-324)
    zero, zero, zero, zero, zero, zero, zero, "Inf 2e+290", "Inf 9.88131e-24", "Inf -9.88131e-24", sign, sign]);
});

test("complex .^ recomputes at most _RESCUE_MAX out-of-range elements, counted before their indices are made: past it refused in words", () => {
  const { execFileSync } = require("node:child_process");
  // (the cap lowered to 3, and the per-element helpers made to fail, so that a refusal shows
  // they were never entered; then a 3-element array, under the cap, with the real helpers)
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "-c", [
    "import numpy as np, _matlab as m, _matlab_cpow as c",
    "print(c._RESCUE_MAX)",
    "c._RESCUE_MAX = 3",
    "real_int, real_polar = c._int_power, c._polar_power",
    "def entered(*a):",
    "    raise AssertionError('entered')",
    "c._int_power = c._polar_power = entered",
    "try:",
    "    m.power(m._unmat(np.full((1, 4), 3e5 - 2e-4j)), 98.0)",
    "except m.MatlabError as e:",
    "    print(e)",
    "c._int_power, c._polar_power = real_int, real_polar",
    "r = m._farr(m.power(m._unmat(np.full((1, 3), 3e5 - 2e-4j)), 98.0)).reshape(-1)",
    "print([(float(z.real), float(z.imag)) for z in r])",
  ].join("\n")], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), ["100000",
    "power with 4 complex results past the floating-point range is not supported in Sagebrush (at most 3 are recomputed): too much work.",
    "[(inf, -inf), (inf, -inf), (inf, -inf)]"]);
});


test("empty mean median std and var retain NaN with missing-value flags (MCF-11)", () => {
  const { execFileSync } = require("node:child_process");
  // Real MATLAB R2026b Update 1: a review evidence folder.
  // SHA256 c3b4b49ad0e9cd05239f1c6cf1c2e59a781ca267fddafb101a9d2f182e47a2ff.
  const expressions = [
    "mean([],'omitnan')", "median([],'omitnan')", "std([],'omitnan')", "var([],'omitnan')",
    "mean([],'includenan')", "median([],'includenan')", "std([],'includenan')", "var([],'includenan')",
  ];
  const code = expressions.map((s) => `y=${s}; disp(mat2str(size(y))); disp(class(y)); disp(mat2str(y,17));`).join("\n")
    + "\ndisp(sum([])); disp(prod([]));";
  const lines = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8", timeout: 10000 }).trim().split("\n").map((s: string) => s.trim());
  assert.deepEqual(lines, [...expressions.flatMap(() => ["[1 1]", "double", "NaN"]), "0", "1"]);
});

test("median and movmedian preserve infinite middle values without finite overflow (MCF-09)", () => {
  const { execFileSync } = require("node:child_process");
  // Real MATLAB R2026b Update 1: a review evidence folder.
  // SHA256 33232a341ba37a60ae62e7950c1200e0189c31d5c488998656a45a9447fd7030.
  const expressions = [
    "median([Inf Inf])", "median([-Inf 1])", "median([-Inf -Inf])",
    "median([-Inf Inf])", "median([1 Inf])", "median([Inf Inf NaN],'omitnan')",
    "median([-Inf 1 NaN],'omitnan')", "median([1e308 1e308])",
    "median([-1e308 1e308])", "median(single([Inf Inf]))", "movmedian([-Inf 1],2)",
  ];
  const code = expressions.map((s) => `y=${s}; disp(mat2str(size(y))); disp(class(y)); disp(mat2str(y,17));`).join("\n");
  const lines = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8", timeout: 10000 }).trim().split("\n").map((s: string) => s.trim());
  assert.deepEqual(lines, [
    "[1 1]", "double", "Inf", "[1 1]", "double", "-Inf", "[1 1]", "double", "-Inf",
    "[1 1]", "double", "NaN", "[1 1]", "double", "Inf", "[1 1]", "double", "Inf",
    "[1 1]", "double", "-Inf", "[1 1]", "double", "1e+308", "[1 1]", "double", "0",
    "[1 1]", "single", "Inf", "[1 2]", "double", "[-Inf -Inf]",
  ]);
});


test("nthroot preserves zero roots, infinities and single class (MCF-13)", () => {
  const { execFileSync } = require("node:child_process");
  // Real MATLAB R2026b Update 1: a review evidence folder,
  // SHA256 9c5b8c0c9932b9c3720bc70c44a48d69132ed33b6e131c17b2e691c5a790e094. K1-K6.
  const calls = ["nthroot(0,-1)", "nthroot([0 0 0],[-1 -2 2])", "nthroot([-8 8],3)",
    "nthroot(0,0)", "nthroot(single(0),single(-1))"];
  const code = calls.map((s) => `y=${s}; disp([mat2str(size(y)) '|' class(y) '|' mat2str(y,17)]);`).join("\n") +
    "\ntry, nthroot(-8,2); catch e, disp(e.identifier); disp(e.message); end";
  const out = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8", timeout: 10000 });
  assert.deepEqual(out.trim().split("\n").map((s: string) => s.trim()), [
    "[1 1]|double|Inf", "[1 3]|double|[Inf Inf 0]", "[1 2]|double|[-2 2]",
    "[1 1]|double|0", "[1 1]|single|Inf", "MATLAB:nthroot:NegXNotOddIntegerN",
    "If X is negative, N must be an odd integer.",
  ]);
});

test("str2num preserves character-array rows (MCF-30)", () => {
  const { execFileSync } = require("node:child_process");
  // MATLAB R2026b Update 1, frozen in a review evidence folder:
  // SHA256 f3eee5c037f55905b2a6374da7d752da7e428afcf8abb461af6a4eb2669d22c0.
  // Pin dimensions as well as values: flattening used to turn case 1 into 1234.
  // Extra bracket cases: MATLAB differs from Octave; a review evidence folder,
  // SHA256 c5b40ef5bd08fe2532d2bb98962d26398157a6519f10a1cedef5ff888a99e701.
  const inputs = ["['12';'34']", "['1 2';'3 4']", "['1 ';' 2']", "['[1 2';'3 4]']", "['1 2';'3  ']",
    "['[1 2]';'[3 4]']", "'[1 2;3 4]'", "['[1 2]';'[3  ]']"];
  const code = inputs.map((s) => `[X,ok]=str2num(${s}); disp(mat2str(size(X))); disp(class(X)); disp(mat2str(X)); disp(class(ok)); disp(mat2str(ok));`).join("\n");
  const lines = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8", timeout: 10000 }).trim().split("\n").map((s: string) => s.trim());
  assert.deepEqual(lines, [
    "[2 1]", "double", "[12;34]", "logical", "true",
    "[2 2]", "double", "[1 2;3 4]", "logical", "true",
    "[2 1]", "double", "[1;2]", "logical", "true",
    "[2 2]", "double", "[1 2;3 4]", "logical", "true",
    "[0 0]", "double", "[]", "logical", "false",
    "[0 0]", "double", "[]", "logical", "false",
    "[2 2]", "double", "[1 2;3 4]", "logical", "true",
    "[0 0]", "double", "[]", "logical", "false",
  ]);
});

test("str2num evaluates [text] as MATLAB does, in a workspace of its own: [] and false where that errors", () => {
  const { execFileSync } = require("node:child_process");
  // MATLAB R2026b Update 1, frozen in a review evidence folder (results.md, rows 7-15; SHA256SUMS sha256
  // d1c4de9f74f1403763c4149cb0d213b480c3e1a80f68f2b97aeac3520f92527e): unknown names and syntax errors give
  // [] and false, expressions evaluate, and the caller's variable xv is not seen
  const pinned = ["'hello world'", "'abc'", "'pi*2'", "'sin(1)'", "'1+'", "'[1 2] hello'", "'2*xq_undefined'", "'xv'"];
  // (and, Sagebrush's own: a matrix and an expression; a dimension mismatch, an error, [] and false; a char
  // result; text that would run statements of its own is refused, never run; a MATLAB function Sagebrush lacks
  // (catalog/matlab/absent.json) is refused with its alternative, not given as [])
  const local = ["'[1 2; 3 4]'", "'2+3'", "'[1 2; 3]'", "'''abc'''", "'1]; disp(99); [2'", "'assignin(1, 2, 3)'"];
  const code = ["xv = 5;"].concat([...pinned, ...local].map((s) =>
    `try, [X,ok]=str2num(${s}); disp([mat2str(size(X)) ' ' class(X) ' ' mat2str(X, 17) ' ' mat2str(ok)]); catch e, disp(['refused: ' e.message]); end`)).join("\n");
  const lines = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8", timeout: 20000 }).trim().split("\n").map((s: string) => s.trim());
  assert.deepEqual(lines, [
    "[0 0] double [] false", "[0 0] double [] false",
    "[1 1] double 6.2831853071795862 true", "[1 1] double 0.8414709848078965 true",
    "[0 0] double [] false", "[0 0] double [] false", "[0 0] double [] false",
    "[0 0] double [] false",
    "[2 2] double [1 2;3 4] true", "[1 1] double 5 true", "[0 0] double [] false", "[1 3] char 'abc' true",
    "refused: str2num of '1]; disp(99); [2' is not supported in Sagebrush: only one expression is evaluated.",
    "refused: Unrecognized function or variable 'assignin'. assignin is not in Sagebrush; instead: Return the value as an output, or keep named values in a struct.",
  ]);
});

test("histc counts along the requested dimension (MCF-32)", () => {
  const { execFileSync } = require("node:child_process");
  // Real MATLAB R2026b Update 1, frozen in a review evidence folder:
  // SHA256 aed0a2b033a35fe955410f4f89f944091af6e7888d0ea4fab44ff456b2f05422.
  const calls = ["[0 1;2 3],[0 1 2],2", "0,[0 1],1", "[0 1;2 3],[0 1],2", "[0 1;2 3],[0 1 2],1", "[0 1;2 3],[0 1 2]"];
  // Vector/default/singleton-axis controls: a review evidence folder,
  // SHA256 c5b40ef5bd08fe2532d2bb98962d26398157a6519f10a1cedef5ff888a99e701.
  calls.push("[0 1 2],[0 1 2]", "[0;1;2],[0 1 2]", "0,[0 1]");
  // Empty axes differ from Octave: frozen in a review evidence folder,
  // SHA256 71d71687659ad5b07e16cad8101c3c026963d1447a8e05be2527542962167f4d.
  calls.push("[],[0 1]", "zeros(0,3),[0 1]", "zeros(1,0),[0 1]");
  const code = calls.map((s) => `[n,b]=histc(${s}); disp(mat2str(size(n))); disp(mat2str(n)); disp(mat2str(size(b))); disp(mat2str(b));`).join("\n") +
    "\n[n,b]=histc([0 1;2 3],[0 1],3); disp(mat2str(size(n))); disp(mat2str(n(:,:,1))); disp(mat2str(n(:,:,2))); disp(mat2str(size(b))); disp(mat2str(b));";
  const lines = execFileSync(process.execPath, [require("node:path").join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
    { encoding: "utf8", timeout: 10000 }).trim().split("\n").map((s: string) => s.trim());
  assert.deepEqual(lines, [
    "[2 3]", "[1 1 0;0 0 1]", "[2 2]", "[1 2;3 0]",
    "[2 1]", "[1;0]", "[1 1]", "1",
    "[2 2]", "[1 1;0 0]", "[2 2]", "[1 2;0 0]",
    "[3 2]", "[1 0;0 1;1 0]", "[2 2]", "[1 2;3 0]",
    "[3 2]", "[1 0;0 1;1 0]", "[2 2]", "[1 2;3 0]",
    "[1 3]", "[1 1 1]", "[1 3]", "[1 2 3]",
    "[3 1]", "[1;1;1]", "[3 1]", "[1;2;3]",
    "[1 2]", "[1 0]", "[1 1]", "1",
    "[2 0]", "zeros(2,0)", "[0 0]", "[]",
    "[2 3]", "[0 0 0;0 0 0]", "[0 3]", "zeros(0,3)",
    "[1 2]", "[0 0]", "[1 0]", "zeros(1,0)",
    "[2 2 2]", "[1 0;0 0]", "[0 1;0 0]", "[2 2]", "[1 2;0 0]",
  ]);
});

// (MathWorks: "axis equal" uses the same length for the data units along each
// axis, and the axes keeps filling its allotted space: the box stays as it is
// and the limits widen to its shape; Octave agrees in direction. Sagebrush
// draws MATLAB's axes through pyplot, whose own set_aspect('equal') shrinks the
// box, as matplotlib's adjustable='box' does: MATLAB's must not)
test("axis equal in 2-D keeps the axes box and widens the limits to its shape (MATLAB's documented behaviour)", async () => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, readFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "sb-axeq-"));
  try {
    const f = join(dir, "eq.m");
    writeFileSync(f, "plot([0 1], [0 1]);\nsaveas(gcf, 'plain.svg');\naxis equal\nsaveas(gcf, 'equal.svg');\n");
    spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", f], { cwd: dir, encoding: "utf8" });
    const panel = (name: string) => {
      const m = /data-xr="([^ ]+) ([^"]+)" data-yr="([^ ]+) ([^"]+)" data-box="([^"]+)"/.exec(readFileSync(join(dir, name), "utf8"));
      assert.ok(m, name);
      return { x: [Number(m![1]), Number(m![2])], y: [Number(m![3]), Number(m![4])], box: m![5] };
    };
    const plain = panel("plain.svg"), equal = panel("equal.svg");
    assert.equal(equal.box, plain.box);
    assert.ok(equal.x[0] < 0 && equal.x[1] > 1, `x widened: ${equal.x}`);
    assert.deepEqual(equal.y, [0, 1]);
    // (equal data units: the x span over the box width is the y span over its
    // height, to the box's rounding)
    const [, , bw, bh] = equal.box.split(" ").map(Number);
    const ux = (equal.x[1] - equal.x[0]) / bw, uy = (equal.y[1] - equal.y[0]) / bh;
    assert.ok(Math.abs(ux / uy - 1) < 1e-3, `units per pixel: ${ux} ${uy}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (MathWorks: imagesc(x,y,C) places C's pixel centres at x(1)..x(end) and
// y(1)..y(end), so the image reaches half a pixel past them; axis image "use[s]
// the same length for the data units along each axis and fit[s] the axes box
// tightly around the data": XLim [x(1)-dx/2 x(end)+dx/2], YLim alike, and the
// plot box, not the limits, takes the image's shape. #15800: the limits were
// left at [0 1] and widened to the box, the image drawn from -0.85 to 1.85)
test("imagesc(x,y,C); axis image: the limits are the image's pixel edges, for a wide and a tall grid, axis xy and ij (#15800)", async () => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, readFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "sb-axim-"));
  // (the issue's grid, 429 by 600, and a tall one, 121 by 50)
  const grids = [{ x: [-2.5, 1.0, 600], y: [-1.25, 1.25, 429] }, { x: [0, 1, 50], y: [-3, 3, 121] }];
  try {
    const lines: string[] = [];
    grids.forEach((g, i) => {
      lines.push(`x = linspace(${g.x[0]}, ${g.x[1]}, ${g.x[2]}); y = linspace(${g.y[0]}, ${g.y[1]}, ${g.y[2]});`,
        "imagesc(x, y, x + y'); axis image",
        "fprintf('%.15g %.15g %.15g %.15g %s %s\\n', xlim, ylim, get(gca, 'YDir'), get(gca, 'DataAspectRatioMode'));",
        `saveas(gcf, 'ij${i}.svg');`,
        "axis xy",
        "fprintf('%.15g %.15g %.15g %.15g %s\\n', xlim, ylim, get(gca, 'YDir'));",
        `saveas(gcf, 'xy${i}.svg');`,
        "axis ij",
        "fprintf('%.15g %.15g %.15g %.15g %s\\n', xlim, ylim, get(gca, 'YDir'));");
    });
    writeFileSync(join(dir, "im.m"), lines.join("\n") + "\n");
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "im.m"], { cwd: dir, encoding: "utf8" });
    const out = r.stdout.trim().split("\n").filter((s: string) => /^-?[0-9]/.test(s));
    assert.equal(out.length, 6, r.stdout + r.stderr);
    const panel = (name: string) => {
      const m = /data-xr="([^ ]+) ([^"]+)" data-yr="([^ ]+) ([^"]+)" data-box="([^"]+)"/.exec(readFileSync(join(dir, name), "utf8"));
      assert.ok(m, name);
      return { x: [Number(m![1]), Number(m![2])], y: [Number(m![3]), Number(m![4])], box: m![5].split(" ").map(Number) };
    };
    const close = (a: number[], b: number[], what: string) =>
      assert.ok(a.length === b.length && a.every((v, k) => Math.abs(v - b[k]) < 1e-12), `${what}: ${a} vs ${b}`);
    grids.forEach((g, i) => {
      const dx = (g.x[1] - g.x[0]) / (g.x[2] - 1), dy = (g.y[1] - g.y[0]) / (g.y[2] - 1);
      const xl = [g.x[0] - dx / 2, g.x[1] + dx / 2], yl = [g.y[0] - dy / 2, g.y[1] + dy / 2];
      const rows = out.slice(3 * i, 3 * i + 3).map((s: string) => s.split(" "));
      // (imagesc's axes are ij; axis image keeps the direction, axis xy and ij turn only it)
      assert.deepEqual(rows.map((t: string[]) => t[4]), ["reverse", "normal", "reverse"]);
      assert.equal(rows[0][5], "manual");
      for (const t of rows) close(t.slice(0, 4).map(Number), [...xl, ...yl], `grid ${i} limits`);
      // (drawn on exactly those limits, the y axis flipped for ij, with equal data units: the box takes the shape)
      const ij = panel(`ij${i}.svg`), xy = panel(`xy${i}.svg`);
      close(xy.x, xl, `grid ${i} xy drawn x`);
      close(xy.y, yl, `grid ${i} xy drawn y`);
      close(ij.x, xl, `grid ${i} ij drawn x`);
      close(ij.y, [-yl[1], -yl[0]], `grid ${i} ij drawn y`);
      for (const p of [ij, xy]) {
        const ux = (p.x[1] - p.x[0]) / p.box[2], uy = (p.y[1] - p.y[0]) / p.box[3];
        assert.ok(Math.abs(ux / uy - 1) < 1e-2, `grid ${i} units per pixel: ${ux} ${uy}`);
      }
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (axis equal without tight, on the issue's image: the limits stay automatic, the
// image's own extent, and the box keeps its place; the drawing widens one pair of
// limits to the box's shape, the image whole inside it, as for any axis equal)
test("imagesc(x,y,C); axis equal: the whole image drawn, its automatic limits widened to the box (#15800)", async () => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, readFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "sb-axeqim-"));
  try {
    writeFileSync(join(dir, "eq.m"), "x = linspace(-2.5, 1, 600); y = linspace(-1.25, 1.25, 429);\nimagesc(x, y, x + y'); axis xy\n" +
      "saveas(gcf, 'plain.svg');\naxis equal\nfprintf('%s %s\\n', get(gca, 'XLimMode'), get(gca, 'YLimMode'));\nsaveas(gcf, 'equal.svg');\n");
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "eq.m"], { cwd: dir, encoding: "utf8" });
    assert.ok(r.stdout.includes("auto auto"), r.stdout + r.stderr);
    const panel = (name: string) => {
      const m = /data-xr="([^ ]+) ([^"]+)" data-yr="([^ ]+) ([^"]+)" data-box="([^"]+)"/.exec(readFileSync(join(dir, name), "utf8"));
      assert.ok(m, name);
      return { x: [Number(m![1]), Number(m![2])], y: [Number(m![3]), Number(m![4])], box: m![5].split(" ").map(Number) };
    };
    const plain = panel("plain.svg"), equal = panel("equal.svg");
    assert.deepEqual(equal.box, plain.box);
    const dx = 3.5 / 599, dy = 2.5 / 428;
    // (the image's extent inside the drawn limits, on both axes)
    assert.ok(equal.x[0] <= -2.5 - dx / 2 + 1e-12 && equal.x[1] >= 1 + dx / 2 - 1e-12, `x: ${equal.x}`);
    assert.ok(equal.y[0] <= -1.25 - dy / 2 + 1e-12 && equal.y[1] >= 1.25 + dy / 2 - 1e-12, `y: ${equal.y}`);
    const ux = (equal.x[1] - equal.x[0]) / equal.box[2], uy = (equal.y[1] - equal.y[0]) / equal.box[3];
    assert.ok(Math.abs(ux / uy - 1) < 1e-3, `units per pixel: ${ux} ${uy}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (MathWorks: axis tight and axis image leave the limits automatic with the
// limit method 'tight' (XLimitMethod), so they follow data changed or added
// later; axis auto restores the default 'tickaligned' method; axis square is a
// square plot box with the data units free; with the limits and DataAspectRatio
// both given (axis equal after xlim/ylim, or axis image's tight limits) the plot
// box adjusts and the limits are kept. imagesc's XData/YData are the first and
// last pixel centres, descending ones turning the image, a scalar the first
// centre with the pixels 1 apart; under axis xy row 1 is at the bottom. #15800)
test("axis image and axis tight: automatic tight limits that follow the data; axis square; image edges and orientation (#15800)", async () => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, readFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "sb-axtight-"));
  try {
    const code = [
      "h=imagesc([0 1],[0 1],[1 2;3 4]); axis image; set(h,'YData',[10 11]); disp(mat2str(ylim)); disp([get(gca,'XLimMode') ' ' get(gca,'YLimMode') ' ' get(gca,'YLimitMethod')]); saveas(gcf,'ydata.svg');",
      "figure; imagesc(1:10,1:5,rand(5,10)); axis image; hold on; plot([0 20],[0 10]); disp(mat2str(axis)); disp([get(gca,'XLimMode') ' ' get(gca,'YLimMode')]); saveas(gcf,'hold.svg');",
      "figure; plot([0 4],[0 1]); axis tight; hold on; plot([4 8],[1 2]); disp(mat2str(axis));",
      "figure; plot([0 4.3],[0 1.1]); axis tight; disp(mat2str(axis)); axis auto; disp(mat2str(axis)); disp(get(gca,'XLimitMethod'));",
      "figure; plot([0 4.3],[0 1.1]); axis image; axis auto; disp(mat2str(axis)); disp(get(gca,'YLimitMethod'));",
      "figure; plot(1:10,(1:10)/10); xlim([0 10]); ylim([0 1]); axis square; disp(mat2str(axis)); disp(get(gca,'DataAspectRatioMode')); saveas(gcf,'square.svg');",
      "figure; plot(1:10,(1:10)/10); xlim([0 10]); ylim([0 1]); axis equal; disp(mat2str(axis)); saveas(gcf,'eqset.svg');",
      "figure; plot([0 1],[0 1]); saveas(gcf,'plain.svg'); axis equal; saveas(gcf,'eqauto.svg');",
      "C=[1 2 3;4 5 6;7 8 9]; figure; imagesc([14 10],[26 20],C); axis image; disp(mat2str(axis)); saveas(gcf,'desc.svg');",
      "figure; imagesc(10,20,C); axis image; disp(mat2str(axis)); saveas(gcf,'scalar.svg');",
      "figure; imagesc([0 1],[0 1],[0 0;1 1]); colormap(gray(2)); axis image; saveas(gcf,'ij.svg'); axis xy; saveas(gcf,'xy.svg');",
    ].join("\n");
    writeFileSync(join(dir, "t.m"), code + "\n");
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "t.m"], { cwd: dir, encoding: "utf8" });
    const out = r.stdout.split("\n").map((s: string) => s.trim()).filter((s: string) => s && !/^(Saved|\(figures|Figure|Plot)/.test(s));
    assert.deepEqual(out, [
      "[9.5 11.5]", "auto auto tight",
      "[0 20 0 10]", "auto auto",
      "[0 8 0 2]",
      "[0 4.3 0 1.1]", "[0 5 0 1.2]", "tickaligned",
      "[0 5 0 1.2]", "tickaligned",
      "[0 10 0 1]", "auto",
      "[0 10 0 1]",
      "[9 15 18.5 27.5]",
      "[9.5 12.5 19.5 22.5]",
    ], r.stdout + r.stderr);
    const svg = (name: string) => {
      const t = readFileSync(join(dir, name), "utf8");
      const m = /data-xr="([^ ]+) ([^"]+)" data-yr="([^ ]+) ([^"]+)" data-box="([^"]+)"/.exec(t);
      assert.ok(m, name);
      const im = /<image [^>]*?x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"[^>]*?(?:transform="matrix\(([-0-9]+) 0 0 ([-0-9]+)[^"]*")?\/>/.exec(t);
      return { x: [Number(m![1]), Number(m![2])], y: [Number(m![3]), Number(m![4])], box: m![5].split(" ").map(Number),
        image: im ? { rect: im.slice(1, 5).map(Number), flip: [Number(im[5] ?? 1), Number(im[6] ?? 1)] } : null };
    };
    const near = (a: number[], b: number[], tol: number, what: string) =>
      assert.ok(a.length === b.length && a.every((v, k) => Math.abs(v - b[k]) <= tol), `${what}: ${a} vs ${b}`);
    // (the updated image drawn, over the whole panel: its limits followed the YData)
    const yd = svg("ydata.svg");
    near(yd.y, [-11.5, -9.5], 1e-9, "YData updated: drawn y (ij)");
    near(yd.image!.rect, yd.box, 0.02, "YData updated: image covers the panel");
    // (the line added after axis image inside the drawn limits, the image a part of the panel)
    const hd = svg("hold.svg");
    near(hd.x, [0, 20], 1e-9, "hold on: drawn x");
    assert.ok(hd.image!.rect[2] < hd.box[2], "hold on: the image narrower than the panel");
    // (axis square: a square box, the limits as set; axis equal with both limits set: the limits kept, the box their
    // shape; axis equal with automatic limits: the box kept, x widened)
    const sq = svg("square.svg");
    near(sq.x, [0, 10], 1e-9, "square x");
    near(sq.y, [0, 1], 1e-9, "square y");
    assert.ok(Math.abs(sq.box[2] - sq.box[3]) < 0.02, `square box: ${sq.box}`);
    const es = svg("eqset.svg");
    near(es.x, [0, 10], 1e-9, "equal, limits set: x");
    near(es.y, [0, 1], 1e-9, "equal, limits set: y");
    assert.ok(Math.abs(es.box[2] / es.box[3] - 10) < 0.01, `equal, limits set: box ${es.box}`);
    const pl = svg("plain.svg"), ea = svg("eqauto.svg");
    near(ea.box, pl.box, 1e-9, "equal, automatic limits: box kept");
    assert.ok(ea.x[0] < 0 && ea.x[1] > 1, `equal, automatic limits: x widened ${ea.x}`);
    near(ea.y, [0, 1], 1e-9, "equal, automatic limits: y");
    // (descending XData and YData: the image over the whole panel, turned both ways (C(1,1) at x 14, y 26, the
    // bottom right under ij); a scalar: three pixels from 10 and from 20, drawn)
    const de = svg("desc.svg");
    near(de.image!.rect, de.box, 0.02, "descending: image covers the panel");
    assert.deepEqual(de.image!.flip, [-1, -1]);
    const sc = svg("scalar.svg");
    near(sc.image!.rect, sc.box, 0.02, "scalar: image covers the panel");
    assert.ok(sc.image!.rect[2] > 0 && sc.image!.rect[3] > 0);
    // (axis ij: row 1 at the top, the picture as it is; axis xy: row 1 at the bottom, the picture turned)
    assert.deepEqual(svg("ij.svg").image!.flip, [1, 1]);
    assert.deepEqual(svg("xy.svg").image!.flip, [1, -1]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (MathWorks: axis manual, and xlim/ylim manual or XLimMode 'manual', freeze
// the limits at their current values, the tight ones after axis tight or axis
// image (axis tight manual is the documented way to keep them as data is
// added); a replacing plot (hold off) resets the axes, the plot box's aspect
// ratio among them. #15800 review)
test("axis tight manual, xlim/ylim manual after axis tight or image freeze the shown limits; a new plot resets axis square (#15800)", async () => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, readFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "sb-axman-"));
  try {
    const modes = "disp([get(gca,'XLimMode') ' ' get(gca,'YLimMode')]);";
    const code = [
      `plot([0 4],[0 1]); axis tight manual; hold on; plot([4 8],[1 2]); disp(mat2str(axis)); ${modes}`,
      `figure; imagesc([1 3],[10 12],[1 2 3;4 5 6]); axis image manual; hold on; plot([1 3],[14 16]); disp(mat2str(axis)); ${modes}`,
      "figure; plot([10 20],[3 7]); axis tight; xlim manual; disp(mat2str(xlim)); saveas(gcf,'xman.svg');",
      "figure; plot([10 20],[3 7]); axis tight; set(gca,'XLimMode','manual'); disp(mat2str(xlim));",
      "figure; plot([10 20],[3 7]); axis tight; xlim('manual'); hold on; plot([0 30],[0 9]); disp(mat2str(axis));",
      "figure; imagesc([1 3],[10 12],[1 2 3;4 5 6]); axis image; ylim manual; disp(mat2str(ylim)); saveas(gcf,'yman.svg');",
      "figure; plot(1:10); saveas(gcf,'plain.svg');",
      "figure; plot(1:3); axis square; plot(1:10); disp(get(gca,'PlotBoxAspectRatioMode')); saveas(gcf,'after.svg');",
      // (the review's own inputs)
      `figure; plot([2 6],[3 5]); axis tight manual; hold on; plot([6 9],[5 8]); disp(mat2str(axis)); ${modes}`,
      "figure; plot([2 6],[3 5]); axis tight; xlim manual; disp(mat2str(axis)); saveas(gcf,'line.svg');",
      "figure('Position',[50 50 600 400]); axes('Position',[.1 .1 .8 .8]); plot(1:4); saveas(gcf,'pos0.svg'); axis square; plot(1:4); disp(get(gca,'PlotBoxAspectRatioMode')); saveas(gcf,'pos.svg');",
      "figure; plot([0 4],[0 1]); axis tight; disp(get(gca,'ZLimitMethod')); axis image; disp(get(gca,'ZLimitMethod'));",
      // (axis auto: all three axes automatic and tick-aligned again, z included)
      "figure; plot3([1 2],[1 2],[1 2]); axis tight manual; hold on; plot3([2 3],[2 3],[2 8]); axis auto; disp(mat2str(zlim));",
      "figure; plot3([0 1],[0 1],[0 1]); axis tight manual; axis auto; disp([get(gca,'ZLimMode') ' ' get(gca,'ZLimitMethod')]);",
      "figure; plot3([0 1],[0 1],[0 1]); axis manual; axis auto; disp([get(gca,'XLimMode') ' ' get(gca,'YLimMode') ' ' get(gca,'ZLimMode')]);",
      "figure; plot([0 4],[0 1]); axis tight; axis auto; disp(get(gca,'ZLimitMethod'));",
    ].join("\n");
    writeFileSync(join(dir, "t.m"), code + "\n");
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "t.m"], { cwd: dir, encoding: "utf8" });
    const out = r.stdout.split("\n").map((s: string) => s.trim()).filter((s: string) => s && !/^(Saved|\(figures|Figure|Plot)/.test(s));
    assert.deepEqual(out, [
      "[0 4 0 1]", "manual manual",
      "[0.5 3.5 9 13]", "manual manual",
      "[10 20]",
      "[10 20]",
      "[10 20 0 9]",
      "[9 13]",
      "auto",
      "[2 6 3 5]", "manual manual",
      "[2 6 3 5]",
      "auto",
      "tight", "tight",
      "[0 8]",
      "auto tickaligned",
      "auto auto auto",
      "tickaligned",
    ], r.stdout + r.stderr);
    const svg = (name: string) => {
      const t = readFileSync(join(dir, name), "utf8");
      const m = /data-xr="([^ ]+) ([^"]+)" data-yr="([^ ]+) ([^"]+)" data-box="([^"]+)"/.exec(t);
      assert.ok(m, name);
      const im = /<image [^>]*?x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/.exec(t);
      return { x: [Number(m![1]), Number(m![2])], y: [Number(m![3]), Number(m![4])], box: m![5].split(" ").map(Number),
        image: im ? im.slice(1, 5).map(Number) : null };
    };
    // (frozen at the line's own range, the line drawn; the image's frozen limits drawn, the image over the panel)
    const xm = svg("xman.svg");
    assert.deepEqual(xm.x, [10, 20]);
    const ym = svg("yman.svg");
    assert.deepEqual(ym.y, [-13, -9]);
    assert.ok(ym.image && ym.image.every((v, k) => Math.abs(v - ym.box[k]) <= 0.02), `image ${ym.image} box ${ym.box}`);
    // (the frozen limits the line's own, the line drawn inside them)
    const ln = readFileSync(join(dir, "line.svg"), "utf8");
    assert.deepEqual(svg("line.svg").x, [2, 6]);
    assert.deepEqual(svg("line.svg").y, [3, 5]);
    assert.ok(/<polyline|<path/.test(ln), "line drawn");
    // (the 600x400 figure's 0.8 by 0.8 axes: the replacing plot's box as before axis square, 480 by 320 wide, not square)
    const p0 = svg("pos0.svg"), p1 = svg("pos.svg");
    assert.deepEqual(p1.box, p0.box);
    assert.ok(Math.abs(p1.box[2] / p1.box[3] - 1.5) < 0.01, `box ${p1.box}`);
    // (the replacing plot's box the ordinary one, not axis square's)
    assert.deepEqual(svg("after.svg").box, svg("plain.svg").box);
    assert.ok(Math.abs(svg("after.svg").box[2] - svg("after.svg").box[3]) > 50);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("x = save, x = clear and x = clearvars refuse before they run: no matlab.mat is written and no variable is cleared", () => {
  const { execFileSync } = require("node:child_process");
  const { mkdtempSync, readdirSync, rmSync } = require("node:fs");
  const { join } = require("node:path");
  // MathWorks documents no output arguments for save, clear and clearvars, so the
  // call fails with "Too many output arguments." before it does anything. Its
  // identifier for save and clear, MATLAB:maxlhs, is inferred (they are built-ins)
  // from two sources about other calls: an answer on MATLAB Answers 603655 catches
  // MATLAB:maxlhs for this message from an out-of-process MEX host's feval, and
  // Ohio State's MATLAB course page lists it for y = disp('message'). clearvars'
  // identifier has no source: only its message is pinned.
  const dir = mkdtempSync(join(require("node:os").tmpdir(), "sb-save-"));
  try {
    const both = "catch err, disp([err.message ' | ' err.identifier]), end";
    const code = ["y = 5;",
      `try, x = save; ${both}`,
      `try, x = save('a.mat', 'y'); ${both}`,
      `try, x = clear; ${both}`,
      "try, x = clearvars('y'); catch err, disp(err.message), end",
      "disp(exist('y'))"].join("\n");
    const lines = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code],
      { encoding: "utf8", cwd: dir, timeout: 10000 }).trim().split("\n").map((s: string) => s.trim());
    const maxlhs = "Too many output arguments. | MATLAB:maxlhs";
    assert.deepEqual(lines, [maxlhs, maxlhs, maxlhs, "Too many output arguments.", "1"]);
    assert.deepEqual(readdirSync(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("assert(observed, expected[, tol]), Octave's form, which MATLAB lacks: compared as Octave 11.1 compares, its error table as Octave prints it", () => {
  const { execFileSync } = require("node:child_process");
  const cli = require("node:path").join(__dirname, "..", "src", "cli.js");
  // (each case's message as octave-cli 11.1 printed it; Octave's header quotes the call's own text, which Sagebrush gives
  // as its generic "cond,expected,tol")
  const oracle: [string, string][] = [
    [
      "assert([1 2 3 4], [0 2 0 4])",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n    (1)           1            0         Abs err 1 exceeds tol 0 by 1\n    (3)           3            0         Abs err 3 exceeds tol 0 by 3"
    ],
    [
      "assert(1/3, 0.3, 0.01)",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     ()        0.33333        0.3        Abs err 0.033333 exceeds tol 0.01 by 0.02"
    ],
    [
      "assert(1, 1.2, -0.1)",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     ()           1           1.2        Rel err 0.16667 exceeds tol 0.1 by 0.07"
    ],
    [
      "assert(1, 0, -0.1)",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     ()           1            0         Abs err 1 exceeds tol 0.1 by 0.9"
    ],
    [
      "assert([1 2 3], [1 2])",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     .          O(1x3)       E(1x2)      Dimensions don't match"
    ],
    [
      "assert('ab', 'abc')",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     []          'ab'        'abc'       Strings don't match"
    ],
    [
      "assert(int8(1), 1)",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     ()           O            E         Class int8 != double"
    ],
    [
      "assert([NaN 1 2 Inf], [1 1 3 5])",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n    (1)          NaN           1         'NaN' mismatch\n    (4)          Inf           5         'Inf' mismatch\n    (3)           2            3         Abs err 1 exceeds tol 0 by 1"
    ],
    [
      "assert([1 2; 3 4], [1 2; 3 5])",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n   (2,2)          4            5         Abs err 1 exceeds tol 0 by 1"
    ],
    [
      "assert(ones(2,1,2), zeros(2,1,2))",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n  (1,1,1)         1            0         Abs err 1 exceeds tol 0 by 1\n  (2,1,1)         1            0         Abs err 1 exceeds tol 0 by 1\n  (1,1,2)         1            0         Abs err 1 exceeds tol 0 by 1\n  (2,1,2)         1            0         Abs err 1 exceeds tol 0 by 1"
    ],
    [
      "assert({1, 'a'}, {1, 'b'})",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     []          'a'          'b'        Strings don't match"
    ],
    [
      "assert(struct('a', 1), struct('b', 1))",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     .            O            E         Structure fieldname mismatch"
    ],
    [
      "assert(uint8(3), uint8(4))",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     ()           3            4         Abs err 0 exceeds tol 0 by 0"
    ],
    [
      "assert(1+1i, 2+1i)",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     ()          1+1i         2+1i       Abs err 1 exceeds tol 0 by 1"
    ],
    [
      "assert(-0.000123456, 1)",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     ()      -0.00012346       1         Abs err 1.0001 exceeds tol 0 by 1"
    ],
    [
      "assert(complex(NaN,1),complex(NaN,2))",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     ()         NaN+1i       NaN+2i      Abs err 1 exceeds tol 0 by 1"
    ],
    [
      "assert(complex(1,NaN),complex(2,NaN),-0.1)",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     ()         1+NaNi       2+NaNi      Rel err 0.5 exceeds tol 0.1 by 0.4"
    ],
    [
      "assert(complex(NaN,1),complex(1,NaN))",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     ()         NaN+1i       1+NaNi      'NaN' mismatch"
    ],
    [
      "assert(complex(NaN,Inf),complex(NaN,1))",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     ()        NaN+Infi      NaN+1i      'Inf' mismatch"
    ],
    [
      "assert(complex(NaN,1),NaN)",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     ()           O            E         complex != real"
    ],
    [
      "assert(1,complex(1,2))",
      "ASSERT errors for:  assert (cond,expected,tol)\n\n  Location  |  Observed  |  Expected  |  Reason\n     ()           O            E         real != complex"
    ]
  ];
  const code = oracle.map(([c]) => `try, ${c}, disp('PASS'), catch e, disp(e.message), end, disp('@@')`).join("\n");
  const got = execFileSync(process.execPath, [cli, "--matlab", "-c", code], { encoding: "utf8" }).split("@@\n");
  oracle.forEach(([c, want], k) => assert.equal(got[k].replace(/\n$/, ""), want, c));
  // (within tolerance, NaN in the same places, equal text, cells and structs: no error)
  const pass = ["assert(1, 1.05, 0.1)", "assert(100, 105, -0.1)", "assert([1 NaN], [1 NaN])", "assert('abc', 'abc')",
    "assert({1, 'a'}, {1, 'a'})", "assert(struct('a', 1), struct('a', 1))", "assert(1+2i, 1+2.1i, 0.2)", "assert(0, 0, -0.1)",
    "assert(complex(NaN, 1), complex(NaN, 1))", "assert(complex(NaN, NaN), complex(NaN, NaN))", "assert(complex(1, Inf), complex(1, Inf))"];
  const p = execFileSync(process.execPath, [cli, "--matlab", "-c", pass.map((c) => `${c}; disp('ok')`).join("\n")], { encoding: "utf8" });
  assert.equal(p, "ok\n".repeat(pass.length));
  // MATLAB's own forms are kept: a condition with a message (text second argument), and a condition alone
  const m = (c: string) => execFileSync(process.execPath, [cli, "--matlab", "-c", `try, ${c}, disp('PASS'), catch e, disp([e.identifier '|' e.message]), end`], { encoding: "utf8" }).trim();
  assert.equal(m("assert(false)"), "MATLAB:assertion:failed|Assertion failed.");
  assert.equal(m("assert(false, 'id:x', 'msg %s', 'q')"), "id:x|msg q");
  // (where the readings differ, a numeric first argument with a text second is MATLAB's condition and message:
  // Octave would compare 1 with 'a' and fail)
  assert.equal(m("assert(1, 'a')"), "PASS");
  assert.equal(m("assert(1, 1, 0.1, 4)"), "|assert(observed, expected, tol) takes at most three inputs.");
});
