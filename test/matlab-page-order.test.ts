import test from "node:test";
import assert from "node:assert/strict";
import { renameInCell, renameRedefinitions } from "../src/rename";
import { startInterpreter, runCells } from "../src/reactive-session";

// Page-order scoping for MATLAB cells (design/reactive-notebook.md; src/rename-matlab.ts): a name several cells define
// is read from the nearest definition above, as in Python and Sage notebooks, instead of the error "x is defined by
// cell 1, cell 3 and cell 4, so this cell cannot tell which one it reads".
const CLI = __dirname + "/../src/cli.js";
// (the interpreter's worker runs the CLI's own entry, require.main's file: pointed at the CLI, as in reactive-session.test.ts)
require.main!.filename = CLI;
const S = "ʹ";
const ren = (src: string, name: string, o: { from?: "all" | "definition"; before?: string } = {}) => renameInCell(src, name, name + S + "2", { mode: "matlab", ...o });

test("MATLAB page-order scoping: a redefinition and its reads (src/rename-matlab.ts)", () => {
  // (the statement that first stores it reads the previous value; what follows reads the new one)
  assert.equal(ren("x = x + 1;\ndisp(x)", "x", { from: "definition" }), `x${S}2 = x + 1;\ndisp(x${S}2)`);
  assert.equal(ren("disp(x)\nx = 3; y = x", "x", { from: "definition" }), `disp(x)\nx${S}2 = 3; y = x${S}2`);
  assert.equal(ren("[a, x] = size(x);", "x", { from: "definition" }), `[a, x${S}2] = size(x);`);
  // (a right-hand side over several lines is still the statement that binds: its reads are of the previous x, in
  // [ ] and { } (whose newlines separate rows), ( ) and after a continuation; the REACT review of 14073a7a)
  assert.equal(ren("x = [\n x\n]; disp(x)", "x", { from: "definition" }), `x${S}2 = [\n x\n]; disp(x${S}2)`);
  assert.equal(ren("x = {1\n x\n 3};\ndisp(x)", "x", { from: "definition" }), `x${S}2 = {1\n x\n 3};\ndisp(x${S}2)`);
  // (a ; and then a newline inside the brackets)
  assert.equal(ren("x = [1;\n x]", "x", { from: "definition" }), `x${S}2 = [1;\n x]`);
  assert.equal(ren("x = {1;\n x}", "x", { from: "definition" }), `x${S}2 = {1;\n x}`);
  assert.equal(ren("x = max(1, ...\n  x);\ny = x", "x", { from: "definition" }), `x${S}2 = max(1, ...\n  x);\ny = x${S}2`);
  assert.equal(ren("x = sum(\n  x);\ny = x", "x", { from: "definition" }), `x${S}2 = sum(\n  x);\ny = x${S}2`);
  assert.equal(ren("x = x + ...\n  x; z = x", "x", { from: "definition" }), `x${S}2 = x + ...\n  x; z = x${S}2`);
  // (and a row of a matrix that starts a line is not a statement: [a\n x] reads x, it does not store it)
  assert.equal(ren("m = [1\n x];\nx = 2;\nk = x", "x", { from: "definition" }), `m = [1\n x];\nx${S}2 = 2;\nk = x${S}2`);
  // (a reader: every occurrence, but fields, strings, comments and command words)
  assert.equal(ren("s.x = x; disp('x') % x\nhold on\nplot(x(end))", "x"), `s.x = x${S}2; disp('x') % x\nhold on\nplot(x${S}2(end))`);
  // (a name-value argument's name is a label, not the variable: struct(x=3) keeps its field x (audit B1303); its
  // value, and a comparison x == 3, are reads)
  assert.equal(ren("disp(isfield(struct(x=3), 'x')); disp(x)", "x"), `disp(isfield(struct(x=3), 'x')); disp(x${S}2)`);
  assert.equal(ren("y = f(a, x=3, b=x);", "x"), `y = f(a, x=3, b=x${S}2);`);
  assert.equal(ren("y = f(x == 3);", "x"), `y = f(x${S}2 == 3);`);
  // (but a parfor (x = 1:n, m) loop's variable is the variable)
  assert.equal(ren("parfor (x = 1:2, 0)\n  disp(x)\nend", "x", { from: "definition" }), `if exist('x', 'var'), x${S}2 = x; end; parfor (x${S}2 = 1:2, 0)\n  disp(x${S}2)\nend`);
  // (the cell's functions have their own workspace)
  assert.equal(ren("y = x;\nfunction z = g(x)\n  z = x;\nend", "x"), `y = x${S}2;\nfunction z = g(x)\n  z = x;\nend`);
  // (and an arguments block's end closes the block, not the function: its later lines are still its own (audit B1303))
  assert.equal(ren("y = x;\nfunction z = g(x)\narguments\n  x\nend\nz = x;\nend", "x"), `y = x${S}2;\nfunction z = g(x)\narguments\n  x\nend\nz = x;\nend`);
  assert.equal(ren("y = x;\nfunction z = g(x)\n  arguments (Input)\n    x double = 1\n  end\n  arguments (Output)\n    z\n  end\n  z = x;\nend\nfunction h\n  w = x;\nend", "x"),
    `y = x${S}2;\nfunction z = g(x)\n  arguments (Input)\n    x double = 1\n  end\n  arguments (Output)\n    z\n  end\n  z = x;\nend\nfunction h\n  w = x;\nend`);
  // (a variable named arguments is not a block)
  assert.equal(ren("arguments = 1; y = x + arguments;", "x"), `arguments = 1; y = x${S}2 + arguments;`);
});

test("MATLAB page-order scoping: a store that reads the previous value or may not run starts from it", () => {
  // (William's split Mandelbrot cell: M(r, c) = iter fills the M an earlier cell made)
  assert.equal(ren("for r = 1:3\n  M(r) = r;\nend", "M", { from: "definition" }), `if exist('M', 'var'), M${S}2 = M; end; for r = 1:3\n  M${S}2(r) = r;\nend`);
  assert.equal(ren("M(2) = 5;", "M", { from: "definition", before: "M" + S + "3" }), `if exist('M${S}3', 'var'), M${S}2 = M${S}3; end; M${S}2(2) = 5;`);
  assert.equal(ren("if c\n  x = 1;\nend\ndisp(x)", "x", { from: "definition" }), `if exist('x', 'var'), x${S}2 = x; end; if c\n  x${S}2 = 1;\nend\ndisp(x${S}2)`);
  assert.equal(ren("s.a = 1;", "s", { from: "definition" }), `if exist('s', 'var'), s${S}2 = s; end; s${S}2.a = 1;`);
});

test("MATLAB page-order scoping: refused where the workspace is reached by name, or the name isn't the notebook's", () => {
  for (const [src, name] of [
    ["eval('x = 2')", "x"], ["y = 1; clear x", "x"], ["exist('x', 'var')", "x"], ["save f.mat x", "x"],
    ["f = @(x) x + 1", "x"], ["global x\nx = 1", "x"], ["x on", "x"],
    // (a block comment must begin its line: no initialization can go before it)
    ["%{\nnote\n%}\nx(1) = 2", "x"],
    // (the initialization's exist would be the cell's own: a function exist, or a variable (audit B1303))
    ["if false, x = 2; end\nfunction y = exist(varargin)\n  y = false;\nend", "x"], ["if false, x = 2; end\nexist = 1;", "x"],
    ["if false, x = 2; end\n[a, exist] = deal(1, 2);", "x"],
  ] as const) assert.equal(ren(src, name, { from: "definition" }), null, src);
  // (eval of an unrelated string is not refused)
  assert.equal(ren("eval('y = 2'); z = x", "x"), `eval('y = 2'); z = x${S}2`);
  // (nor a string naming it that is another function's argument, a field name, beside an unrelated exist (#5448); but
  // one in a DYNAMIC call's arguments, outside any call, or anywhere in a cell using eval still is)
  assert.equal(ren("fprintf('%d %d %d\\n', exist('z','var'), isfield(struct(x=3), 'x'), x);", "x"), `fprintf('%d %d %d\\n', exist('z','var'), isfield(struct(x=3), 'x'), x${S}2);`);
  // (in parentheses, or beside a field named eval; the Codex review of #7560, 5 and 6)
  assert.equal(ren("fprintf('%d %d %d\\n', exist('z','var'), isfield(struct('x',3), ('x')), x);", "x"), `fprintf('%d %d %d\\n', exist('z','var'), isfield(struct('x',3), ('x')), x${S}2);`);
  assert.equal(ren("s=struct('eval',1,'x',3); fprintf('%d %d %d %d\\n', s.eval, exist('z','var'), isfield(s,'x'), x);", "x"), null);
  assert.equal(ren("s=struct('eval',1); fprintf('%d %d %d %d\\n', s.eval, exist('z','var'), isfield(s,'x'), x);", "x"), `s=struct('eval',1); fprintf('%d %d %d %d\\n', s.eval, exist('z','var'), isfield(s,'x'), x${S}2);`);
  // (a name another function may hand on to exist, clear or save: computed, a field name fieldnames reads back, an
  // element of [ ] after a space; the Codex review of #7560, 1 to 4)
  for (const src of ["exist(strcat('x'), 'var'); y = x", "n = 'x'; exist(n, 'var'); y = x", "eval(s); isfield(t, 'x'); y = x", "c = {'x'}; clear(c{:}); y = x",
    "n=strcat('x'); fprintf('%d %d\\n', exist(n,'var'), x);", "n=strcat('x'); clear(n); try, fprintf('%d\\n', x); catch, fprintf('cleared\\n'); end;",
    "s=struct('x',3); names=fieldnames(s); clear(names{1}); fprintf('%d\\n', x);", "n=strcat('x'); save('review.mat',n); s=load('review.mat'); fprintf('%d %d\\n', s.x, x);",
    "p=''; n=[p ('x')]; clear(n); try, fprintf('%d\\n', x); catch, fprintf('cleared\\n'); end;", "exist('z', 'var'); s = struct('x', 3); y = x"])
    assert.equal(ren(src, "x"), null, src);
  // (nor through a field-only name the notebook makes its own, or fprintf to a file read back; the Codex review of
  // #7560 round 2)
  for (const src of ["strcmp=@(name) name; n=strcmp(('x'));\nfprintf('%d %d\\n', exist(n,'var'), x);", "strcmp(1) = 'x'; n=strcmp(('x')); exist(n, 'var'); y = x",
    "function r = strcmp(n)\n  r = n;\nend\nexist(strcmp('x'), 'var'); y = x",
    "fid=fopen('review-name.txt','w'); suffix='';\nfprintf(fid,'%s',['x' suffix]); fclose(fid);\nn=fileread('review-name.txt');\nfprintf('%d %d\\n', exist(n,'var'), x);"])
    assert.equal(ren(src, "x"), null, src);
  const shadow = [{ id: "a", code: "if false, x=1; end;", defines: true, reads: false }, { id: "s", code: "strcmp=@(name) name;", defines: false, reads: false },
    { id: "b", code: "x=2;", defines: true, reads: false }, { id: "c", code: "n=strcmp('x'); fprintf('%d %d\\n', exist(n,'var'), x);", defines: false, reads: true }];
  assert.equal(renameRedefinitions(shadow, "x", new Set(["x"]), "matlab", S), null);
  // (without the shadow, exist(n, 'var') still names a variable through a computed argument, which master's audit B1378
  // rule refuses whatever computed it: the cell is left to a rename by hand, failing safe)
  assert.equal(renameRedefinitions(shadow.filter((c) => c.id !== "s"), "x", new Set(["x"]), "matlab", S), null);
  const c3 = "fprintf('%d %d %d\\n', exist('z','var'), isfield(struct(x=3), 'x'), x);";
  assert.deepEqual([...renameRedefinitions([{ id: "a", code: "z=1; x=1;", defines: true, reads: false }, { id: "b", code: "x=2;", defines: true, reads: false }, { id: "c", code: c3, defines: false, reads: true }], "x", new Set(["x"]), "matlab", S)!], [["b", `x${S}2=2;`], ["c", c3.replace("), x)", `), x${S}2)`)]]);
  // (nor a variable named exist: the cell assigns it before using it, so it is no lookup by name (audit B1303))
  assert.equal(ren("exist = 7; fprintf('x is %d, exist is %d\\n', x, exist);", "x"), `exist = 7; fprintf('x is %d, exist is %d\\n', x${S}2, exist);`);
  assert.equal(ren("x = 2; exist = 1;", "x", { from: "definition" }), `x${S}2 = 2; exist = 1;`);
  // (but a lookup is still one: called before the assignment, on its own right-hand side, an assignment that may not
  // run, a field s.clearvars, or a function's own variable clearvars (the Codex review of #10359), or in a
  // function after the script assigned it: its workspace has no variable exist (round 2)
  for (const src of [
    "exist('x', 'var'); exist = 7; y = x;", "exist = exist('x', 'var'); fprintf('%d %d\\n', exist, x);",
    "if c, exist = 1; end; disp(exist('x', 'var')); y = x;",
    "s.clearvars = 7; clearvars('x'); y = x;", "s = 1;\nfunction clearvars = f()\nclearvars = 7;\nend\nclearvars('x'); y = x;",
    "exist = 7;\nfprintf('%d %d\\n', f(), x);\nfunction y = f()\nglobal x\nif exist('x', 'var'), y = x; else, y = -1; end\nend",
  ]) assert.equal(ren(src, "x"), null, src);
  // (the cells' renames together, in page order, as the notebook asks for them)
  const cells = [
    { id: "a", code: "x = 1;", defines: true, reads: false },
    { id: "b", code: "x = 2;", defines: true, reads: false },
    { id: "c", code: "disp(x)", defines: false, reads: true },
  ];
  assert.deepEqual([...renameRedefinitions(cells, "x", new Set(["x"]), "matlab", S)!], [["b", `x${S}2 = 2;`], ["c", `disp(x${S}2)`]]);
});

test("MATLAB page-order scoping: William's notebook, its Mandelbrot cell split, runs as a page read from the top", async () => {
  // (several examples in one notebook, each with its own x, y, nx, ny, max_iter; the Mandelbrot cell split in two, so
  // the loop reads the setup cell's names and fills its M: this was the error "x is defined by cell 1, cell 3 and
  // cell 4, so this cell cannot tell which one it reads", for x, y, nx, ny, max_iter, and M's)
  const cells = [
    "x = [12.5, 18.2, 14.1];\ndisp(median(x))\ny = [10, NaN, 20];\ndisp(median(y, 'omitnan'))",
    "nx = 8; ny = 6;\nx = linspace(-1.5, 1.5, nx);\ny = linspace(-1.2, 1.2, ny);\nJ = zeros(ny, nx);\nmax_iter = 30;\nfor r = 1:ny\n  for c = 1:nx\n    J(r, c) = x(c) + y(r);\n  end\nend\ndisp(size(J))",
    "% Mandelbrot Escape-Time Fractal\nnx = 30; ny = 20;\nx = linspace(-2.1, 0.6, nx);\ny = linspace(-1.2, 1.2, ny);\nM = zeros(ny, nx);\nmax_iter = 50;",
    "for r = 1:ny\n    ci = y(r);\n    for c = 1:nx\n        cr = x(c);\n        zr = 0.0; zi = 0.0; iter = 0;\n        while (zr^2 + zi^2) <= 4.0 && iter < max_iter\n            zr_new = zr^2 - zi^2 + cr;\n            zi = 2.0 * zr * zi + ci;\n            zr = zr_new;\n            iter = iter + 1;\n        end\n        M(r, c) = iter;\n    end\nend\ndisp([size(M), max(M(:)), M(10, 1), M(10, 25)])\nx1 = x(1)\nM(1, 1:3)",
  ];
  const interp = await startInterpreter({ mode: "matlab" });
  try {
    const out = new Map<string, string>(), err = new Map<string, string>();
    const r = await runCells(interp, cells.map((code, i) => ({ key: "c" + i, code })), {
      mode: "matlab", seedOf: () => "0".repeat(64), timeoutMs: 60_000,
      onMessage: (k, m) => { if (m.stream === "stdout") out.set(k, (out.get(k) ?? "") + String(m.text ?? "")); if (m.stream === "stderr") err.set(k, (err.get(k) ?? "") + String(m.text ?? "")); },
    });
    assert.deepEqual([[...r.failed], [...r.cancelled]], [[], []], [...err.values()].join("\n"));
    assert.deepEqual(r.errors, new Map());
    assert.equal(out.get("c0"), "   14.1000\n    15\n");
    assert.equal(out.get("c1"), "     6     8\n");
    // (the loop read the Mandelbrot cell's 30 x 20 grid from -2.1, not the Julia cell's 8 x 6 from -1.5; M is shown
    // under its written name; M(10, 1) escapes at once, M(10, 25), c near 0.24 + 0.06i, never)
    assert.equal(out.get("c3"), "    20    30    50     1    50\n\nx1 =\n\n   -2.1000\n\n\nans =\n\n     1     1     1\n\n");
  } finally { await interp.close(); }
});

test("MATLAB page-order scoping: a name-value label is not a spelling of the name, a parfor loop variable is, an arguments block and a variable exist (audit B1303)", async () => {
  const interp = await startInterpreter({ mode: "matlab" });
  try {
    const run = async (cells: string[]) => {
      const out = new Map<string, string>(), err = new Map<string, string>();
      const r = await runCells(interp, cells.map((code, i) => ({ key: "c" + i, code })), {
        mode: "matlab", seedOf: () => "0".repeat(64), timeoutMs: 60_000,
        onMessage: (k, m) => { if (m.stream === "stdout") out.set(k, (out.get(k) ?? "") + String(m.text ?? "")); if (m.stream === "stderr") err.set(k, (err.get(k) ?? "") + String(m.text ?? "")); },
      });
      assert.deepEqual([[...r.failed], [...r.cancelled]], [[], []], [...err.values()].join("\n"));
      assert.deepEqual(r.errors, new Map());
      return out;
    };
    // (x is never read: no rename is kept, and the workspace has x and s, as a plain run of the cells has)
    // (and after a continuation, or a ) in a string or a comment, as the MATLAB lexer reads them (Codex round 2))
    for (const second of ["x=2; s=struct(x=3);", "x=2; s=struct( ...\n  x=3);", "x=2; s=struct(y=')', x=3);", "x=2; % )\ns=struct(x=3);"])
      assert.equal((await run(["x=1;", second, "fprintf('%d %d\\n', s.x, numel(who()));"])).get("c2"), "3 2\n", second);
    const out = await run(["x=5;", "parfor (x=1:2, 0)\n  y = x;\nend", "disp(x)"]);
    assert.equal(out.get("c2"), "     2\n");
    // (a function's arguments block, and a variable named exist, in a cell reading a redefined x (audit B1303))
    assert.equal((await run(["x=1;", "x=2;", "fprintf('%d %d\\n',f(3),x);\nfunction y=f(x)\narguments\n x\nend\ny=x;\nend"])).get("c2"), "3 2\n");
    assert.equal((await run(["x=1;", "x=2;", "exist=7; fprintf('x is %d, exist is %d\\n',x,exist);"])).get("c2"), "x is 2, exist is 7\n");
    // (the initialization's exist is the workspace's: a string 'exist' with isvarname, or an exist nested in a local
    // function, does not shadow it (the Codex review of #10359))
    assert.equal((await run(["x=[1,2];", "x(1)=5; n=isvarname('y'); fprintf('exist %d %d %d\\n',n,x(1),x(2));"])).get("c1"), "exist 1 5 2\n");
    assert.equal((await run(["x=[1,2];", "x(1)=f(5); fprintf('%d %d\\n',x(1),x(2));\nfunction y=f(a)\ny=exist(a);\nfunction z=exist(v)\nz=v+1;\nend\nend"])).get("c1"), "6 2\n");
  } finally { await interp.close(); }
});

test("MATLAB page-order scoping: an anonymous function's parameter is its own, its body kept and the cell renamed; who and whos listing the workspace refuse (audit B1343)", async () => {
  assert.equal(ren("f=@(x)x; y = f(3) + x", "x"), `f=@(x)x; y = f(3) + x${S}2`);
  assert.equal(ren("g = @(a, x) a*x + 1; z = g(2, x)", "x"), `g = @(a, x) a*x + 1; z = g(2, x${S}2)`);
  // (inside { } its body's end is not certain: refused, Codex round 1 on #9253)
  assert.equal(ren("c = {@(x) x, x}", "x"), null);
  for (const src of ["fprintf('%d %d\\n',x,numel(who()));", "disp(x); whos", "w = whos; disp(x)"]) assert.equal(ren(src, "x"), null, src);
  const interp = await startInterpreter({ mode: "matlab" });
  try {
    const out = new Map<string, string>();
    const cells = ["x=1;", "x=2;", "f=@(x)x; fprintf('%d %d\\n',f(3),x);"];
    const r = await runCells(interp, cells.map((code, i) => ({ key: "c" + i, code })), {
      mode: "matlab", seedOf: () => "0".repeat(64), timeoutMs: 60_000,
      onMessage: (k, m) => { if (m.stream === "stdout") out.set(k, (out.get(k) ?? "") + String(m.text ?? "")); },
    });
    assert.deepEqual([[...r.failed], [...r.cancelled]], [[], []]);
    assert.equal(out.get("c2"), "3 2\n");
  } finally { await interp.close(); }
});

test("MATLAB page-order scoping: a dynamic call with a computed argument refuses, clear(q) with q = 'x' (audit B1378)", () => {
  for (const src of ["clear(q); disp(x)", "disp(x); v = exist(nm, 'var')", "y = x + 1; eval(cmd)"]) assert.equal(ren(src, "x"), null, src);
  // (literal arguments that don't name it, and no arguments, still rename)
  assert.equal(ren("clear('y'); disp(x)", "x"), `clear('y'); disp(x${S}2)`);
  assert.equal(ren("lambda=4; f=@(lambda) lambda+2; disp(f(5)+lambda)", "lambda", { from: "definition" }), `lambda${S}2=4; f=@(lambda) lambda+2; disp(f(5)+lambda${S}2)`);
});

test("MATLAB page-order scoping: a later cell listing or reaching the workspace refuses even without the name; fields named who or load don't; an anonymous function inside { } refuses (Codex round 1 on #9253)", () => {
  const cells = (...codes: string[]) => codes.map((code, i) => ({ id: "c" + i, code, defines: /^x\s*=/.test(code), reads: /\bx\b/.test(code) && !/^x\s*=/.test(code) }));
  const rr = (...codes: string[]) => renameRedefinitions(cells(...codes), "x", new Set(["x"]), "matlab", S);
  // (a separate who cell, and a separate computed clear: refused)
  assert.equal(rr("x=11;", "x=22;", "disp(x)", "names=who(); fprintf('%s\\n',names{:});"), null);
  assert.equal(rr("q='x';", "x=11;", "x=22;", "clear(q);", "disp(x)"), null);
  // (but a who cell before the second definition sees only x: renamed as before)
  assert.notEqual(rr("x=11;", "who", "x=22;", "disp(x)"), null);
  // (a struct's fields named who and load are not the functions)
  assert.deepEqual([...rr("x=11;", "x=22;", "s=struct('who',5); fprintf('%d %d\\n',s.who,x);")!.values()].slice(-1), [`s=struct('who',5); fprintf('%d %d\\n',s.who,x${S}2);`]);
  assert.deepEqual([...rr("x=11;", "x=22;", "s=struct('load',@(a)a+1); disp(s.load(x));")!.values()].slice(-1), [`s=struct('load',@(a)a+1); disp(s.load(x${S}2));`]);
  // (an anonymous function with the parameter inside { }: where its body ends is a space away, refused as before)
  assert.equal(ren("c={@(x) (x+1) x}; fprintf('%d %d\\n',c{1}(3),c{2});", "x"), null);
});

test("MATLAB page-order scoping: a later cell that makes who or load a variable doesn't refuse; exist = exist(...) still does (Codex final round on #9253)", () => {
  const cells = (...codes: string[]) => codes.map((code, i) => ({ id: "c" + i, code, defines: /^x\s*=/.test(code), reads: /\bx\b/.test(code) && !/^x\s*=/.test(code) }));
  const rr = (...codes: string[]) => renameRedefinitions(cells(...codes), "x", new Set(["x"]), "matlab", S);
  assert.deepEqual([...rr("x=11;", "x=22;", "who=5;", "fprintf('%d\\n',x);")!.values()].slice(-1), [`fprintf('%d\\n',x${S}2);`]);
  assert.notEqual(rr("x=11;", "x=22;", "load=[10 20]; fprintf('%d\\n',load(2));", "fprintf('%d\\n',x);"), null);
  assert.equal(rr("x=11;", "x=22;", "exist = exist('x','var');", "disp(x)"), null);
});

test("MATLAB page-order scoping: an anonymous parameter named who is its own; who, clear and save with a pattern refuse (Codex train review on #12160)", async () => {
  const cells = (...codes: string[]) => codes.map((code, i) => ({ id: "c" + i, code, defines: /^x\s*=/.test(code), reads: /\bx\b/.test(code) && !/^x\s*=/.test(code) }));
  const rr = (...codes: string[]) => renameRedefinitions(cells(...codes), "x", new Set(["x"]), "matlab", S);
  // (@(who) who+1: the parameter, not the function listing the workspace)
  assert.deepEqual([...rr("x=11;", "x=22;", "f=@(who) who+1; disp(f(x));", "disp(x);")!.values()].slice(-2), [`f=@(who) who+1; disp(f(x${S}2));`, `disp(x${S}2);`]);
  // (but who outside the anonymous function still refuses)
  assert.equal(rr("x=11;", "x=22;", "f=@(who) who+1; who", "disp(x);"), null);
  // (a pattern selects the generated name too: who x*, whos -regexp, clear('x*'), save with a wildcard; the pattern is
  // not a read of x, as the notebook's analysis finds none there)
  for (const c of ["who x*", "whos -regexp ^x", "clear x*", "clear('x*');", "save('v.mat','-regexp','^x');", "clearvars x*"]) {
    const cs = cells("x=11;", "x=22;", c, "disp(x);");
    cs[2].reads = false;
    assert.equal(renameRedefinitions(cs, "x", new Set(["x"]), "matlab", S), null, c);
  }
  const interp = await startInterpreter({ mode: "matlab" });
  try {
    const out = new Map<string, string>();
    const code = ["x=11;", "x=22;", "f=@(who) who+1; disp(f(x));", "disp(x);"];
    const r = await runCells(interp, code.map((c, i) => ({ key: "c" + i, code: c })), {
      mode: "matlab", seedOf: () => "0".repeat(64), timeoutMs: 60_000,
      onMessage: (k, m) => { if (m.stream === "stdout") out.set(k, (out.get(k) ?? "") + String(m.text ?? "")); },
    });
    assert.deepEqual([[...r.failed], [...r.cancelled]], [[], []]);
    assert.deepEqual([out.get("c2"), out.get("c3")], ["    23\n", "    22\n"]);
  } finally { await interp.close(); }
});

test("MATLAB page-order scoping: a later cell naming the variable to save, load, whos or clear refuses the rename, even when the analysis finds no read there (Codex train review on #12855)", () => {
  const cells = (...codes: string[]) => codes.map((code, i) => ({ id: "c" + i, code, defines: /^x\s*=/.test(code), reads: false }));
  const rr = (...codes: string[]) => renameRedefinitions(cells(...codes), "x", new Set(["x"]), "matlab", S);
  // (save('out.mat','x') after x's second definition would write the first one: refused, with or without an anonymous
  // function's parameter x in between)
  for (const last of ["save('out.mat','x'); s=load('out.mat'); disp(s.x)", "whos x", "save out.mat x", "clear('x'); disp(1)", "v = exist('x','var');"]) {
    assert.equal(rr("x=1;", "x=[2 3];", "f=@(x)x; disp(x);", last), null, last);
    assert.equal(rr("x=1;", "x=[2 3];", "disp(x);", last), null, last);
  }
  // (a cell naming another variable, or naming x before the second definition, still lets it rename)
  assert.notEqual(rr("x=1;", "x=[2 3];", "save('out.mat','y');"), null);
  assert.notEqual(rr("x=1;", "save('out.mat','x');", "x=[2 3];"), null);
});
