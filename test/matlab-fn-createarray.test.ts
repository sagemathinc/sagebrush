import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// createArray (lib/_matlab_fn/arrays_createarray.py). What is expected follows from the rules on the function's public
// page and on MathWorks' page about creating object arrays; isequaln, class and size say it without a display.
const CLI = join(__dirname, "..", "src", "cli.js");

/** runs the program and gives its output's lines */
function run(src: string[], files: Record<string, string[]> = {}): string[] {
  const dir = mkdtempSync(join(tmpdir(), "sb-createarray-"));
  try {
    for (const [f, text] of Object.entries({ ...files, "main.m": src })) writeFileSync(join(dir, f), text.join("\n") + "\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout.trimEnd().split("\n").map((l) => l.trim());
  } finally {
    rmSync(dir, { recursive: true });
  }
}

/** each expression is true */
function holds(exprs: string[], before: string[] = [], files = {}) {
  assert.deepEqual(run([...before, ...exprs.map((e) => `disp(all(${e}))`)], files).map((l, k) => `${exprs[k]}: ${l}`), exprs.map((e) => `${e}: 1`));
}

/** each call is an error whose message matches */
function refuses(calls: [string, RegExp][], files = {}) {
  const out = run(calls.map(([c]) => `try, x = ${c}; disp("no error"), catch e, disp(strrep(e.message, newline, ' ')), end`), files);
  calls.forEach(([c, re], k) => assert.match(out[k], re, c));
}

test("createArray: sizes", () => {
  holds([
    "isequal(createArray, 0)", "isequal(createArray(4), zeros(4))", "isequal(createArray(2, 5), zeros(2, 5))",
    "isequal(size(createArray([2 3 4])), [2 3 4])", "isequal(size(createArray(5, 1, 1, 1)), [5 1])", "isequal(size(createArray([5 1 1])), [5 1])",
    "isequal(size(createArray(-2, 3)), [0 3])", "isequal(size(createArray(0)), [0 0])", "isequal(size(createArray(int8(2), single(6))), [2 6])",
    "isequal(size(createArray(0, 4, 'cell')), [0 4])", "isequal(size(createArray(0, 4, 'string')), [0 4])",
  ]);
  refuses([
    ["createArray(1.5)", /integers/], ["createArray(NaN)", /finite/], ["createArray(2i)", /real/], ["createArray([2; 3])", /row vector/],
    ["createArray([])", /row vector/], ["createArray([2 3], 4)", /scalars/], ["createArray({3})", /not cell/], ["createArray(true)", /not logical/],
    ["createArray(1e9, 1e9)", /maximum possible/],
  ]);
});

test("createArray: a class name and its default value", () => {
  holds([
    ...["double", "single", "int8", "uint16", "int32", "uint64", "logical"].map((c) => `isequal(class(createArray(2, 3, "${c}")), '${c}') && ~any(createArray(2, 3, "${c}"), 'all')`),
    "isequal(double(createArray(1, 3, 'char')), [0 0 0])", "ischar(createArray(1, 3, 'char'))",
    "isstring(createArray(1, 3, 'string')) && all(ismissing(createArray(1, 3, 'string')))", "isequal(createArray(2, 'cell'), cell(2))",
    "isstruct(createArray(2, 3, 'struct')) && isempty(fieldnames(createArray(2, 3, 'struct')))", "isequal(size(createArray(2, 3, 'struct')), [2 3])",
    "all(isnat(createArray(1, 4, 'datetime')))", "isequal(createArray(1, 4, 'duration'), seconds([0 0 0 0]))",
  ]);
  refuses([
    ["createArray(2, 'nosuch')", /'nosuch' isn't known/], ["createArray(2, '')", /'' isn't known/], ["createArray(2, 'sin')", /isn't known/],
    ["createArray(2, 'function_handle')", /not supported/], ["createArray(2, 'containers.Map')", /not supported/],
    ["createArray(2, 'calendarDuration')", /not supported/], ["createArray(2, 'int8', 3)", /only Like and FillValue/],
  ]);
});

test("createArray: Like gives class, complexity, sparsity and format, not values", () => {
  holds([
    "isequal(createArray(1, 2, Like=uint8([5 6 7])), uint8([0 0]))", "isa(createArray(1, 2, Like=uint8(5)), 'uint8')",
    "~isreal(createArray(1, 2, Like=3i)) && isequal(createArray(1, 2, Like=3i), [0 0])", "~isreal(createArray(1, 1, Like=3i))",
    "isa(createArray(2, Like=single(3i)), 'single')", "isequal(createArray(1, 2, 'like', int16(9)), int16([0 0]))",
    "issparse(createArray(3, 4, Like=sparse(2))) && nnz(createArray(3, 4, Like=sparse(2))) == 0", "islogical(createArray(3, Like=sparse(true)))",
    "~isreal(createArray(3, Like=sparse(2i)))", "isequal(full(createArray(2, 3, Like=sparse(2), FillValue=8)), 8 * ones(2, 3))",
    "isequal(size(createArray(200000, 200000, Like=sparse(2))), [200000 200000])",
    "strcmp(d.Format, 'h') && isequal(d, hours([0 0]))", "strcmp(t.Format, 'yyyy') && isequal(t, datetime([2019 2019], 3, 4))",
  ], ["d = createArray(1, 2, Like=hours(7));", "t = createArray(1, 2, Like=datetime(2001, 1, 1, Format='yyyy'), FillValue=\"2019-03-04\");"]);
  refuses([
    ["createArray(2, 'double', Like=1)", /together/], ["createArray(2, Like=1, Like=1)", /twice/], ["createArray(2, 'Like')", /needs a value/],
    ["createArray(2, Like=struct('a', 1))", /not supported/], ["createArray(2, Like=@sin)", /not supported/],
    ["createArray(2, 2, 2, Like=sparse(1))", /sparse/],
  ]);
});

test("createArray: FillValue, alone and converted", () => {
  holds([
    "isequal(createArray(2, FillValue=-3), -3 * ones(2))", "isa(createArray(2, FillValue=int8(4)), 'int8')", "islogical(createArray(2, FillValue=true))",
    "isequaln(createArray(1, 2, FillValue=NaN), [NaN NaN])", "isequal(createArray(1, 2, FillValue=-Inf), [-Inf -Inf])",
    "isequal(createArray(1, 2, FillValue=1-2i), [1-2i 1-2i])", "isequal(createArray(1, 4, FillValue='z'), 'zzzz')",
    "isequal(createArray(1, 2, FillValue=\"word\"), [\"word\" \"word\"])", "isequal(createArray(1, 2, FillValue=hours(3)), hours([3 3]))",
    // (integer classes round and saturate; NaN is 0)
    "isequal(createArray(1, 2, 'int8', FillValue=1000), int8([127 127]))", "isequal(createArray(1, 2, 'uint8', FillValue=NaN), uint8([0 0]))",
    "isequal(createArray(1, 2, 'logical', FillValue=7), [true true])", "isequal(createArray(1, 2, 'string', FillValue=12), [\"12\" \"12\"])",
    "isequal(createArray(1, 2, 'double', FillValue=\"1.5\"), [1.5 1.5])", "isequaln(createArray(1, 2, 'double', FillValue=missing), [NaN NaN])",
    "isequal(createArray(1, 2, 'string', FillValue=duration(2, 5, 0, Format='hh:mm')), [\"02:05\" \"02:05\"])",
    // (complex if either is)
    "~isreal(createArray(1, 2, Like=2i, FillValue=6)) && isequal(createArray(1, 2, Like=2i, FillValue=6), [6 6])",
    "isequal(createArray(1, 2, Like=single(2), FillValue=1i), single([1i 1i]))",
    "isequal(createArray(1, 2, 'int8', FillValue=1i), [1 1]*1i) && isa(createArray(1, 2, 'int8', FillValue=1i), 'int8')",
    // (each cell and structure its own)
    "isequal(c, {0, [1 2]})", "s(1).a == 0 && s(2).a == 5",
  ], ["c = createArray(1, 2, FillValue={[1 2]}); c{1} = 0;", "s = createArray(1, 2, FillValue=struct('a', 5)); s(1).a = 0;"]);
  refuses([
    ["createArray(2, FillValue=[1 2])", /scalar/], ["createArray(2, FillValue=[])", /scalar/], ["createArray(2, FillValue='ab')", /scalar/],
    ["createArray(2, 'char', FillValue=\"ab\")", /scalar/],
    ["createArray(2, 'logical', FillValue=NaN)", /NaN/], ["createArray(2, FillValue=@sin)", /not supported/], ["createArray(2, FillValue=sparse(1))", /not supported/],
    ["createArray(2, 'cell', FillValue=1)", /not supported/], ["createArray(2, 'double', FillValue=seconds(1))", /not supported/], ["createArray(2, Fill=1)", /isn't known|only Like/],
  ]);
});

test("createArray: a class of one's own", () => {
  const files = {
    // (it counts the objects it makes)
    "Tally.m": ["classdef Tally", "  properties", "    v", "  end", "  methods", "    function o = Tally(x)", "      persistent n",
      "      if isempty(n), n = 0; end", "      n = n + 1;", "      if nargin, o.v = x; else, o.v = -n; end", "    end", "  end", "end"],
    "Maker.m": ["classdef Maker", "  methods (Static)", "    function o = createArray(d, f)", "      o = 1;", "    end", "  end", "end"],
  };
  holds([
    // (one call of the constructor, copied)
    "isequal([a.v], [-1 -1 -1])", "isequal([b.v], [-3 -3])", "isequal([c.v], [50 50])", "isequal([d.v], [0 60 60])", "isequal([e.v], [70 70])",
    "isequal(size(createArray(2, 3, 'Tally')), [2 3])", "isa(createArray(1, 1, 'Tally'), 'Tally')", "isempty(createArray(0, 'Tally'))",
  ], ["a = createArray(1, 3, 'Tally');", "p = Tally(50);", "b = createArray(1, 2, Like=p);", "c = createArray(1, 2, FillValue=p);",
    "d = createArray(1, 3, 'Tally', FillValue=60); d(1).v = 0;", "e = createArray(1, 2, Like=p, FillValue=70);"], files);
  refuses([["createArray(2, 'Maker')", /own createArray method/]], files);
});
