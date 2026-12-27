import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// A class's own subsref, subsasgn and end, inherited ones and those of handle classes too, by MathWorks' pages "Code
// Patterns for subsref and subsasgn Methods", substruct, numArgumentsFromSubscript, "Use of size and numel with Classes"
// and "Overload end for Classes".

const cli = join(__dirname, "..", "src", "cli.js");
const lines = (...l: string[]) => l.join("\n") + "\n";

function run(files: Record<string, string>, ...main: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-cdidx-"));
  for (const [name, text] of Object.entries({ ...files, "main.m": lines(...main) })) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

/** a class whose subsref and subsasgn write what they are given, then hand it to the built-in indexing */
const show = [
  "    function s = txt(S)", "      s = '';", "      for k = 1:numel(S)", "        s = [s ' ' S(k).type];",
  "        if ischar(S(k).subs), s = [s S(k).subs]; else, for j = 1:numel(S(k).subs), s = [s '<' class(S(k).subs{j}) ' ' num2str(S(k).subs{j}) '>']; end, end",
  "      end", "    end"];
const cls = (name: string, ...more: string[]) => lines(
  `classdef ${name}`, "  properties", "    a = [1 2 3]", "    s = struct('b', {10, 20, 30})", "    c = {4, 5, 6}", "    q = []", "  end",
  "  properties (Access = private)", "    h = 9", "  end", "  methods",
  `    function o = ${name}(a)`, "      if nargin, o.a = a; end", "    end",
  "    function varargout = subsref(o, S)",
  `      fprintf('ref %d [%d %d]%s\\n', nargout, size(S), ${name}.txt(S));`,
  "      [varargout{1:nargout}] = builtin('subsref', o, S);", "    end",
  "    function o = subsasgn(o, S, v)", `      fprintf('asgn [%d %d]%s = %s\\n', size(S), ${name}.txt(S), class(v));`,
  `      if isa(o, 'double'), o = ${name}.empty; end`,
  "      o = builtin('subsasgn', o, S, v);", "    end",
  "    function [p, q] = two(o, x), p = x; q = 2 * x; end",
  "    function p = none(o), p = 5; end",
  "    function r = inside(o), t = o; t.a(2) = 50; t(2) = o; r = [o.a(end) o(1).a(2) o.s(2).b o.h t(1).a]; end",
  "    function r = local(o), r = helper(o); end", ...more,
  "  end", "  methods (Static)", ...show, "  end", "end",
  "function r = helper(o), o(1).a(1) = 40; r = [o.a o(1).h]; end");
const Lg = { "Lg.m": cls("Lg") };

test("subsref: called once with the whole chain, of 1 to 5 levels, nargout as asked", () => {
  assert.equal(run(Lg,
    "o = Lg();",
    "x = o.a; disp(x)", "x = o(1); disp(class(x))", "x = o.a(2); disp(x)", "x = o.s(2).b; disp(x)", "x = o(1).a(3); disp(x)", "x = o(1).s(3).b(1); disp(x)",
    "x = o.a(:, [1 3]); disp(x)", "n = 'a'; x = o.(n)(1); disp(x)", "x = -o.a(1) + o.c{2}; disp(x)", "if o.a(1), disp('yes'), end",
    "x = o.two(4); disp(x)", "[p, r] = o.two(4); disp([p r])", "[p, r] = two(o, 4); disp([p r])", "x = o.none; disp(x)", "x = o.none(); disp(x)",
    "[p, r] = o.c{2:3}; disp([p r])", "k = {o.c{:}}; disp(size(k))", "k = [o.s.b]; disp(k)", "disp(max(o.a(1), o.s(3).b))"),
  lines(
    "ref 1 [1 1] .a", "     1     2     3", "ref 1 [1 1] ()<double 1>", "Lg", "ref 1 [1 2] .a ()<double 2>", "     2",
    "ref 1 [1 3] .s ()<double 2> .b", "    20", "ref 1 [1 3] ()<double 1> .a ()<double 3>", "     3",
    "ref 1 [1 5] ()<double 1> .s ()<double 3> .b ()<double 1>", "    30",
    "ref 1 [1 2] .a ()<char :><double 1  3>", "     1     3", "ref 1 [1 2] .a ()<double 1>", "     1",
    "ref 1 [1 2] .a ()<double 1>", "ref 1 [1 2] .c {}<double 2>", "     4", "ref 1 [1 2] .a ()<double 1>", "yes",
    "ref 1 [1 2] .two ()<double 4>", "     4", "ref 2 [1 2] .two ()<double 4>", "     4     8", "     4     8",
    "ref 1 [1 1] .none", "     5", "ref 1 [1 2] .none ()", "     5",
    "ref 2 [1 2] .c {}<double 2  3>", "     5     6", "ref 3 [1 2] .c {}<char :>", "     1     3", "ref 3 [1 2] .s .b", "    10    20    30",
    "ref 1 [1 2] .a ()<double 1>", "ref 1 [1 3] .s ()<double 3> .b", "    30"));
});

test("subsasgn: called once with the whole path, its result stored; [] deletes through it; a new variable gives it []", () => {
  assert.equal(run({ "Lg.m": cls("Lg"), "Dl.m": lines("classdef Dl", "  properties", "    v = 1", "  end", "  methods",
    "    function o = subsasgn(o, S, x), if isempty(x), disp(size(S(end).subs)), o.v = S(end).subs{1}; else, o = 'text'; end, end", "  end", "end") },
    "o = Lg();", "o.q = 'z';", "o.a(2) = 7;", "o.s(2).b = 8;", "o.s(2).b(3) = 9;", "o.c{end + 1} = single(1);", "o(1).a(end) = 6;", "o(3) = Lg(5);",
    "disp(size(o)), x = o(1).a; disp(x), x = o(1).s(2).b; disp(x), x = o(3).a; disp(x)",
    "[m, o(1).a(1)] = deal(3, 4); x = o(1).a; disp(x)", "[o(2).a, o(2).q] = deal(1, 2);", "new(1) = Lg(8); x = new.a; disp(x)",
    "d = Dl(); d(4) = []; disp(d.v), d.w{3}(2) = []; disp(d.v), d.w = 5; disp(d)"),
  lines(
    "asgn [1 1] .q = char", "asgn [1 2] .a ()<double 2> = double", "asgn [1 3] .s ()<double 2> .b = double", "asgn [1 4] .s ()<double 2> .b ()<double 3> = double",
    "ref 1 [1 1] .c", "asgn [1 2] .c {}<double 4> = single", "ref 1 [1 2] ()<double 1> .a", "asgn [1 3] ()<double 1> .a ()<double 3> = double",
    "asgn [1 1] ()<double 3> = Lg", "     1     3", "ref 1 [1 2] ()<double 1> .a", "     1     7     6", "ref 1 [1 4] ()<double 1> .s ()<double 2> .b",
    "     8     0     9", "ref 1 [1 2] ()<double 3> .a", "     5",
    "asgn [1 3] ()<double 1> .a ()<double 1> = double", "ref 1 [1 2] ()<double 1> .a", "     4     7     6",
    "asgn [1 2] ()<double 2> .a = double", "asgn [1 2] ()<double 2> .q = double",
    "asgn [1 1] ()<double 1> = Lg", "ref 1 [1 1] .a", "     8",
    "     1     1", "     4", "     1     1", "     2", "text"));
});

test("in the class's methods, its file's local functions and an @-folder's files, indexing is the built-in one; in others it is not", () => {
  assert.equal(run({ ...Lg,
    "@Fo/Fo.m": lines("classdef Fo", "  properties", "    v = 3", "  end", "  methods", "    function r = subsref(o, S), r = 55; end",
      "    function r = viaHandle(o), f = @(k) o(k).v; r = f(1); end", "    function r = viaOut(o), r = outside(o); end",
      "    function r = brace(o), r = o{1}; end", "    function r = foreign(o, p), r = p.a(2); end", "  end", "end"),
    "@Fo/rd.m": lines("function r = rd(o)", "  r = o(1).v + sub(o);", "end", "function r = sub(o)", "  r = o.v;", "end"),
    "outside.m": lines("function r = outside(o)", "  r = o.v;", "end") },
    "o = Lg(); disp(inside(o)), disp(local(o))", "f = Fo(); disp(rd(f)), disp(viaHandle(f)), disp(viaOut(f)), disp(foreign(f, o))",
    "try, brace(f), catch e, disp(e.message), end", "g = @(x) x.v; disp(g(f)), disp(f{7})"),
  lines("     3     2    20     9     1    50     3", "    40     2     3     9", "     6", "     3", "    55", "ref 1 [1 2] .a ()<double 2>", "     2",
    "Brace indexing is not supported for variables of this type.", "    55", "    55"));
});

test("builtin('subsref', ...) and builtin('subsasgn', ...): the built-in way, with the caller's access; explicit calls of the methods", () => {
  assert.equal(run({ ...Lg, "Pl.m": lines("classdef Pl", "  properties", "    v = 3", "  end", "  properties (Access = private)", "    h = 9", "  end", "  methods",
      "    function r = seeh(o), r = builtin('subsref', o, substruct('.', 'h')); end", "    function n = numel(o), n = 77; end", "  end", "end") },
    "o = Lg(); S = substruct('.', 'a', '()', {2});", "disp(builtin('subsref', o, S))", "o = builtin('subsasgn', o, S, 70); disp(builtin('subsref', o, S))",
    "[p, q] = builtin('subsref', o, substruct('.', 'two', '()', {4})); disp([p q])", "[p, q] = builtin('subsref', o, substruct('.', 'c', '{}', {[1 3]})); disp([p q])",
    "x = subsref(o, S); disp(x)", "o = subsasgn(o, S, 1);",
    "try, builtin('subsref', o, substruct('.', 'h')), catch e, disp(e.message), end", "try, builtin('subsasgn', o, substruct('.', 'h'), 1); catch e, disp(e.message), end",
    "o = builtin('subsasgn', o, substruct('()', {3}), Lg(6)); disp(size(o)), disp(builtin('subsref', o, substruct('()', {3}, '.', 'a')))",
    "p = Pl(); disp(seeh(p)), disp(numel(p)), disp(builtin('numel', p)), disp(builtin('max', [3 8 2])), disp(builtin('subsref', magic(4), substruct('()', {2, ':'})))",
    "s.o = Lg(); try, builtin('subsref', s, substruct('.', 'o', '.', 'a')), catch e, disp(e.message), end",
    "try, builtin('subsasgn', s, substruct('.', 'o', '.', 'a'), 1); catch e, disp(e.message), end", "try, builtin('nosuch', 1), catch e, disp(e.message), end"),
  lines("     2", "    70", "     4     8", "     4     6", "ref 1 [1 2] .a ()<double 2>", "    70", "asgn [1 2] .a ()<double 2> = double",
    "No public property 'h' for class 'Lg'.", "Unable to set the 'h' property of class 'Lg' because it is read-only.", "     1     3", "     6",
    "     9", "    77", "     1", "     8", "     5    11    10     8",
    "Lg: overloaded indexing (the method subsref) is not supported in Sagebrush yet.", "Lg: overloaded indexing (the method subsasgn) is not supported in Sagebrush yet.",
    "builtin: 'nosuch' is not a built-in function of Sagebrush that it can call."));
});

test("objects in arrays, structures, cells and other objects: the chain starts at the first object with the method", () => {
  assert.equal(run({ ...Lg, "Box.m": lines("classdef Box", "  properties", "    in", "  end", "end"),
    "Mix.m": lines("classdef Mix", "  properties", "    v = 1", "  end", "  methods", "    function varargout = subsref(o, S), fprintf('mix %d\\n', nargout); for k = 1:nargout, varargout{k} = k; end, end", "  end", "end") },
    "s.o = Lg(); c = {1, Lg()}; b = Box(); b.in = Lg(); m = containers.Map({'k'}, {Lg()});",
    "x = s.o.a(2); disp(x)", "x = s.o(1); disp(class(x))", "x = c{2}.s(2).b; disp(x)", "x = b.in.a; disp(x)", "x = m('k').a(3); disp(x)",
    "s.o.a(2) = 5;", "c{2}.a = 6;", "b.in.a(1) = 7;", "x = b.in.a; disp(x)", "q(2).o = Lg(); q(2).o.a(end) = 8; x = q(2).o.a; disp(x)",
    "r = Mix(); r(3) = Mix(); r(2).v = 9; x = {r.v}; disp(size(x)), y = [r(1:2).v]; disp(y), x = r(2).v; disp(x), disp(size(r))"),
  lines("ref 1 [1 2] .a ()<double 2>", "     2", "ref 1 [1 1] ()<double 1>", "Lg", "ref 1 [1 3] .s ()<double 2> .b", "    20", "ref 1 [1 1] .a", "     1     2     3",
    "ref 1 [1 2] .a ()<double 3>", "     3", "asgn [1 2] .a ()<double 2> = double", "asgn [1 1] .a = double", "asgn [1 2] .a ()<double 1> = double",
    "ref 1 [1 1] .a", "     7     2     3", "ref 1 [1 1] .a", "asgn [1 2] .a ()<double 3> = double", "ref 1 [1 1] .a", "     1     2     8",
    "mix 3", "     1     3", "mix 2", "     1     2", "mix 1", "     1", "     1     3"));
});

test("end: the class's own method, with k and n; else the size; in a chain, of what the class's subsref gives so far", () => {
  assert.equal(run({ ...Lg,
    "Ed.m": lines("classdef Ed", "  properties", "    d = magic(4)", "  end", "  methods", "    function r = end(o, k, n), fprintf('end %d %d\\n', k, n); if n == 1, r = numel(o.d); else, r = builtin('end', o.d, k, n); end, end",
      "    function r = subsref(o, S), if strcmp(S(1).type, '()'), r = builtin('subsref', o.d, S); else, r = builtin('subsref', o, S); end, end",
      "    function o = subsasgn(o, S, v), if strcmp(S(1).type, '()'), o.d = builtin('subsasgn', o.d, S, v); else, o = builtin('subsasgn', o, S, v); end, end", "  end", "end"),
    "Sz.m": lines("classdef Sz", "  methods", "    function n = numel(o), n = 5; end", "    function r = subsref(o, S), r = S(1).subs{1}; end", "  end", "end"),
    "En.m": lines("classdef En", "  properties", "    v = 1", "  end", "  methods", "    function r = end(o, k, n), r = 1; end", "  end", "end") },
    "e = Ed();", "x = e(end); disp(x)", "x = e(2, end); disp(x)", "x = e(end - 1, 1); disp(x)", "x = e(:, end)'; disp(x)", "e(end, 1) = 100; x = e(4, 1); disp(x)", "x = e.d(end); disp(x)",
    "o = Lg(); o(3) = Lg(); x = o(end); disp(class(x))", "x = o(1).a(end); disp(x)", "x = o(1).a(end, end); disp(x)", "x = o(1).a(min(end, 2)); disp(x)",
    "try, x = o(1).two(end); catch e, disp(e.message), end", "z = Sz(); try, x = z(end); catch e, disp(e.message), end", "g = [En() En() En()]; g(3).v = 7; disp(g(end).v)"),
  lines("end 1 1", "     1", "end 2 2", "     8", "end 1 2", "     9", "end 2 2", "    13     8    12     1", "end 1 2", "   100", "     1",
    "asgn [1 1] ()<double 3> = Lg", "ref 1 [1 1] ()<double 3>", "Lg", "ref 1 [1 2] ()<double 1> .a", "ref 1 [1 3] ()<double 1> .a ()<double 3>", "     3",
    "ref 1 [1 2] ()<double 1> .a", "ref 1 [1 3] ()<double 1> .a ()<double 1><double 3>", "     3", "ref 1 [1 2] ()<double 1> .a", "ref 1 [1 3] ()<double 1> .a ()<double 2>", "     2",
    "'end' cannot be used with a function call.",
    "Sz: 'end' for a class with overloaded indexing and its own size or numel, without a method end is not supported in Sagebrush yet.", "     1"));
});

test("errors in subsref and subsasgn reach the caller and leave the variable; S and the arguments are the method's own copies", () => {
  assert.equal(run({
    "Er.m": lines("classdef Er", "  properties", "    v = 1", "  end", "  methods",
      "    function r = subsref(o, S), if strcmp(S(1).type, '{}'), S(1).subs{1}(1) = 99; r = S(1).subs{1}; elseif strcmp(S(1).type, '()'), error('Er:no', 'no (%d)', S(1).subs{1}); else, r = o.v; end, end",
      "    function o = subsasgn(o, S, x), o.v = x; if x > 5, error('Er:big', 'too big'); end, end", "    function r = twoArgs(o), r = 1; end", "  end", "end") },
    "e = Er();", "try, x = e(3).v; catch q, disp(q.identifier), disp(q.message), end", "try, e.v = 6; catch q, disp(q.identifier), end", "x = e.v; disp(x)", "e.v = 4; x = e.v; disp(x)",
    "k = 7; x = e{k}; disp([x k])", "f = e; f.v = 2; disp([e.v f.v])", "try, [a, b] = e.v; catch q, disp(q.message), end", "e.nosuch.deep{3} = 5; x = e.anything; disp(x)", "try, x = e(undefd); catch q, disp(q.message), end"),
  lines("Er:no", "no (3)", "Er:big", "     1", "     4", "    99     7", "     4     2", "Too many output arguments.", "     5", "Unrecognized function or variable 'undefd'."));
});

test("a statement by itself: a method for which nargout makes no difference is called, another refused", () => {
  const unsure = "The class's own subsref depends on nargout, which is not known in Sagebrush for an index that is a statement by itself: assign its result (x = obj.name), or call a method as method(obj).";
  assert.equal(run({ ...Lg, "St.m": lines("classdef St", "  methods", "    function r = subsref(o, S), if strcmp(S(1).subs, 'quiet'), disp('q'); else, r = numel(S); end, end", "  end", "end") },
    "format compact", "s = St(); s.a", "s.a(3).b", "s(1);", "disp(ans)", "s{1}", "try, s.quiet, catch e, disp(e.message), end",
    "o = Lg(); try, o.a, catch e, disp(e.message), end", "try, o.none(); catch e, disp(e.message), end", "none(o)"),
  lines("ans =", "     1", "ans =", "     3", "     1", "ans =", "     1", "q", unsure, unsure, unsure, "ans =", "     5"));
});

test("what is refused: counts of values that aren't clear, numArgumentsFromSubscript, objects assigned into []", () => {
  const no = (m: string, more = "") => `Lg: overloaded indexing (the method ${m})${more} is not supported in Sagebrush yet.`;
  assert.equal(run({ ...Lg, "Na.m": lines("classdef Na", "  methods", "    function r = subsref(o, S), r = 1; end", "    function n = numArgumentsFromSubscript(o, S, c), n = 1; end", "  end", "end") },
    "o = Lg(); a = [o o];", ...["x = a.a;", "disp(numel({o{:}}));", "x = o.c{1:2};", "a.a = 1;", "o.c{1:2} = 1;", "[a.a] = deal(1, 2);", "n = []; n(1) = o;", "s.f(1) = o;", "for k = a, end,", "x = Na(); y = x.v;",
      "x = arrayfun(@(t) 1, a);"].map((s) => `try, ${s} disp('done'), catch e, disp(e.message), end`)),
  lines(no("subsref", " for several values where one is expected"), no("subsref", " where the number of values isn't clear"), no("subsref", " for several values where one is expected"),
    ...[0, 1, 2].map(() => no("subsasgn", " where several values are selected")), ...[0, 1].map(() => no("subsasgn", " of [] or of a new field")), no("subsref"),
    "Na: overloaded indexing with the method numArgumentsFromSubscript is not supported in Sagebrush yet.", no("subsref")));
});

test("indexes nested in indexes: each called once, and the code made for them grows with their number only", () => {
  const nest = (n: number): string => (n ? `o.a(${nest(n - 1)})` : "1");
  assert.equal(run({ "Id.m": lines("classdef Id", "  methods", "    function r = subsref(o, S), global calls, calls = calls + 1; r = S(2).subs{1}; end", "  end", "end") },
    "global calls", "calls = 0; o = Id();", `x = ${nest(15)}; disp([x calls])`),
  lines("     1    15"));
});

// (GetAccess and SetAccess: MathWorks' page "Property Attributes"; the output limit is Sagebrush's own, _m._cs_admit)
const Watch = { "Watch.m": lines("classdef Watch", "  properties", "    c = {1, 2, 3}", "  end", "  methods", "    function r = subsref(o, S), r = 1; end",
  "    function o = subsasgn(o, S, v), disp(numel(S)); end", "  end", "end"),
  "Secret.m": lines("classdef Secret", "  properties (GetAccess = private, SetAccess = public)", "    x = 1", "  end", "  methods", "    function show(o), disp(o.x); end", "  end", "end") };

test("once a class with subsref is loaded, [obj.x, y] = ... of another class still doesn't read the property it sets", () => {
  assert.equal(run(Watch, "s = Secret(); w = Watch(); [s.x, y] = deal(9, 10); show(s), disp(y)",
    "t = [Secret() Secret()]; [t(2).x, y] = deal(7, 8); show(t(2)), disp(y)", "q.s = {Secret()}; [y, q.s{1}.x] = deal(5, 6); show(q.s{1}), disp(y)"),
  lines("     9", "    10", "     7", "     8", "     6", "     5"));
});

test("a selection of too many elements is refused by their count, before it is made", () => {
  // (1e10 positions each: made, they would not fit)
  const many = "[C{...}] = ... with 10000000000 comma-separated outputs is beyond Sagebrush's limit of 100000.";
  const no = (m: string) => `Watch: overloaded indexing (the method ${m} is not supported in Sagebrush yet.`;
  assert.equal(run(Watch, "w = Watch(); C = {1}; I = ones(1, 1e5); s = struct('a', 1); t.c = {1}; u = [w w]; r = [Secret() Secret()];",
    ...["[C{I, I}] = deal(1);", "[s(I, I).a] = deal(1);", "[t.c{I, I}] = deal(1);", "[w.c{I, I}] = deal(1);", "w.c{I, I} = 1;", "[u(I, I).c] = deal(1);", "x = u(I, I).c;", "[r(I, I).x] = deal(1);"]
      .map((x) => `try, ${x} disp('done'), catch e, disp(e.message), end`),
    "[C{1:3}] = deal(4, 5, 6); disp([C{:}]), [s(1:2).a] = deal(5, 6); disp([s.a])"),
  lines(many, many.replace("C{...}", "S(...).f"), many, ...[0, 1, 2].map(() => no("subsasgn) where several values are selected")), no("subsref) for several values where one is expected"),
    "Assigning to 10000000000 elements using a simple assignment statement is not supported. Consider using comma-separated list assignment.", "     4     5     6", "     5     6"));
});

// (the pages "Overload end for Classes": k is end's place among the n subscripts; and "Comma-Separated Lists": c{:} is its
// values written out, separated by commas)
test("end after or before a comma-separated list of subscripts: its place and the number of subscripts are those of the expanded index", () => {
  assert.equal(run({ "Ex.m": lines("classdef Ex", "  methods", "    function r = end(o, k, n), r = 10 * k + n; end", "    function r = subsref(o, S), r = [S(1).subs{:}]; end",
    "    function o = subsasgn(o, S, v), disp([S(1).subs{:}]); end", "  end", "end") },
    "o = Ex(); a = {1, 2}; e = {}; t = struct('v', {1, 2, 3});", "x = o(a{:}, end); disp(x)", "x = o(1, 2, end); disp(x)", "x = o(end, a{:}); disp(x)", "x = o(a{:}, end, a{:}); disp(x)",
    "x = o(a{1:end}, end + 1); disp(x)", "x = o(a{:}, min(end, 100)); disp(x)", "x = o(t.v, end); disp(x)", "x = o(e{:}, end); disp(x)", "o(a{:}, end) = 1;", "o(end, a{:}) = 1;"),
  lines("     1     2    33", "     1     2    33", "    13     1     2", "     1     2    35     1     2", "     1     2    34", "     1     2    33", "     1     2     3    44", "    11",
    "     1     2    33", "    13     1     2"));
});

test("end beside a comma-separated list in the index of an ordinary array: read, assigned, deleted, in fields, cells and anonymous functions", () => {
  assert.equal(run({}, "A = reshape(1:24, 2, 3, 4); a = {1, 2}; e = {}; z.i = 2; s = struct('q', {1, 2});",
    "disp([A(a{:}, end) A(end, a{:}) A(a{1}, end, a{2}) A(e{:}, end) A(1, e{:}, end, a{2}) A(z.i, end, z.i) A(s(end).q, 1, end)])",
    "c = {A}; q.w = A; f = @(m) A(a{:}, m(end)); disp([c{1}(a{:}, end) q.w(a{:}, end) f([1 2])])",
    "D = cell(2, 3, 4); D{1, 2, 4} = 'yes'; disp(D{a{:}, end}), [D{a{:}, end}, k] = deal('no', 1); disp(D{1, 2, 4})",
    "q.w(a{:}, end) = 55; disp(q.w(1, 2, 4)), B = A; B(a{:}, end + 1) = 5; disp(size(B))", "k = {':', ':'}; B = A; B(k{:}, end) = []; disp(size(B))",
    "[a{2}, A(a{:}, end)] = deal(3, 99); disp([A(1, 2, 4) A(1, 3, 4)])"),
  lines("    21     8    11    24    11    12    20", "    21    21     9", "yes", "no", "    55", "     2     3     5", "     2     3     3", "    99    23"));
});

// (the page "Methods in Separate Files")
test("the method end declared by its signature and defined in its own file of the @-folder", () => {
  const cd = (n: string, ...sig: string[]) => lines(`classdef ${n}`, "  methods", ...sig, "    function r = subsref(o, S), r = S(1).subs{1}; end", "  end", "end");
  const f = (r: string) => lines("function ind = end(obj, k, n)", `  ind = ${r};`, "end");
  assert.equal(run({ "@Fo/Fo.m": cd("Fo", "    ind = end(obj,k,n)"), "@Fo/end.m": f("42"), "@Fp/Fp.m": cd("Fp", "    [ind] = end(obj, k, n);", "    r = other(o)"), "@Fp/end.m": f("10 * k + n"),
    "@Fp/other.m": lines("function r = other(o)", "  r = 3;", "end"), "@Fq/Fq.m": cd("Fq", "    end(obj, k, n)"), "@Fq/end.m": f("5") },
    "o = Fo(); x = o(end); disp(x), x = o(end - 1); disp(x)", "o = Fp(); x = o(end); disp(x), disp(other(o))", "o = Fq(); x = o(end); disp(x)"),
  lines("    42", "    41", "    11", "     3", "     5"));
});

// (the page builtin: "[y1,...,yn] = builtin(func,x1,...,xn)" runs the built-in function with those inputs; private access: "Method Attributes")
test("builtin through a handle or feval in a class's method: with the class's access", () => {
  const S = "'subsref', o, substruct('.', 'x')";
  assert.equal(run({ "Pr.m": lines("classdef Pr", "  properties (Access = private)", "    x = 99", "  end", "  methods",
    `    function r = a(o), f = @builtin; r = f(${S}); end`, `    function r = b(o), r = feval('builtin', ${S}); end`, `    function r = c(o), n = 'builtin'; r = [feval(n, ${S}) feval(@builtin, ${S})]; end`,
    "    function r = d(o), r = cellfun(@builtin, {'subsref'}, {o}, {substruct('.', 'x')}); end", `    function r = e(o), g = str2func('builtin'); r = g(${S}); end`,
    `    function r = g(o), r = builtin('feval', 'builtin', ${S}); end`, `    function r = h(o), r = arrayfun(@(k) builtin(${S}), 1:2); end`,
    "    function o = set(o), h = @builtin; o = h('subsasgn', o, substruct('.', 'x'), 5); end", "  end", "end") },
    "o = Pr(); disp([a(o) b(o) c(o) d(o) e(o) g(o) h(o)]), o = set(o); disp(a(o))", "f = @builtin; disp([f('max', [1 5]) feval('builtin', 'max', [2 3])]), disp(isequal(f, @builtin))",
    `try, f(${S}), catch q, disp(q.message), end`, `try, feval('builtin', ${S}), catch q, disp(q.message), end`),
  lines("    99    99    99    99    99    99    99    99    99", "     5", "     5     3", "   1", "No public property 'x' for class 'Pr'.", "No public property 'x' for class 'Pr'."));
});

// (the pages nargin, nargout, mfilename and exist, whose example is exist('plot'), 5)
test("builtin of a function that reads its caller: the counts, the file, the variables and the functions of the code that calls builtin", () => {
  const handle = (n: string) => `builtin('${n}', ...) through a function handle, or with builtin given as text, is not supported in Sagebrush: call builtin itself.`;
  assert.equal(run({ "info.m": lines("function [a, b, c] = info(x, y)", "  n = 'nargin'; a = [builtin('nargin') builtin('nargout') builtin(n)]; b = builtin('mfilename');",
      "  c = [builtin('exist', 'plot') builtin('exist', 'x') builtin('exist', 'y') builtin('feval', 'loc', 3) inner(1)];",
      "  try, builtin('narginchk', 3, 4), catch e, disp(e.message), end", "  function r = inner(varargin), r = 10 * builtin('nargin') + builtin('nargout'); end", "end", "function r = loc(x), r = x + 1; end"),
    "exist.m": lines("function r = exist(varargin), r = -1; end") },
    "[p, q] = info(1, 2); disp(p), disp(q)", "[p, q, r] = info(1); disp(p), disp(r)", "v = 3; disp([builtin('exist', 'plot') builtin('exist', 'v') builtin('nargin', 'info') exist('plot')]), disp(builtin('mfilename'))",
    "try, builtin('nargin'), catch e, disp(e.message), end", "f = @builtin; try, f('nargin'), catch e, disp(e.message), end, try, feval('builtin', 'mfilename'), catch e, disp(e.message), end"),
  lines("Not enough input arguments.", "     2     2     2", "info", "Not enough input arguments.", "     1     3     1", "     5     1     0     4    11",
    "     5     1     2    -1", "main", "nargin must be called from within a function.", handle("nargin"), handle("mfilename")));
});

// (where a superclass's or a subclass's own methods index such an object, the pages don't say which indexing it is: refused)
test("a class that inherits subsref; a handle class with its own subsasgn, held by another object", () => {
  const no = (of: string, by: string) => `${of}: overloaded indexing (the method subsref) in the methods of class ${by}, a superclass or a subclass of it, is not supported in Sagebrush yet.`;
  assert.equal(run({
    "Up.m": lines("classdef Up", "  properties", "    v = [1 2 3]", "  end", "  methods",
      "    function r = subsref(o, S), if strcmp(S(1).subs, 'twice'), r = 2 * builtin('subsref', o, substruct('.', 'v')); else, r = builtin('subsref', o, S); end, end",
      "    function r = last(o), r = o.v(end); end", "  end", "end"),
    "Dn.m": lines("classdef Dn < Up", "  properties", "    w = 7", "  end", "  methods", "    function r = own(o), r = o.w + o.v(end) + numel(o(1)); end", "    function r = of(o, u), r = u.v(1); end", "  end", "end"),
    "Hs.m": lines("classdef Hs < handle", "  properties", "    n = 1", "  end", "  methods",
      "    function o = subsasgn(o, S, v), if strcmp(S(end).subs, 'half'), o(end).n = v / 2; else, o = builtin('subsasgn', o, S, v); end, end", "  end", "end"),
    "Kp.m": lines("classdef Kp < handle", "  properties (SetAccess = private)", "    h", "  end", "  methods", "    function o = Kp(h), o.h = h; end", "  end", "end") },
    "d = Dn(); disp(d.twice), disp(d.w), disp(own(d)), disp(d.v(end)), try, last(d), catch e, disp(e.message), end, try, of(d, Up()), catch e, disp(e.message), end",
    "h = Hs(); g = h; h.half = 10; disp(g.n), k = Kp(h); k.h.half = 6; disp(g.n), k.h.n = 9; disp(g.n)",
    // (num2cell is refused too once its file is loaded, here by bitget)
    "x = bitget(5, 1); try, num2cell([d d]); catch e, disp(e.message), end"),
  lines("     2     4     6", "     7", "    11", "     3", no("Dn", "Up"), no("Up", "Dn"), "     5", "     3", "     9",
    "Dn: overloaded indexing (the method subsref) is not supported in Sagebrush yet."));
});

// (the page "Property Attributes": a protected property is seen by the class's methods and its subclasses')
test("inherited subsref, subsasgn and end, one of them reaching a protected property; the subclass's methods index the built-in way", () => {
  assert.equal(run({
  "Ka.m": lines(
    "classdef Ka", "  properties", "    a = [1 2 3]", "  end", "  properties (Access = protected)", "    p = 7", "  end", "  properties (Access = private)", "    h = 9", "  end",
    "  methods", "    function varargout = subsref(o, S)", "      fprintf('ref %s %d\\n', class(o), nargout);",
    "      if strcmp(S(1).type, '{}'), varargout{1} = builtin('subsref', o, substruct('.', 'p')); else, [varargout{1:nargout}] = builtin('subsref', o, S); end", "    end",
    "    function o = subsasgn(o, S, v)", "      fprintf('asgn %s\\n', class(o));",
    "      if strcmp(S(1).type, '{}'), o = builtin('subsasgn', o, substruct('.', 'p'), v); else, o = builtin('subsasgn', o, S, v); end", "    end",
    "    function r = end(o, k, n), r = 10 * k + n; end", "    function r = up(o), o.a(1) = 5; r = [o.a(end) o(1).a(1) o.p o.h]; end", "  end", "end"),
  "Kb.m": lines(
    "classdef Kb < Ka", "  properties", "    b = {4, 5}", "  end", "  properties (Access = protected)", "    q = 8", "  end", "  methods",
    "    function o = Kb(x), if nargin, o.a = x; o(1).b{end + 1} = x; end, end",
    "    function r = down(o), o.a(2) = 50; o(1).b{1} = 6; f = @(t) t(1).a(3); r = [o.a(2) o(1).b{1} o.p o.q f(o) loc(o)]; end", "  end", "end",
    "function r = loc(o), r = o(1).a(1) + o.q; end"),
  }, "o = Kb(); x = o.a(2); disp(x), x = o.b{2}; disp(x), x = o{1}; disp(x), o{1} = 70; x = o{1}; disp(x), o.a(2) = 20; x = o.a(end); disp(x)",
    // (end is Ka's: 10 * 1 + 1. Ka's subsref doesn't see Kb's protected q)
    "try, x = o(end); catch e, disp(e.message), end, try, x = o.q; catch e, disp(e.message), end", "disp(down(o)), x = o.down(); disp(x), k = Kb([4 5]); x = k.b{3}; disp(x)",
    "s.o = Kb(); s.o.a(1) = 9; x = s.o.a; disp(x), a = Ka(); disp(up(a)), try, up(o), catch e, disp(e.message), end"),
  lines("ref Kb 1", "     2", "ref Kb 1", "     5", "ref Kb 1", "     7", "asgn Kb", "ref Kb 1", "    70", "asgn Kb", "ref Kb 1", "ref Kb 1", "     3",
    "ref Kb 1", "Index exceeds the number of array elements. Index must not exceed 1.", "ref Kb 1", "No public property 'q' for class 'Kb'.",
    "    50     6    70     8     3     9", "ref Kb 1", "    50     6    70     8     3     9", "ref Kb 1", "     4     5", "asgn Kb", "ref Kb 1", "     9     2     3",
    "     3     5     7     9", "Kb: overloaded indexing (the method subsasgn) in the methods of class Ka, a superclass or a subclass of it, is not supported in Sagebrush yet."));
});

test("a superclass without subsref and subsasgn doesn't index objects of a subclass that has them, in any way; builtin does; subsref@Super is refused", () => {
  const no = (m: string) => `Pb: overloaded indexing (the method ${m}) in the methods of class Pa, a superclass or a subclass of it, is not supported in Sagebrush yet.`;
  assert.equal(run({
  "Pa.m": lines(
    "classdef Pa", "  properties", "    v = [1 2 3]", "  end", "  methods", "    function o = Pa(x), if nargin, o.v = x; end, end", "    function r = dot1(o), r = o.v; end",
    "    function r = par(o), r = o(1); end", "    function r = br(o), r = o{1}; end", "    function o = set(o), o.v = 5; end", "    function o = seti(o), o(1) = o; end",
    "    function r = bi(o), r = builtin('subsref', o, substruct('.', 'v', '()', {2})); end", "    function r = ex(o), r = subsref(o, substruct('.', 'v')); end", "  end", "end"),
  "Pb.m": lines(
    "classdef Pb < Pa", "  methods", "    function o = Pb(varargin), o@Pa(varargin{:}); end", "    function r = subsref(o, S), r = 'own'; end",
    "    function o = subsasgn(o, S, x), disp('own asgn'); end", "    function r = sup(o), r = subsref@Pa(o, substruct('.', 'v')); end", "  end", "end"),
  }, "b = Pb(); a = Pa(3); disp(b.v), disp(dot1(a)), disp(par(a).v), a = seti(set(a)); disp(a.v)",
    "f = {@dot1, @par, @br, @set, @seti, @sup, @bi, @ex, @(t) Pb(4)}; for k = 1:9, try, r = f{k}(b); disp(r), catch e, disp(e.message), end, end", "b.v = 3; b(2) = 1;"),
  lines("own", "     3", "     3", "     5", no("subsref"), no("subsref"), no("subsref"), no("subsasgn"), no("subsasgn"),
    "Pb: subsref@Pa, a superclass's overloaded indexing, is not supported in Sagebrush yet.", "     2", "own", no("subsasgn"), "own asgn", "own asgn"));
});

test("handle classes that inherit subsref, subsasgn and end: the handles share the object, also in a property; listeners are refused", () => {
  assert.equal(run({
  "Ha.m": lines(
    "classdef Ha < handle", "  properties", "    v = 1", "  end", "  properties (Access = protected)", "    p = 3", "  end", "  events", "    Hit", "  end", "  methods",
    "    function varargout = subsref(o, S)", "      if strcmp(S(1).type, '()'), varargout{1} = S(1).subs{1} * builtin('subsref', o, substruct('.', 'p'));",
    "      else, [varargout{1:nargout}] = builtin('subsref', o, S); end", "    end", "    function o = subsasgn(o, S, x)", "      if strcmp(S(1).type, '()'), S = substruct('.', 'p'); end",
    "      builtin('subsasgn', o, S, x);", "    end", "    function n = end(o, k, n), n = 100; end", "    function hit(o), notify(o, 'Hit'); end", "  end", "end"),
  "Hb.m": lines(
    "classdef Hb < Ha", "  methods", "    function r = peek(o), r = [o(1).p o.v]; o.p = 11; end", "  end", "end"),
  "Hw.m": lines(
    "classdef Hw < handle", "  properties", "    v = 1", "    other", "  end", "  methods", "    function o = subsasgn(o, S, x)",
    "      if strcmp(S(1).subs, 'swap'), o = Hw(); else, o = builtin('subsasgn', o, S, x); end", "    end", "  end", "end"),
  "Bh.m": lines("classdef Bh < handle", "  properties", "    in", "  end", "end"),
  "Bx.m": lines(
    "classdef Bx", "  properties", "    in", "  end", "end"),
  }, "h = Hb(); g = h; x = h(4); disp(x), h(5) = 6; x = g(1); disp(x), x = h(end); disp(x), g.v = 9; x = h.v; disp(x)",
    "disp(peek(h)), x = g(1); disp(x)", "b = Bx(); b.in = h; b.in(2) = 20; x = h(1); disp(x)",
    "try, addlistener(h, 'Hit', @(s, e) disp('hit')), catch e, disp(e.message), end, hit(h), disp([isvalid(h), h == g])",
    "b = Bh(); b.in = Hw(); b.in.v = 4; x = b.in.v; disp(x), try, b.in.swap = 1; catch e, disp(e.message), end", "delete(h), try, x = g.v; catch e, disp(e.message), end"),
  lines("    12", "     6", "   600", "     9", "     6     9", "    11", "    20",
    "Hb: addlistener for a class with overloaded indexing (its own subsref or subsasgn) is not supported in Sagebrush yet.", "   1   1", "     4",
    "Hw: a method subsasgn that returns another object than the handle it is given is not supported in Sagebrush yet.", "Invalid or deleted object."));
});
