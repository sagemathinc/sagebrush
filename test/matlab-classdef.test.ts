import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// classdef value classes (lib/_matlab_classdef.py, src/matlab.ts's classFile), against MATLAB R2026b's rows (MATLAB
// Online, 2026-11-26): construction, value semantics, the three call forms, dispatch and precedence, access, the
// built-ins on objects, display in each format, an @-folder's method files, packages, and what is refused.

const cli = join(__dirname, "..", "src", "cli.js");

/** a folder of MATLAB files: {relative path: text} */
function tree(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-classdef-"));
  for (const [rel, text] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, text);
  }
  return dir;
}

function run(dir: string, src: string) {
  writeFileSync(join(dir, "main.m"), src);
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
  return { out: r.stdout, err: r.stderr, status: r.status };
}

const lines = (...ls: string[]) => ls.join("\n") + "\n";

// (the classes of MATLAB's rows, as they were written there)
const FILES: Record<string, string> = {
  "Rect.m": lines(
    "classdef Rect", "  properties", "    Width = 5", "    Height", "  end", "  methods",
    "    function obj = Rect(w, h)", "      if nargin >= 1, obj.Width = w; end", "      if nargin >= 2, obj.Height = h; end", "    end",
    "    function a = area(obj)", "      a = obj.Width * obj.Height;", "    end",
    "    function obj = scale(obj, k)", "      obj.Width = obj.Width * k; obj.Height = obj.Height * k;", "    end",
    "    function r = pfun(obj, varargin)", "      r = ['method:' class(obj) ':' num2str(numel(varargin))];", "    end",
    "    function r = lfun(obj)", "      r = 'method lfun';", "    end", "  end",
    "  methods (Static)", "    function r = unit()", "      r = Rect(1, 1);", "    end", "  end", "end"),
  "pfun.m": lines("function r = pfun(varargin)", "  r = ['path pfun:' num2str(nargin)];", "end"),
  "NoProps.m": lines("classdef NoProps", "end"),
  "NoCtor.m": lines("classdef NoCtor", "  properties", "    x = 1", "  end", "end"),
  "Mixed.m": lines("classdef Mixed", "  properties", "    a = 3", "    b = -0.5", "    c = pi", "    e = []", "    v = 1:5",
    "    m = magic(3)", "    ch = 'abc'", "    st = \"str\"", "    lg = true", "    i8 = int8(-7)", "    cx = 1+2i", "    nn = NaN",
    "    ninf = -Inf", "    big = 1e10", "    tiny = 0.1", "    s = struct('p', 1, 'q', 'z')", "    fh = @sin", "    nested",
    "    col = [1; 2; 3]", "  end", "  methods", "    function obj = Mixed()", "      obj.nested = Rect(2, 3);", "    end", "  end", "end"),
  "Acc.m": lines("classdef Acc", "  properties (SetAccess = private)", "    ro = 1", "  end", "  properties (Access = private)",
    "    hid = 2", "  end", "  properties (GetAccess = private)", "    wo = 3", "  end", "  properties", "    pub = 4", "  end",
    "  methods", "    function r = gethid(obj)", "      r = obj.hid;", "    end",
    // (a private property as an argument, in the class's own method)
    "    function r = hidplus(obj)", "      r = plus(obj.hid, 1);", "    end", "  end", "end"),
  "cntfun.m": lines("function r = cntfun()", "  persistent n", "  if isempty(n), n = 0; end", "  n = n + 1; r = n;", "end"),
  "Cnt.m": lines("classdef Cnt", "  properties", "    k = cntfun()", "  end", "end"),
  "PM.m": lines("classdef PM", "  properties", "    p = 10", "  end", "  methods", "    function r = p(obj)", "      r = 20;", "    end", "  end", "end"),
  "@PF/PF.m": lines("classdef PF", "  properties", "    p = 10", "  end", "  methods", "    r = q(obj)", "  end", "end"),
  "@PF/p.m": lines("function r = p(obj)", "  r = 20;", "end"),
  "@PF/q.m": lines("function r = q(obj)", "  r = 30;", "end"),
  "@PG/PG.m": lines("classdef PG", "  properties", "    p = 10", "  end", "  methods", "    r = p(obj)", "  end", "end"),
  "@PG/p.m": lines("function r = p(obj)", "  r = 20;", "end"),
};

/** the program printing each row as MATLAB's probe did: NAME|value, or NAME|ERROR|identifier|message */
const ROW = lines(
  "function row(name, f)",
  "  try",
  "    v = f();",
  "    if ~ischar(v) && ~isstring(v), v = sprintf('%s:%s', class(v), mat2str(v)); end",
  "    fprintf('%s|%s\\n', name, char(v));",
  "  catch e",
  "    fprintf('%s|ERROR|%s|%s\\n', name, e.identifier, e.message);",
  "  end",
  "end",
  "function lfun(varargin)",
  "  error('local lfun called');",
  "end");

test("construction, value semantics, calls, dispatch, precedence, access and the built-ins, as MATLAB's rows", () => {
  const dir = tree(FILES);
  const r = run(dir, lines(
    "r = Rect(5, 10);",
    "row('ctor_default', @() sprintf('%g %s', Rect().Width, mat2str(Rect().Height)));",
    "row('ctor_noctor_noargs', @() sprintf('%g', NoCtor().x));",
    "row('ctor_noctor_arg', @() NoCtor(5));",
    "r2 = r; r2.Width = 99; row('value_copy', @() sprintf('%g %g', r.Width, r2.Width));",
    "row('method_noreturn', @() sprintf('%g', scale(r, 2).Width));",
    "row('method_call_forms', @() sprintf('%g %g %g', area(r), r.area(), r.area));",
    "row('class_isa_isobject', @() sprintf('%s %d %d %d', class(r), isa(r, 'Rect'), isobject(r), isobject(3)));",
    "row('isprop', @() sprintf('%d %d %d', isprop(r, 'Width'), isprop(r, 'area'), isprop(r, 'nope')));",
    "row('properties', @() strjoin(properties(r)', ','));",
    "row('fieldnames', @() strjoin(fieldnames(r)', ','));",
    "row('methods', @() strjoin(sort(methods(r))', ','));",
    "row('isequal', @() sprintf('%d %d %d', isequal(r, Rect(5, 10)), isequal(r, Rect(5, 11)), isequal(r, struct('Width', 5, 'Height', 10))));",
    "row('unknown_prop_get', @() r.Depth);",
    "row('unknown_method', @() r.nomethod(1));",
    "row('static_via_instance', @() sprintf('%g', r.unit().Width));",
    "row('pfun_obj', @() pfun(r));",
    "row('pfun_num', @() pfun(3));",
    "row('pfun_num_obj', @() pfun(3, r));",
    "row('pfun_str_obj', @() pfun('x', r, 2));",
    "row('lfun_obj_local', @() lfun(r));",
    "row('prop_method_same_dot', @() sprintf('%g', PM().p));",
    "row('prop_method_same_call', @() sprintf('%g', p(PM())));",
    "pfun = 7; row('var_shadows_method', @() pfun(1)); clear pfun",
    "a = Acc;",
    "row('acc_ro_read', @() sprintf('%g', a.ro));",
    "row('acc_private_read', @() a.hid);",
    "row('acc_private_via_method', @() sprintf('%g', a.gethid()));",
    "row('acc_private_arg_in_method', @() sprintf('%g', a.hidplus()));",
    "row('isprop_private', @() sprintf('%d %d', isprop(a, 'hid'), isprop(a, 'gethid')));",
    "row('acc_wo_read', @() a.wo);",
    "c1 = Cnt; c2 = Cnt; c3 = Cnt;",
    "row('default_once', @() sprintf('%g %g %g', c1.k, c2.k, c3.k));",
    "try, rr = r; rr.Depth = 3; catch e, fprintf('unknown_prop_set|ERROR|%s|%s\\n', e.identifier, e.message), end",
    "try, a2 = a; a2.ro = 5; catch e, fprintf('acc_ro_set|ERROR|%s|%s\\n', e.identifier, e.message), end",
    "row('PF_create', @() class(PF));",
    "o = PF; row('PF_dot_p', @() o.p); row('PF_call_p', @() p(o)); row('PF_q', @() q(o));",
    "row('PF_methods', @() strjoin(methods(o)', ','));",
    "row('PG_declared_create', @() class(PG));",
  ) + ROW);
  assert.equal(r.err, "");
  const got = new Map(r.out.split("\n").filter((l) => l.includes("|")).map((l) => [l.split("|")[0], l.slice(l.indexOf("|") + 1)] as [string, string]));
  // (MATLAB's rows; PropertyInUse's message there starts with the file's place, "Error: File: PM.m Line: 6 Column: 5")
  const want: Record<string, string> = {
    ctor_default: "5 []", ctor_noctor_noargs: "1", ctor_noctor_arg: "ERROR|MATLAB:TooManyInputs|Too many input arguments.",
    value_copy: "5 99", method_noreturn: "10", method_call_forms: "50 50 50", class_isa_isobject: "Rect 1 1 0", isprop: "1 0 0",
    properties: "Width,Height", fieldnames: "Width,Height", methods: "Rect,area,lfun,pfun,scale,unit", isequal: "1 0 0",
    unknown_prop_get: "ERROR|MATLAB:noSuchMethodOrField|Unrecognized method, property, or field 'Depth' for class 'Rect'.",
    unknown_method: "ERROR|MATLAB:noSuchMethodOrField|Unrecognized method, property, or field 'nomethod' for class 'Rect'.",
    static_via_instance: "1", pfun_obj: "method:Rect:0", pfun_num: "path pfun:1", pfun_num_obj: "method:double:1",
    // (the local function, not the method: MATLAB refuses its call for an output it doesn't have before it runs,
    // MATLAB:TooManyOutputs; Sagebrush runs it, which raises its own error, a difference of output counting, not of
    // classes)
    pfun_str_obj: "method:char:2", lfun_obj_local: "ERROR||local lfun called",
    prop_method_same_dot: "ERROR|MATLAB:class:PropertyInUse|'p' is already defined as a property in the 'PM' class.",
    prop_method_same_call: "ERROR|MATLAB:class:PropertyInUse|'p' is already defined as a property in the 'PM' class.",
    var_shadows_method: "double:7", acc_ro_read: "1",
    acc_private_read: "ERROR|MATLAB:class:GetProhibited|No public property 'hid' for class 'Acc'.",
    acc_private_via_method: "2", acc_private_arg_in_method: "3", isprop_private: "1 0", acc_wo_read: "ERROR|MATLAB:class:GetProhibited|No public property 'wo' for class 'Acc'.",
    default_once: "1 1 1",
    unknown_prop_set: "ERROR|MATLAB:noPublicFieldForClass|Unrecognized property 'Depth' for class 'Rect'.",
    acc_ro_set: "ERROR|MATLAB:class:SetProhibited|Unable to set the 'ro' property of class 'Acc' because it is read-only.",
    PF_create: "PF", PF_dot_p: "double:10", PF_call_p: "double:20", PF_q: "double:30", PF_methods: "PF,p,q",
    PG_declared_create: "ERROR|MATLAB:class:PropertyInUse|'p' is already defined as a property in the 'PG' class.",
  };
  for (const [name, w] of Object.entries(want)) assert.equal(got.get(name), w, name);
});

test("display in each format, as MATLAB's rows", () => {
  const dir = tree(FILES);
  const mark = (m: string) => `disp('#${m}');`;
  const r = run(dir, lines(
    mark("noSemicolon"), "r = Rect(5, 10)",
    mark("disp"), "disp(r)",
    "format compact", mark("compact"), "r", mark("disp_compact"), "disp(r)", "format loose",
    "format long", mark("long"), "r", "format short",
    mark("noprops"), "np = NoProps", "format compact", mark("noprops_compact"), "np = NoProps", "format loose",
    mark("struct"), "so = struct('o', r)",
    "format compact", mark("cell_compact"), "co = {r, 3}", mark("acc_compact"), "a = Acc", "format loose",
    mark("classname"), "class(r)", mark("propvec"), "r.Width",
    mark("methods"), "methods(r)",
    mark("mixed"), "mx = Mixed",
    "format long", mark("mixed_long"), "mx = Mixed", "format short",
    mark("end")));
  assert.equal(r.err, "");
  const sec = new Map<string, string>();
  const parts = r.out.split(/^#(\w+)\n/m);
  for (let k = 1; k < parts.length; k += 2) sec.set(parts[k], parts[k + 1]);
  const rect = "  Rect with properties:\n\n     Width: 5\n    Height: 10\n";
  const want: Record<string, string> = {
    noSemicolon: `\nr = \n\n${rect}\n`, disp: `${rect}\n`,
    compact: `r = \n${rect}`, disp_compact: rect, long: `\nr = \n\n${rect}\n`,
    noprops: "\nnp = \n\n  NoProps with no properties.\n\n", noprops_compact: "np = \n  NoProps with no properties.\n",
    struct: "\nso = \n\n  struct with fields:\n\n    o: [1×1 Rect]\n\n",
    cell_compact: "co =\n  1×2 cell array\n    {1×1 Rect}    {[3]}\n",
    acc_compact: "a = \n  Acc with properties:\n\n     ro: 1\n    pub: 4\n",
    classname: "\nans =\n\n    'Rect'\n\n", propvec: "\nans =\n\n     5\n\n",
    methods: "\nMethods for class Rect:\n\nRect   area   lfun   pfun   scale  \n\nStatic methods:\n\nunit   \n\n",
  };
  for (const [name, w] of Object.entries(want)) assert.equal(sec.get(name), w, name);
  // (each value's format in an object's display, short and long, as MATLAB's; the nested object as [1×1 Rect])
  const mixed = (long: boolean) => ["", "mx = ", "", "  Mixed with properties:", "",
    "         a: 3", `         b: ${long ? "-0.500000000000000" : "-0.5000"}`, `         c: ${long ? "3.141592653589793" : "3.1416"}`,
    "         e: []", "         v: [1 2 3 4 5]", "         m: [3×3 double]", "        ch: 'abc'", "        st: \"str\"", "        lg: 1",
    "        i8: -7", `        cx: ${long ? "1.000000000000000 + 2.000000000000000i" : "1.0000 + 2.0000i"}`, "        nn: NaN",
    "      ninf: -Inf", `       big: ${long ? "1.000000000000000e+10" : "1.0000e+10"}`, `      tiny: ${long ? "0.100000000000000" : "0.1000"}`,
    "         s: [1×1 struct]", "        fh: @sin", "    nested: [1×1 Rect]", "       col: [3×1 double]", "", ""].join("\n");
  assert.equal(sec.get("mixed"), mixed(false));
  assert.equal(sec.get("mixed_long"), mixed(true));
});

test("files, packages, copies, a method named like a built-in, mfilename('class'), and what is refused", () => {
  const dir = tree({
    ...FILES,
    "+pk/Pt.m": lines("classdef Pt", "  properties", "    x = 1", "  end", "  methods",
      "    function obj = Pt(v)", "      if nargin, obj.x = v; end", "    end",
      // (max here is the built-in: a method's name doesn't take calls whose arguments aren't its objects)
      "    function r = m(obj)", "      r = max([obj.x 3 2]);", "    end",
      "    function r = max(obj)", "      r = -1;", "    end", "  end", "end"),
    // (mfilename in a class's method and in its @-folder's method file, as MATLAB's rows: the file, and the class)
    "@Cl/Cl.m": lines("classdef Cl", "  methods", "    function r = who(obj)", "      r = [mfilename ' ' mfilename('class')];", "    end", "  end", "end"),
    "@Cl/mm.m": lines("function r = mm(obj)", "  r = [mfilename ' ' mfilename('class')];", "end"),
    "+pk/@Pq/Pq.m": lines("classdef Pq", "  properties", "    y = 2", "  end", "end"),
    "+pk/@Pq/twice.m": lines("function r = twice(obj)", "  r = 2 * obj.y;", "end"),
    // (nested packages: a class, an @-folder class and a function, named without parentheses)
    "+aa/+bb/Nc.m": lines("classdef Nc", "  properties", "    v = 3", "  end", "  properties (Constant)", "    K = 9", "  end", "end"),
    "+aa/+bb/@Nf/Nf.m": lines("classdef Nf", "  properties", "    w = 6", "  end", "end"),
    "+aa/+bb/nfun.m": lines("function r = nfun()", "  r = 21;", "end"),
    "Bx.m": lines("classdef Bx", "  properties", "    s = struct('a', 1)", "    c = {1}", "  end", "  methods",
      "    function obj = setA(obj, v)", "      obj.s.a = v;", "    end", "  end", "end"),
    "bump.m": lines("function o = bump(o)", "  o.s.a = 99;", "end"),
    // (an @-folder method file naming itself in a handle: the handle dispatches, so a number reaches the path's myop)
    "@Fh/Fh.m": lines("classdef Fh", "  properties", "    value = 5", "  end", "end"),
    "@Fh/myop.m": lines("function r = myop(obj)", "  r = doWork(obj.value, @myop);", "end"),
    "doWork.m": lines("function r = doWork(v, f)", "  r = f(v);", "end"),
    "myop.m": lines("function r = myop(x)", "  r = 2 * x;", "end"),
    "Hd.m": lines("classdef Hd < handle", "  properties", "    v = 1", "  end", "end"),
    "Ev.m": lines("classdef Ev", "  events", "    Changed", "  end", "end"),
    "En.m": lines("classdef En", "  enumeration", "    Red, Green", "  end", "end"),
    "Va.m": lines("classdef Va", "  properties", "    x (1,1) double = 1", "  end", "end"),
    "Gs.m": lines("classdef Gs", "  properties", "    x = 1", "  end", "  methods", "    function v = get.x(obj)", "      v = 2;", "    end", "  end", "end"),
  });
  const r = run(dir, lines(
    "t = pk.Pt(4); fprintf('pkg|%s %g %g %g\\n', class(t), t.x, t.m(), max(t));",
    "c = Cl; fprintf('mf|%s|%s\\n', c.who(), mm(c));",
    "import pk.*",
    "t2 = Pt(5); fprintf('import|%g\\n', t2.x);",
    "q2 = pk.Pq; fprintf('pkgat|%s|%s\\n', class(q2), mat2str(twice(q2)));",
    "n1 = aa.bb.Nc; n2 = aa.bb.Nc(); n3 = aa.bb.Nf; y = aa.bb.nfun + 1;",
    "fprintf('nestedpkg|%s %g|%s|%s %g|%g|%g\\n', class(n1), n1.v, class(n2), class(n3), n3.w, y, aa.bb.Nc.K);",
    "try, z = aa.bb; fprintf('nsalone|made\\n'); catch e, fprintf('nsalone|%s\\n', e.message), end",
    // (a copy is its own: by assignment, in a cell, as a function's argument, from a method's result)
    "b = Bx; b2 = b; b2.s.a = 5; c = {b}; b.c{1} = 7; b3 = bump(b); b4 = b.setA(3);",
    "fprintf('copies|%g %g %g %g %g %g\\n', b.s.a, b2.s.a, c{1}.c{1}, b.c{1}, b3.s.a, b4.s.a);",
    // (one object indexed as obj(1), assigned into a new variable, and transposed: itself)
    "b5 = Bx; b5(1).s.a = 8; z(1) = b5; bt = b5.'; bc = b5';",
    "fprintf('scalar|%g %g %g %g %s\\n', b5.s.a, b5(1).s.a, z.s.a, bt.s.a, class(bc));",
    "fprintf('selfhandle|%g\\n', myop(Fh));",
    "for k = {'Hd', 'Ev', 'En', 'Va', 'Gs'}, try, feval(k{1}); fprintf('refuse|%s|made\\n', k{1}); catch e, fprintf('refuse|%s|%s\\n', k{1}, e.message), end, end",
    "try, x = [Rect(1, 2) Rect(3, 4)]; fprintf('array|made\\n'); catch e, fprintf('array|refused|%s\\n', e.message), end",
    "try, x = Rect.empty; fprintf('empty|made\\n'); catch e, fprintf('empty|refused|%s\\n', e.message), end",
    "fprintf('mfclass|[%s]\\n', mfilename('class'));",
    // (an end in a named function's arguments, which refers to the index around the call: here a global's, whose
    // index is made first; the call's frame is its lookup)
    "global gq; gq = 1:4; gq(min(end, 2)) = 9; fprintf('endchain|%s|%g\\n', mat2str(gq), gq(max(end - 1, 1)));"));
  assert.equal(r.err, "");
  const got = new Map<string, string[]>();
  for (const l of r.out.split("\n").filter((x) => x.includes("|"))) {
    const [k, ...v] = l.split("|");
    got.set(k === "refuse" ? `refuse ${v[0]}` : k, k === "refuse" ? v.slice(1) : v);
  }
  assert.deepEqual(got.get("pkg"), ["pk.Pt 4 4 -1"]);
  assert.deepEqual(got.get("mf"), ["Cl Cl", "mm Cl"]);
  assert.deepEqual(got.get("import"), ["5"]);
  assert.deepEqual(got.get("pkgat"), ["pk.Pq", "4"]);
  assert.deepEqual(got.get("nestedpkg"), ["aa.bb.Nc 3", "aa.bb.Nc", "aa.bb.Nf 6", "22", "9"]);
  assert.deepEqual(got.get("nsalone"), ["Unrecognized function or variable 'aa.bb'."]);
  assert.deepEqual(got.get("copies"), ["1 5 1 7 99 3"]);
  assert.deepEqual(got.get("scalar"), ["8 8 8 8 Bx"]);
  assert.deepEqual(got.get("selfhandle"), ["10"]);
  // (handle classes and enumerations: test/matlab-fn-classes.test.ts)
  assert.deepEqual(got.get("refuse Hd"), ["made"]);
  assert.match(got.get("refuse Ev")![0], /events can be defined only by a handle class/);
  assert.match(got.get("refuse En")![0], /name one, En\.Red/);
  for (const [k, what] of [["Va", /property validation/], ["Gs", /property get and set methods/]] as [string, RegExp][]) {
    const g = got.get(`refuse ${k}`)!;
    assert.match(g[0], what, k);
    assert.match(g[0], /not supported in Sagebrush yet/, k);
  }
  // (arrays of objects: test/matlab-classdef-arrays.test.ts)
  assert.deepEqual(got.get("array"), ["made"]);
  assert.deepEqual(got.get("empty"), ["made"]);
  assert.deepEqual(got.get("mfclass"), ["[]"]);
  assert.deepEqual(got.get("endchain"), ["[1 9 3 4]", "3"]);
});

test("private methods and private Constant properties: refused outside the class, in either form; allowed in its methods", () => {
  // (MathWorks' method and property attribute pages: Access = private is the class's own methods only)
  // (the class, named by its own methods as `self`: Priv, or pk.Priv in a package)
  const priv = (self: string) => lines("classdef Priv",
      "  properties (Constant, Access = private)", "    hidden = 42", "  end",
      "  properties (Constant)", "    open = 5", "  end",
      "  methods",
      "    function r = inside(obj)", "      r = secret(obj);", "    end",
      "    function r = insideDot(obj)", "      r = obj.secret();", "    end",
      "    function r = ownconst(obj)", `      r = [obj.hidden, ${self}.hidden];`, "    end",
      "    function r = ownconst2(obj)", `      r = ${self}.hidden;`, "    end",
      "    function r = ownstatic(obj)", `      r = ${self}.staticsecret();`, "    end",
      "    function r = viaHandle(obj)", "      h = @secret;", "      r = h(obj);", "    end",
      "    function r = pub(obj)", "      r = 3;", "    end",
      "  end",
      "  methods (Access = private)", "    function r = secret(obj)", "      r = 7;", "    end", "  end",
      "  methods (Static, Access = private)", "    function r = staticsecret()", "      r = 11;", "    end", "  end",
      "end");
  const pf = lines("classdef Pf", "  properties (Access = private)", "    hid = 6", "  end",
    "  methods (Access = private)", "    function r = sec(obj)", "      r = 8;", "    end", "  end", "end");
  const peek = lines("function r = peek(obj)", "  r = [obj.hid, sec(obj), obj.sec()];", "end");
  const dir = tree({
    "Priv.m": priv("Priv"),
    // (the same classes in a package: their own access by their package-qualified names)
    "+pk/Priv.m": priv("pk.Priv"), "+pk/@Pf/Pf.m": pf, "+pk/@Pf/peek.m": peek,
    // (an @-folder's method file is one of the class's methods: the class's access)
    "@Pf/Pf.m": pf, "@Pf/peek.m": peek,
    // (a Constant read through a captured class name: no object is made, so this constructor never runs)
    "Kc.m": lines("classdef Kc", "  properties (Constant)", "    K = 4", "  end", "  methods", "    function obj = Kc()", "      error('constructed');", "    end", "  end", "end"),
  });
  const r = run(dir, lines(
    "p = Priv; q = Pf;",
    "row('inside', @() p.inside()); row('insideDot', @() p.insideDot()); row('ownconst', @() mat2str(p.ownconst()));",
    "row('ownconst2', @() p.ownconst2());",
    "row('ownstatic', @() p.ownstatic()); row('viaHandle', @() p.viaHandle()); row('folder', @() mat2str(peek(q)));",
    "row('pub_fn', @() pub(p)); row('pub_dot', @() p.pub()); row('open_inst', @() p.open); row('open_class', @() Priv.open);",
    "row('private_dot', @() p.secret()); row('private_function', @() secret(p));",
    "row('private_const_instance', @() p.hidden); row('private_const_class', @() Priv.hidden);",
    "row('private_static_instance', @() p.staticsecret()); row('private_static_class', @() Priv.staticsecret());",
    "row('folder_outside_prop', @() q.hid); row('folder_outside_method', @() sec(q));",
    "h = @secret; row('handle_outside', @() h(p));",
    "row('const_in_anon', @() Kc.K);",
    "pp = pk.Priv; pq = pk.Pf;",
    "row('pk_inside', @() pp.inside()); row('pk_insideDot', @() pp.insideDot()); row('pk_ownconst', @() mat2str(pp.ownconst()));",
    "row('pk_ownconst2', @() pp.ownconst2()); row('pk_ownstatic', @() pp.ownstatic()); row('pk_viaHandle', @() pp.viaHandle());",
    "row('pk_folder', @() mat2str(peek(pq))); row('pk_pub', @() pp.pub());",
    "row('pk_private_dot', @() pp.secret()); row('pk_private_function', @() secret(pp)); row('pk_private_const_class', @() pk.Priv.hidden);",
    "row('pk_private_static_class', @() pk.Priv.staticsecret()); row('pk_folder_outside_prop', @() pq.hid); row('pk_handle_outside', @() h(pp));",
  ) + ROW);
  assert.equal(r.err, "");
  const got = new Map(r.out.split("\n").filter((l) => l.includes("|")).map((l) => [l.split("|")[0], l.slice(l.indexOf("|") + 1)] as [string, string]));
  const allowed: Record<string, string> = { inside: "double:7", insideDot: "double:7", ownconst: "[42 42]", ownconst2: "double:42", ownstatic: "double:11",
    viaHandle: "double:7", folder: "[6 8 8]", const_in_anon: "double:4", pub_fn: "double:3", pub_dot: "double:3", open_inst: "double:5", open_class: "double:5",
    pk_inside: "double:7", pk_insideDot: "double:7", pk_ownconst: "[42 42]", pk_ownconst2: "double:42", pk_ownstatic: "double:11",
    pk_viaHandle: "double:7", pk_folder: "[6 8 8]", pk_pub: "double:3" };
  for (const [k, w] of Object.entries(allowed)) assert.equal(got.get(k), w, k);
  const method = "ERROR|MATLAB:class:MethodRestricted|Cannot access method";
  const prop = "ERROR|MATLAB:class:GetProhibited|No public property";
  for (const k of ["private_dot", "private_function", "private_static_instance", "private_static_class", "folder_outside_method", "handle_outside",
    "pk_private_dot", "pk_private_function", "pk_private_static_class", "pk_handle_outside"])
    assert.ok(got.get(k)?.startsWith(method), `${k}: ${got.get(k)}`);
  for (const k of ["private_const_instance", "private_const_class", "folder_outside_prop", "pk_private_const_class", "pk_folder_outside_prop"]) assert.ok(got.get(k)?.startsWith(prop), `${k}: ${got.get(k)}`);
});

test("a handle made before a class loads: called with its object, the method; with a number, the function it was", () => {
  // (the class registry's generation: a resolution made before the class loaded is made again)
  const dir = tree({ ...FILES, "sub/scaleit.m": lines("function r = scaleit(x)", "  r = 'path scaleit';", "end"),
    "Sc.m": lines("classdef Sc", "  properties", "    w = 2", "  end", "  methods", "    function r = scaleit(obj)", "      r = obj.w * 10;", "    end", "  end", "end") });
  const r = run(dir, lines("addpath('sub');", "h = @scaleit;", "fprintf('before|%s\\n', h(3));", "s = Sc;",
    "fprintf('after|%g\\n', h(s));", "fprintf('again|%s\\n', h(3));"));
  assert.equal(r.err, "");
  assert.equal(r.out, "before|path scaleit\nafter|20\nagain|path scaleit\n");
});

test("a namespace's function or class named without parentheses: in an anonymous function, and after clear of a variable of the namespace's name", () => {
  const dir = tree({
    "+aa/top.m": lines("function r = top()", "  r = 7;", "end"),
    "+aa/+bb/nfun.m": lines("function r = nfun()", "  r = 21;", "end"),
    "+aa/+bb/Nc.m": lines("classdef Nc", "  properties", "    v = 3", "  end", "  properties (Constant)", "    K = 9", "  end", "end"),
  });
  const r = run(dir, lines(
    "f = @() aa.top + 1; g = @() aa.bb.nfun + 1; k = @() aa.bb.Nc.K; m = @() class(aa.bb.Nc);",
    "s.a.b = 5; h = @() s.a.b + 1;",
    "fprintf('anon|%g %g %g %s %g\\n', f(), g(), k(), m(), h());",
    // (a variable named like the namespace hides it; cleared, the namespace is found again)
    "aa = 1; clear aa",
    "fprintf('cleared|%g %g %s\\n', aa.bb.nfun, aa.top + 1, class(aa.bb.Nc));",
    "aa.x = 3; fprintf('shadow|%g\\n', aa.x);",
    "try, p = aa.bb.Nc; fprintf('shadowpkg|made\\n'); catch e, fprintf('shadowpkg|%s\\n', e.message), end"));
  assert.equal(r.err, "");
  assert.equal(r.out, "anon|8 22 9 aa.bb.Nc 6\ncleared|21 8 aa.bb.Nc\nshadow|3\nshadowpkg|Unrecognized field name \"bb\".\n");
});

test("a chain on a top-level variable clear may remove: the variable's branch reads it plainly, without _m.val", async () => {
  const { matlabToPython } = await import("../src/matlab");
  const py = matlabToPython(lines("s.a.b = 1; q = 2; clear q", "t = s.a.b + 1;"), "main.m");
  const line = py.split("\n").find((l) => l.trim().startsWith("t = "))!;
  // (one branch runs: the variable's, a plain field read, or the name's, called when it names a function)
  assert.match(line, /\(_m\.field_one\(_m\.field_b\(s, "a"\), "b"\) if /);
  assert.match(line, / else _m\.val\(_m\.field_one\(_m\.field_b\(_m\.fn\("s", True\), "a"\), "b"\)\)\)/);
});

test("immutable properties, a method named at run time, overloaded concatenation, transpose and disp", () => {
  const dir = tree({
    "Im.m": lines("classdef Im", "  properties (SetAccess = immutable)", "    v = 1", "  end", "  methods",
      "    function o = Im(k)", "      if nargin, o.v = k; end", "    end",
      "    function o = chg(o)", "      o.v = 99;", "    end",
      "    function r = scale(o, k)", "      if nargin < 2, k = 1; end", "      r = [10 20] * k * o.v;", "    end", "  end", "end"),
    "Op.m": lines("classdef Op", "  properties", "    t = 'a'", "  end", "  methods",
      "    function o = Op(t)", "      if nargin, o.t = t; end", "    end",
      "    function r = ctranspose(o)", "      r = Op([o.t '''']);", "    end",
      "    function r = horzcat(varargin)", "      r = Op('');", "      for k = 1:nargin, r.t = [r.t '|' varargin{k}.t]; end", "    end",
      "    function r = vertcat(varargin)", "      r = Op('');", "      for k = 1:nargin, r.t = [r.t '/' varargin{k}.t]; end", "    end",
      "    function disp(o)", "      fprintf('<Op %s>\\n', o.t);", "    end", "  end", "end"),
    "Sr.m": lines("classdef Sr", "  properties", "    v = 1", "  end", "  methods", "    function r = subsref(o, s)", "      r = 5;", "    end", "  end", "end"),
  });
  const r = run(dir, lines(
    "o = Im(3); disp(mat2str(o.v)); try, o = o.chg(); catch e, disp(e.message), end, disp(mat2str(o.v))",
    "m = 'scale'; disp(mat2str(o.(m)(2))); disp(mat2str(o.(m))); n = 'v'; disp(mat2str(o.(n)(1)));",
    "a = Op('x'); b = Op('y'); c = a'; disp(c.t); c = [a b a]; disp(c.t); c = [a b; b a]; disp(c.t); c = [a]; disp(c.t);",
    "a", "a;", "format compact", "a", "disp(a)",
    "try, s = Sr; disp(s.v), catch e, disp(e.message), end"));
  assert.equal(r.err, "");
  assert.equal(r.out, lines("3", "Unable to set the 'v' property of class 'Im' because it is read-only.", "3", "[60 120]", "[30 60]", "3",
    "x'", "|x|y|x", "/|x|y/|y|x", "x", "", "a = ", "", "<Op x>", "", "a = ", "<Op x>", "<Op x>",
    "     5"));
});

test("numbers inside cells, structures and sparse matrices keep their class's digits and the format in force", () => {
  const r = run(tree({}), lines(
    "format long", "c = {single(pi)}", "s.a = single(pi)", "x = single([1+2i 1/3])", "format longG", "c = {[1/3 2]}",
    "s.a = pi + 1i", "x = sparse([1/3 1000.5])", "format bank", "x = sparse([1/3 1000.5])", "format rat",
    "x = [1e-5 1e10]", "x = [1/3 0.5 2]", "format short", "c = {[1e-6 1.5]}", "c = {[1.5 2 0]}", "format rat",
    "x = 1e10", "x = [1; 1e10]"));
  assert.equal(r.err, "");
  // (blanks at the end of a line are part of the display: after "s =", and in format rat's columns)
  assert.equal(r.out, lines(
    "", "c =", "", "  1×1 cell array", "", "    {[3.1415927]}", "", "", "s = ", "", "  struct with fields:", "",
    "    a: 3.1415927", "", "", "x =", "", "  1×2 single row vector", "",
    "  1.0000000 + 2.0000000i  0.3333333 + 0.0000000i", "", "", "c =", "", "  1×1 cell array", "",
    "    {[0.333333333333333 2]}", "", "", "s = ", "", "  struct with fields:", "", "    a: 3.14159265358979 + 1i",
    "", "", "x =", "", "  1×2 sparse double row vector (2 nonzeros)", "", "   (1,1)            0.333333333333333",
    "   (1,2)                       1000.5", "", "", "x =", "", "  1×2 sparse double row vector (2 nonzeros)", "",
    "   (1,1)             0.33", "   (1,2)          1000.50", "", "", "x =", "",
    "            1/100000  10000000000       ", "", "", "x =", "", "       1/3            1/2            2       ",
    "", "", "c =", "", "  1×1 cell array", "", "    {[1.0000e-06 1.5000]}", "", "", "c =", "", "  1×1 cell array",
    "", "    {[1.5000 2 0]}", "", "", "x =", "", "10000000000       ", "", "", "x =", "", "          1       ",
    "10000000000       ", ""));
});

test("operators and implicit display keep private methods private; transpose alone; immutable set by the constructor's own statements", () => {
  const dir = tree({
    "Priv.m": lines("classdef Priv", "  properties", "    v = 5", "  end", "  methods", "    function t(o)", "      x = o'; disp(x); x = o.'; disp(x); x = [o o]; disp(x); x = [o;o]; disp(x);", "      y = o", "    end", "  end", "  methods (Access = private)", "    function r = ctranspose(o), r = 41; end", "    function r = transpose(o), r = 42; end", "    function r = horzcat(varargin), r = 43; end", "    function r = vertcat(varargin), r = 44; end", "    function disp(o), fprintf('private disp\\n'); end", "  end", "end"),
    "Half.m": lines("classdef Half", "  methods", "    function r = transpose(o), r = 47; end", "  end", "end"),
    "Existing.m": lines("classdef Existing", "  properties (SetAccess = immutable)", "    v = 1", "  end", "  methods", "    function o = Existing(previous)", "      if nargin, changed = previous.change(); disp(changed.v); end", "      o.v = 7;", "    end", "    function o = change(o), o.v = 99; end", "  end", "end"),
    "Own.m": lines("classdef Own", "  methods", "    function display(o), fprintf('own display\\n'); end", "  end", "end"),
    "@Sig/Sig.m": lines("classdef Sig", "  properties", "    p = 3", "  end", "  methods", "    r = subsref(o, s)", "  end", "end"),
  });
  const r = run(dir, lines(
    "a = Priv(); S = {@() a', @() a.', @() [a a], @() [a;a]};",
    "for k = 1:4, try, S{k}(), catch e, disp(e.message), end, end, try, a, catch e, disp(e.message), end, format compact, a.t();",
    "h = Half(); q = [h h]; disp(size(q')); disp(size(rot90(q))); disp(q.'); disp(class(rot90(rot90(q, -1), 1)));",
    "e = Existing(); disp(e.v); try, q = Existing(e); catch e, disp(e.message), end",
    "x = 5; display(x); y = Own(); display(x); y",
    "try, s = Sig(); disp(s.p), catch e, disp(e.message), end"));
  assert.equal(r.err, "");
  assert.equal(r.out, lines(
    ...["ctranspose", "transpose", "horzcat", "vertcat", "disp"].map((m) => `Cannot access method '${m}' in class 'Priv'.`),
    "    41", "    42", "    43", "    44", "y = ", "private disp", "     2     1", "     2     1", "    47", "Half",
    "     7", "Unable to set the 'v' property of class 'Existing' because it is read-only.",
    "x =", "     5", "x =", "     5", "own display",
    "Sig: overloaded indexing (the method subsref) is not supported in Sagebrush yet."));
});

test("numbers in cells and structures: NaN beside integers, a single's stored bits, complex numbers in scientific formats", () => {
  const r = run(tree({}), lines(
    "format compact", "c = {[1 NaN]}, c = {[NaN 2 Inf]}", "format hex", "v = typecast(uint32(hex2dec('7f801234')), 'single');",
    "c = {v}, s.v = v", "v = single(NaN); disp(num2hex(v)), disp(v)", "format shortE", "c = {1+2i}, s.v = 1+2i",
    "format longE", "c = {single(1+2i)}, c = {1}", "format rat", "x = [1+1e-5i 1e10+1i]"));
  assert.equal(r.err, "");
  const cell = (t: string) => ["c =", "  1×1 cell array", `    {[${t}]}`], struct = (t: string) => ["s = ", "  struct with fields:", "", `    v: ${t}`];
  assert.equal(r.out, lines(
    ...cell("1 NaN"), ...cell("NaN 2 Inf"), ...cell("7f801234"), ...struct("7f801234"), "ffc00000", "   ffc00000",
    ...cell("1.0000e+00 + 2.0000e+00i"), ...struct("1.0000e+00 + 2.0000e+00i"), ...cell("1.0000000e+00 + 2.0000000e+00i"), ...cell("1"),
    "x =", "            1        +    1/100000i  10000000000        +    1i       "));
});

test("a class's own subsref and subsasgn: called outside the class (refused in built-ins and for), built-in indexing in the class's methods", () => {
  const dir = tree({
    "Rd.m": lines("classdef Rd", "  properties", "    v = 1", "    q = [1 2 3]", "  end", "  properties (Access = private)", "    h = 9", "  end", "  methods", "    function o = Rd(x)", "      if nargin, o.v = x; end", "    end", "    function r = subsref(o, s)", "      r = 55;", "    end", "    function r = twice(o), r = 2 * o(1).v; end", "    function r = priv(o), n = 'h'; r = o.(n); end", "    function r = other(o, p), r = p.v; end", "    function r = lastq(o), r = o(end).q(end); end", "    function o = two(o), o(2) = Rd(7); end", "    function r = sumv(o), r = 0; for k = 1:numel(o), r = r + o(k).v; end, end", "  end", "  methods (Static)", "    function r = st(), r = 3; end", "  end", "end"),
    "Wr.m": lines("classdef Wr", "  properties", "    v = 1", "    q = [1 2 3]", "  end", "  methods", "    function o = Wr(x)", "      if nargin, o.v = x; end", "    end", "    function o = subsasgn(o, s, x)", "      o = 77;", "    end", "    function o = in(o)", "      o(1).v = 5; o.q(end + 1) = 8; o(3) = Wr(6); o(2) = []; o(1, 1) = Wr(4);", "    end", "    function b = other(o, b), b = b.v; end", "  end", "end"),
  });
  const reads = ["o.v", "o(1)", "o(1).v", "s.o.v", "s.o(1)", "c{1}.v", "o.twice()", "a.twice()", "a.twice", "o.('v')", "o(end)", "a(2).v", "[a.v]", "a([1 2])", "arrayfun(@(x) 1, o)", "repmat(o, 1, 2)", "h(a)", "num2cell(a)", "w.other(o)"];
  const writes = ["w.v = 3;", "w(1) = w;", "w(2) = w;", "w(1).v = 4;", "w(2).v = 4;", "w.q(end + 1) = 4;", "w(1) = [];", "t.w.v = 4;", "t.w(2) = w;", "[w.v, z] = deal(1, 2);", "n1(1) = w;", "n2 = []; n2(2) = w;"];
  const r = run(dir, lines(
    "h = @flip; o = Rd(4); w = Wr(2); s.o = o; c = {o}; t.w = w; a = two(o);",
    // (in the methods; static methods; what indexes nothing; a class with subsref alone is assigned to as any other)
    "disp(twice(o)), disp(priv(o)), disp(lastq(o)), disp(Rd.st), disp(Rd.st()), disp(size(a)), disp(sumv(a)), disp(class(a))",
    "x = in(w); disp(size(x)), disp(class(x)), disp(size([a a])), disp(size(a')), disp(isequal(o, o)), disp(w.v), disp(w.q(end))",
    "o.v = 12; o(2) = Rd(5); o(2).v = 6; disp(sumv(o)), o(1) = []; disp(sumv(o)), disp(size(repmat(w, 1, 2)))",
    "o = Rd(4);",
    ...reads.map((e) => `try, x = ${e}; disp(x), catch e, disp(e.message), end`),
    "try, for x = a, disp('no refusal'), end, catch e, disp(e.message), end",
    ...writes.map((e) => `w = Wr(2); t.w = w; try, ${e} disp(${/^(t\.w|n1|w|\[w)/.exec(e)?.[1].replace("[", "") ?? "0"}), catch e, disp(e.message), end`)));
  assert.equal(r.err, "");
  const no = (c: string, m: string) => `${c}: overloaded indexing (the method ${m}) is not supported in Sagebrush yet.`;
  assert.equal(r.out, lines("     8", "     9", "     3", "     3", "     3", "     1     2", "    11", "Rd",
    "     1     2", "Wr", "     1     4", "     2     1", "   1", "     2", "     3", "    18", "     6", "     1     2",
    ...reads.map((e) => /arrayfun|repmat|h\(a\)|num2cell/.test(e) ? no("Rd", "subsref") : e === "[a.v]" ? "Too many output arguments." : "    55"), no("Rd", "subsref"),
    // (into an x that is [] already: MathWorks' pages speak only of a new x)
    ...writes.map((e) => e.startsWith("n2") ? "Wr: overloaded indexing (the method subsasgn) of [] or of a new field is not supported in Sagebrush yet." : "    77")));
});

test("overloaded indexing, outside the class and inside it: callbacks, empty arrays, helpers of a method's file, braces, compound indexing", () => {
  const trap = (name: string, ...methods: string[]) => lines(`classdef ${name}`, "  properties", "    v = 7", "  end", "  methods",
    "    function r = subsref(o, s), error('read trap'); end", "    function o = subsasgn(o, s, x), error('write trap'); end", ...methods, "  end", "end");
  const dir = tree({
    "Trap.m": trap("Trap", "    function r = loopSum(o), r = 0; for x = o, r = r + x.v; end, end"),
    "Grow.m": lines("classdef Grow", "  properties", "    v = 0", "  end", "  methods",
      "    function o = Grow(x), if nargin, o.v = x; else, o = outside(o); end, end",
      "    function o = subsasgn(o, s, x), error('write trap'); end", "    function a = growIt(o), a = o; a(2) = o; a(4) = o; end", "  end", "end"),
    // (a private property, written by a function the constructor calls while a method's assignment fills a gap)
    "Sec.m": lines("classdef Sec", "  properties (Access = private)", "    h = 0", "  end", "  methods",
      "    function o = Sec(x), if nargin, o.h = x; else, o = setsec(o); end, end", "    function a = grow1(o), a = o; a(3) = o; end",
      "    function s = grow2(o), s.k = o; s.k(3) = o; end", "    function c = grow3(o), c = {o}; c{1}(3) = o; end", "  end", "end"),
    "setsec.m": lines("function o = setsec(o)", "  o.h = 11;", "end"),
    "outside.m": lines("function o = outside(o)", "  o.v = 11;", "end"),
    "@Fold/Fold.m": trap("Fold", "    function r = see(o), r = o(1).v; end"),
    "@Fold/rd.m": lines("function r = rd(o)", "  r = [o(1).v, o.v];", "end"),
    "@Fold/rh.m": lines("function r = rh(o)", "  r = help1(o);", "end", "function r = help1(o)", "  r = o(1).v;", "end"),
    "@Fold/wr.m": lines("function o = wr(o)", "  o(1).v = 12; o(1) = o;", "end"),
    "@Fold/wh.m": lines("function o = wh(o)", "  o = help2(o);", "end", "function o = help2(o)", "  o.v = 12;", "end"),
    "@Priv/Priv.m": lines("classdef Priv", "  properties (Access = private)", "    h = 9", "  end", "end"),
    "@Priv/hid.m": lines("function r = hid(o)", "  r = help3(o);", "end", "function r = help3(o)", "  n = 'h'; r = [o.h o.(n)];", "end"),
  });
  const tries = ["a = growIt(Grow(4));", "t = Trap.empty; x = [t.v];", "s.e = Trap.empty; x = [s.e.v];", "grow1(Sec(1));", "grow2(Sec(1));", "grow3(Sec(1));", "for x = Trap.empty(1, 0), end;", "x = rh(Fold());", "x = wh(Fold());",
    "x = o{1};", "o{1} = 1;", "o{1}.v = 1;", "x = a.v(1);", "a.v = 1;", "a(1).v = 1;", "a.v(2) = 1;", "x = a(1).v;", "[a.v] = deal(1, 2);"];
  const r = run(dir, lines("o = Trap(); a = [o o]; disp(loopSum(a)), f = Fold(); disp(rd(f)), disp(see(wr(f))), disp(hid(Priv()))",
    ...tries.map((e) => `try, ${e} disp('no refusal'), catch e, disp(e.message), end`)));
  assert.equal(r.err, "");
  const no = (c: string, m: string) => `${c}: overloaded indexing (the method ${m}) is not supported in Sagebrush yet.`;
  const S = "Unable to set the 'h' property of class 'Sec' because it is read-only.";
  const R = "read trap", W = "write trap";
  const none = "Trap: overloaded indexing (the method subsref) where the number of values isn't clear is not supported in Sagebrush yet.";
  const several = "Trap: overloaded indexing (the method subsasgn) where several values are selected is not supported in Sagebrush yet.";
  assert.equal(r.out, lines("    14", "     7     7", "    12", "     9     9",
    W, none, none, S, S, S, no("Trap", "subsref"), "no refusal", "no refusal", R, W, W, R, several, W, W, R, several));
});

test("overloaded indexing: a built-in that is loaded late (repelem) refuses such objects too, and others work as before", () => {
  const dir = tree({
    "R.m": lines("classdef R", "  properties", "    v = 1", "  end", "  methods", "    function o = R(x)", "      if nargin, o.v = x; end", "    end", "    function r = subsref(o, s), r = 55; end", "  end", "end"),
  });
  const no = "R: overloaded indexing (the method subsref) is not supported in Sagebrush yet.";
  // (each in a process of its own: the first load of the module decides)
  for (const first of ["h = height([1 2]);", "[x, y] = meshgrid(1:2);", "u = repelem([1 2], 2);", "s = sparse([1 0 2]);", "s = 1;"]) {
    const r = run(dir, lines("a = [R(1) R(2)];", first, "try, u = repelem(a, 2); disp('no refusal'), catch e, disp(e.message), end", "disp(repelem([1 2], 1, 2))"));
    assert.equal(r.err, "");
    assert.equal(r.out, lines(no, "     1     1     2     2"), first);
  }
  // (the modules loaded before the class, and handles made before it)
  for (const first of ["u = repelem([1 2], 2); s = sparse([1 0 2]);", "s = sparse([1 0 2]);", "s = sparse([1 0 2]); g = height([1 2]);", "g = 1;"]) for (const then of ["g = 1;", "g = height([1 2]);", "s = sparse([1 0 2]);"]) {
    const r = run(dir, lines(`f = @repelem; ${first}`, `a = [R(1) R(2)]; ${then}`, "try, u = repelem(a, 2); disp('no refusal'), catch e, disp(e.message), end", "try, u = f(a, 2); disp('no refusal'), catch e, disp(e.message), end",
      "try, u = f(R(1), 2); disp('no refusal'), catch e, disp(e.message), end", "disp(repelem([1 2], 1, 2)), disp(f([1 2], 1, 2))"));
    assert.equal(r.err, "");
    assert.equal(r.out, lines(no, no, no, "     1     1     2     2", "     1     1     2     2"), `${first} ${then}`);
  }
});

test("a private property read by a computed name, obj.(name), in the class's own code: && and ||, conditions, arithmetic", () => {
  const dir = tree({
    "Guard.m": lines("classdef Guard", "  properties (Access = private)", "    flag = true", "    n = 3", "  end", "  methods",
      "    function r = check(obj, name)", "      r = [obj.(name) && true, false || obj.(name), obj.flag && obj.(name)];", "      if ~obj.(name), r = 0; end", "    end",
      "    function r = sums(obj, name)", "      r = [obj.(name) + 1, 2 * obj.(name), -obj.(name), obj.n + obj.(name)];", "    end", "  end", "end"),
  });
  const r = run(dir, lines("g = Guard(); disp(g.check('flag')), disp(g.sums('n'))",
    "try, x = g.('flag') && true; catch e, disp(e.message), end", "try, x = g.('n') + 1; catch e, disp(e.message), end"));
  assert.equal(r.err, "");
  assert.equal(r.out, lines("   1   1   1", "     4     6    -3     6", "No public property 'flag' for class 'Guard'.", "No public property 'n' for class 'Guard'."));
});

test("a method without outputs called as a statement by its name alone: a.inc, s.a.inc, a static method, an array's", () => {
  const dir = tree({
    "Acc.m": lines("classdef Acc < handle", "  properties, n = 0; end", "  methods",
      "    function inc(o), for k = 1:numel(o), o(k).n = o(k).n + 1; end, end",
      "    function twice(o), o.inc; o.inc, end",
      "    function r = val(o), r = o.n; end",
      "    function varargout = vv(o), o.n = o.n + 10; if nargout, varargout{1} = 5; end, end",
      "  end", "  methods (Static)", "    function hello, disp('hello'), end", "  end", "end"),
  });
  const r = run(dir, lines("a = Acc; a.inc; a.inc, disp(a.n)", "s.a = Acc; s.a.inc; s.a.inc, disp(s.a.n)", "a.twice; disp(a.n)", "a.vv; disp(a.n)",
    "m = 'inc'; a.(m); disp(a.n)", "Acc.hello; Acc.hello", "b = [Acc Acc]; b.inc; disp([b.n])", "a.val", "a.val; disp(ans)",
    "try, x = a.inc; catch e, disp(e.message), end", "disp(a.n)"));
  assert.equal(r.err, "");
  assert.equal(r.out, lines("     2", "     2", "     4", "    14", "    15", "hello", "hello", "     1     1", "", "ans =", "", "    15", "", "    15", "Too many output arguments.", "    16"));
});

test("pause, more and profile do nothing here, and don't stop a program", () => {
  const r = run(tree({}), lines("more off", "profile on", "for k = 1:3, plot(1:k); drawnow; pause(0.1); end", "pause(0), profile off, disp(k), close all"));
  assert.equal(r.err, "");
  // (each turn's figure is shown)
  assert.equal(r.out.match(/^Plot: line/gm)?.length, 3);
  assert.ok(r.out.endsWith("     3\n"), r.out);
});
