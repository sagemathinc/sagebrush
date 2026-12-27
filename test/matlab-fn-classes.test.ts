import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Handle classes, inheritance, events, enumerations and metaclass objects (lib/_matlab_classdef.py,
// lib/_matlab_fn/language_classes.py). What is expected follows the rules of MathWorks' pages of these functions and classes.

const cli = join(__dirname, "..", "src", "cli.js");
const lines = (...ls: string[]) => ls.join("\n") + "\n";

const FILES: Record<string, string> = {
  "Tank.m": lines("classdef Tank < handle", "  properties", "    Level = 2", "    Next", "  end",
    "  properties (SetObservable)", "    Temp = 10", "  end", "  properties (SetObservable, AbortSet)", "    Mode = 1", "  end",
    "  properties (SetAccess = private)", "    Log = {}", "    Kid", "  end", "  events", "    Low, Full", "  end",
    "  events (NotifyAccess = private)", "    Own", "  end", "  methods",
    "    function o = Tank(v)", "      if nargin, o.Level = v; end", "    end",
    "    function drain(o, k)", "      o.Level = o.Level - k; o.Log{end+1} = k;", "      if o.Level < 1, notify(o, 'Low'); end", "    end",
    "    function fill(o)", "      o.notify('Full', Amount(100));", "    end",
    "    function own(o), notify(o, 'Own'); end", "    function adopt(o), o.Kid = [Tank(1) Tank(2)]; end",
    "    function seen(o, p, e), fprintf('%s %s %d\\n', p.Name, e.EventName, e.AffectedObject == o); end", "  end", "end"),
  "Amount.m": lines("classdef (ConstructOnLoad) Amount < event.EventData", "  properties", "    N", "  end", "  methods",
    "    function d = Amount(n), d.N = n; end", "  end", "end"),
  "Shape.m": lines("classdef (Abstract) Shape", "  properties", "    Name = 'shape'", "    Mate = Tank(8)", "  end", "  properties (Access = protected)", "    k = 3", "  end",
    "  properties (SetAccess = immutable)", "    Im = 1", "  end", "  properties (Access = {?Friend, ?Tank})", "    f = 77", "  end", "  methods",
    "    function s = Shape(n)", "      if nargin, s.Name = n; end", "      fprintf('[Shape %d]', nargin);", "    end",
    "    function r = describe(s), r = sprintf('%s of %g', s.Name, area(s)); end", "  end",
    "  methods (Sealed)", "    function r = fixed(s), r = 1; end", "  end", "  methods (Abstract)", "    a = area(s)", "  end", "end"),
  "Sq.m": lines("classdef Sq < Shape", "  properties", "    Side = 1", "  end", "  methods",
    "    function s = Sq(a)", "      s@Shape('square');", "      s.Side = a;", "    end", "    function a = area(s), a = s.Side^2; end",
    "    function r = describe(s), r = [describe@Shape(s) sprintf(', k %d', s.k)]; end", "  end", "end"),
  "Big.m": lines("classdef Big < Sq", "  methods", "    function s = Big(a), s = s@Sq(a * 10); end", "  end", "end"),
  "Plain.m": lines("classdef Plain < Shape", "  methods", "    function a = area(s), a = 0.5; end", "  end", "end"),
  "Quiet.m": lines("classdef Quiet < Shape", "  methods", "    function s = Quiet(a), s.Name = a; end", "    function a = area(s), a = 7; end", "  end", "end"),
  "Friend.m": lines("classdef Friend", "  methods", "    function r = peek(o, s), r = s.f; end", "  end", "end"),
  "Gear.m": lines("classdef Gear", "  enumeration", "    Low (1), Mid (2)", "    High (5)", "  end", "  properties", "    Ratio", "  end", "  methods",
    "    function g = Gear(r), g.Ratio = r; end", "    function tf = fast(g), tf = g == Gear.High; end", "  end", "end"),
  "Lamp.m": lines("classdef Lamp < handle", "  enumeration", "    On, Off", "  end", "  properties", "    n = 0", "  end", "end"),
  "+pk/Base.m": lines("classdef Base", "  properties", "    B = 1", "  end", "end"),
  "+pk/Der.m": lines("classdef Der < pk.Base", "  properties (Constant)", "    C = 6", "  end", "end"),
  "hold1.m": lines("function hold1(t)", "  lh = event.listener(t, 'Low', @(s, e) disp('held'));", "  t.drain(100);", "end"),
  // (refused, or MATLAB's errors)
  "BadIf.m": lines("classdef BadIf < pk.Base", "  methods", "    function o = BadIf(a)", "      if a, o@pk.Base(); end", "    end", "  end", "end"),
  "BadDel.m": lines("classdef BadDel < handle", "  methods", "    function delete(o), disp bye, end", "  end", "end"),
  "BadAcc.m": lines("classdef BadAcc < Plain", "  methods (Access = private)", "    function a = area(s), a = 1; end", "  end", "end"),
  "BadSeal.m": lines("classdef BadSeal < Plain", "  methods", "    function a = fixed(s), a = 2; end", "  end", "end"),
  "BadProp.m": lines("classdef BadProp < pk.Base", "  properties", "    B = 2", "  end", "end"),
  "BadEnum.m": lines("classdef BadEnum < Gear", "end"),
  "BadInt.m": lines("classdef BadInt < int32", "  enumeration", "    A (1)", "  end", "end"),
  "BadSup.m": lines("classdef BadSup < NoSuchClass", "end"),
};

function run(...src: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-classes-"));
  for (const [rel, text] of Object.entries(FILES)) {
    mkdirSync(join(dir, rel, ".."), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  // (each entry a line of its own: t('...') prints an expression, x('...') an error's message)
  writeFileSync(join(dir, "main.m"), "format compact\n" + lines(...src));
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
  return { out: r.stdout.trimEnd().split("\n"), err: r.stderr };
}
const show = (...es: string[]) => es.map((e) => `disp(mat2str(${e}))`);
const fails = (s: string) => `try, ${s}; disp('no error'), catch e, disp(e.message), end`;

test("handle objects: shared by assignment, in cells, structs, arrays and properties; ==, isequal, isvalid, delete", () => {
  const r = run(
    "t = Tank(5); u = t; u.Level = 7; c = {t}; c{1}.Level = c{1}.Level + 1; s.h = t; s2 = s; s2.h.Level = s.h.Level * 2;",
    ...show("t.Level", "t == u", "t ~= u", "Tank(3) == Tank(3)", "isequal(Tank(3), Tank(3))", "isequal(Tank(3), Tank(4))", "t == 3", "isa(t, 'handle')"),
    "a = Tank(1); b = Tank(1); a.Next = b; b.Next = a; a.Next.Next.Next.Level = 1;", ...show("isequal(a, b)"),
    "v = [a b]; q = v(2); q.Level = 9; v(1).Level = 4; v(end+1) = t;", ...show("[b.Level a.Level]", "v == a", "isvalid(v)"),
    "delete(v(2))", ...show("isvalid(b)", "isvalid(v)"), "b", fails("b.Level"), fails("b.Level = 1"), fails("w = a; w(6) = a"),
    // (obj.Kid is read-only outside, the objects it holds are not)
    "a.adopt(); a.Kid(2).Level = 30;", ...show("[a.Kid.Level]"), fails("a.Kid = 3"),
    "f = @a.drain; f(3);", ...show("a.Level", "a.Log{1}"), fails("handle_a = a < b"));
  assert.equal(r.err, "");
  assert.deepEqual(r.out, ["16", "true", "false", "false", "true", "false", "false", "true", "true", "[9 4]", "[true false false]", "[true true true]",
    "false", "[true false true]", "b = ", "  handle to deleted Tank", "Invalid or deleted object.", "Invalid or deleted object.",
    "Tank: growing an array of handles by more than the elements assigned is not supported in Sagebrush yet.",
    "[1 30]", "Unable to set the 'Kid' property of class 'Tank' because it is read-only.", "1", "3",
    "Undefined function 'lt' for input arguments of type 'Tank'."]);
});

test("inheritance: constructors, method@Super, abstract classes, access, defaults that are one object, packages", () => {
  const r = run(
    "s = Sq(3); fprintf('\\n%s\\n', s.describe());", "b = Big(2); fprintf('\\n%s\\n', describe(b)); s",
    // (without a constructor the arguments are the superclass's; without a call, it gets none)
    "p = Plain('named'); q = Quiet('mine'); fprintf('\\n%s, %s\\n', p.describe(), q.describe());",
    ...show("isa(b, 'Shape')", "isa(b, 'Plain')", "s.Mate == b.Mate"), "x = s; x.Side = 8;", ...show("s.Side", "peek(Friend, s)"),
    fails("Shape()"), fails("s.k"), fails("s.f"), fails("s.Im = 3"),
    "d = pk.Der;", ...show("[d.B d.C pk.Der.C]"), "disp(strjoin(superclasses(b)', ' ')), superclasses('Tank')");
  assert.equal(r.err, "");
  assert.deepEqual(r.out, ["[Shape 1]", "square of 9, k 3", "[Shape 1]", "square of 400, k 3", "s = ", "  Sq with properties:", "", "    Side: 3", "    Name: 'square'",
    "    Mate: [1×1 Tank]", "      Im: 1", "[Shape 1][Shape 0]", "named of 0.5, mine of 7", "true", "false", "true", "3", "77",
    "Class 'Shape' is abstract (it leaves 'area' undefined): it can't be instantiated.", "No public property 'k' for class 'Sq'.",
    "No public property 'f' for class 'Sq'.", "Unable to set the 'Im' property of class 'Sq' because it is read-only.",
    "[1 6 6]", "Sq Shape", "", "Superclasses for class Tank:", "", "    handle"]);
});

test("class definitions that are errors or not supported yet stop with their reason", () => {
  const bad: [string, RegExp][] = [["BadIf", /can't be called inside a loop, an if/], ["BadDel", /own delete method .* not supported/], ["BadAcc", /with the access it has in the superclass/],
    ["BadSeal", /which is Sealed/], ["BadProp", /already been defined in the superclass 'pk.Base'/], ["BadEnum", /'Gear' is sealed/],
    ["BadInt", /superclass int32 is not supported/], ["BadSup", /superclass 'NoSuchClass'/]];
  const r = run(...bad.map(([n]) => `try, ${n}(1); disp('made'), catch e, disp(['#' strrep(e.message, newline, ' ')]), end`));
  const got = r.out.join("\n").split("#").slice(1);
  assert.equal(got.length, bad.length, r.out.join("\n"));
  bad.forEach(([n, what], k) => assert.match(got[k], what, n));
});

test("events: addlistener, notify, event data, Enabled, Recursive, properties' listeners, errors in a callback, access", () => {
  const r = run(
    "t = Tank(5); lh = addlistener(t, 'Low', @(s, e) fprintf('low %g %s %d\\n', s.Level, e.EventName, e.Source == t));",
    "t.drain(4.5); addlistener(t, 'Full', @(s, e) disp(e.N)); t.fill();", ...show("event.hasListener(t, 'Low')", "event.hasListener([t Tank], 'Full')"),
    "lh.Enabled = false; t.drain(1);", ...show("event.hasListener(t, 'Low')"), "delete(lh)", ...show("isvalid(lh)"),
    "addlistener(t, 'Temp', 'PreSet', @(p, e) fprintf('was %d\\n', e.AffectedObject.Temp)); addlistener(t, 'Temp', 'PostSet', @t.seen);",
    "t.Temp(2) = 5; addlistener(t, 'Mode', 'PostSet', @t.seen); t.Mode = 1; t.Mode = 2;",
    "u = Tank(1); addlistener(u, 'Low', @(s, e) s.drain(1)); addlistener(u, 'Low', @(s, e) error('oops')); addlistener(u, 'Low', @(s, e) disp('after')); u.drain(1);", ...show("u.Level"),
    "addlistener(u, 'Own', @(~, ~) disp('own')); u.own();", fails("notify(u, 'Own')"), fails("notify(u, 'Nope')"), fails("addlistener(u, 'Nope', @(s, e) 1)"),
    fails("addlistener(u, 'Level', 'PostSet', @(s, e) 1)"), fails("addlistener(u, 'Temp', 'PreGet', @(s, e) 1)"), fails("addlistener(3, 'Low', @(s, e) 1)"),
    fails("notify(u, 'Low', 3)"), fails("addlistener(u, 'ObjectBeingDestroyed', @(s, e) 1)"), "disp(strjoin(events(u)', ' '))");
  // (u's first callback drains it again: the first two listeners don't run in themselves, the third does)
  assert.match(r.err, /callback for event Low defined for class Tank:\noops/);
  assert.deepEqual(r.out, ["low 0.5 Low 1", "   100", "true", "[true false]", "false", "false", "was 10", "Temp PostSet 1", "Mode PostSet 1", "after", "after", "-1", "own",
    "Event 'Own' of class 'Tank': its NotifyAccess does not include this code.", "Event 'Nope' is not defined for class 'Tank'.",
    "Event 'Nope' is not defined for class 'Tank'.", "addlistener: the property 'Level' of class 'Tank' is not SetObservable.",
    "addlistener: PreGet listeners are not supported in Sagebrush yet.", "Undefined function 'addlistener' for input arguments of type 'double'.",
    "notify: the event data must be an object of a class derived from event.EventData.",
    "addlistener: ObjectBeingDestroyed listeners are not supported in Sagebrush yet.", "Low Full Own ObjectBeingDestroyed"]);
});

test("event.listener: called while the workspace holds it; refused when that can't be told", () => {
  const r = run("t = Tank(5); lh = event.listener(t, 'Low', @(s, e) disp('held')); t.drain(6); s.a = {lh}; clear lh; t.drain(1); clear s", fails("t.drain(1)"),
    "t = Tank(5);", fails("hold1(t)"), "t = Tank(5); lh = event.listener({t}, \"Low\", @(s, e) disp('cell')); lh.Recursive, t.drain(6);");
  assert.equal(r.err, "");
  assert.equal(r.out.filter((l) => l === "held").length, 2);
  assert.equal(r.out.filter((l) => /^Sagebrush cannot tell whether a variable still holds a listener/.test(l)).length, 2);
  assert.deepEqual(r.out.slice(-4), ["ans =", "  logical", "   0", "cell"]);
});

test("enumerations: members, text, switch, arrays, enumeration, display", () => {
  const r = run("g = Gear.Mid", "s.g = g", "a = [Gear.Low Gear.High 'Mid']", "enumeration Gear", "[m, n] = enumeration(g);",
    ...show("g.Ratio", "g.fast", "g == Gear.Mid", "g ~= 'Mid'", "a == \"Mid\"", "a == g", "size(m)", "isenum(g)", "isenum('Mid')", "isequal(g, 'Mid')", "isequal(m, [Gear.Low; g; Gear.High])",
      "char(g)", "strcmp(a, 'High')", "strcmp(g, Gear.Mid)", "Gear('High').Ratio", "size(Gear({'Low'; 'Mid'}))"),
    "disp(strjoin(n', ' ')), disp(strjoin(string(a)))",
    "switch g, case Gear.Low, disp('low'), case {Gear.High, Gear.Mid}, disp('high or mid'), end", "switch g, case 'High', disp('high'), case 'Mid', disp('mid'), end",
    "z = Gear.High; z(3) = g;", ...show("[z.Ratio]"), "Lamp.On.n = 4;", "clear Lamp; p = Lamp.On; p.n = 5;", ...show("Lamp.On.n", "p == Lamp.On", "p == Lamp.Off"),
    fails("Gear('Nope')"), fails("Gear(1)"), fails("g.Ratio = 3"), fails("g == 'Nope'"), fails("disp({g})"), fails("enumeration('Tank')"), fails("Gear.Nope"));
  assert.equal(r.err, "");
  assert.deepEqual(r.out, ["g = ", "  Gear enumeration", "", "    Mid", "s = ", "  struct with fields:", "", "    g: Mid", "a = ", "  1×3 Gear enumeration array", "", "    Low    High    Mid", "",
    "", "Enumeration members for class 'Gear':", "", "    Low", "    Mid", "    High", "", "2", "false", "true", "false", "[false false true]", "[false false true]", "[3 1]", "true", "false",
    "true", "true", "'Mid'", "[false true false]", "false", "5", "[2 1]", "Low Mid High", "Low High Mid", "high or mid", "mid", "[5 1 2]", "5", "true", "false",
    "'Nope' is not a member of the enumeration 'Gear' (Sagebrush looks for the exact name).", "Sagebrush does not make a member of the enumeration 'Gear' from this: name one, Gear.Low or Gear('Low').",
    "You cannot set the read-only property 'Ratio' of Gear.", "'Nope' is not a member of the enumeration 'Gear' (Sagebrush looks for the exact name).",
    "Sagebrush does not display an enumeration member in a cell array yet.", "enumeration: 'Tank' is not an enumeration class.",
    "The class Gear has no Constant property or Static method named 'Nope'."]);
});

test("metaclass objects: ?Name, metaclass, findprop, and the relations between classes", () => {
  const r = run("m = ?Big; k = metaclass(Tank); f = @() ?pk.Der;", ...show("class(m)", "m.Name", "m.Abstract", "m.SuperclassList.Name", "f().Name", "m == ?Big", "m == ?Sq",
    "m < ?Shape", "m < ?Big", "m <= ?Big", "?Shape > m", "?Shape >= ?Tank", "k <= ?handle"),
    "disp(strjoin({k.PropertyList.Name})), disp(strjoin({k.EventList.Name}))", "e = ?Gear; disp(strjoin({e.EnumerationMemberList.Name}))",
    "p = findprop(Tank, 'Log');", ...show("p.Name", "p.SetAccess", "p.GetAccess", "p.HasDefault", "p.SetObservable", "p.DefiningClass.Name", "size(findprop(Tank, 'zz'))", "class(findprop(Tank, \"zz\"))"),
    fails("p.SetAccess = 1"), fails("p.Description"), fails("disp(p)"), fails("x = ?Nope"), fails("findprop(containers.Map, 'Count')"), fails("findprop(3, 'a')"), fails("metaclass(3)"),
    // (the operators on numbers are as before)
    ...show("1 < 2", "[1 5] >= 3"));
  assert.equal(r.err, "");
  assert.deepEqual(r.out, ["'matlab.metadata.Class'", "'Big'", "false", "'Sq'", "'pk.Der'", "true", "false", "true", "false", "true", "true", "false", "true",
    "Level Next Temp Mode Log Kid", "Low Full Own ObjectBeingDestroyed", "Low Mid High", "'Log'", "'private'", "'public'", "true", "false", "'Tank'", "[0 1]", "'matlab.metadata.Property'",
    "Unable to set the 'SetAccess' property of class 'matlab.metadata.Property' because it is read-only.",
    "matlab.metadata.Property's property Description is not supported in Sagebrush yet.",
    "Sagebrush does not display a matlab.metadata.Property object yet: name one of its properties, such as Name.",
    "Sagebrush has no metaclass object for 'Nope': no class file defines it.", "findprop of a containers.Map object is not supported in Sagebrush yet.",
    "Undefined function 'findprop' for input arguments of type 'double'.", "metaclass of a value of class 'double' is not supported in Sagebrush yet.", "true", "[false true]"]);
});

test("an object array's method notifies its class's private event; an enumeration class is sealed", () => {
  const dir = mkdtempSync(join(tmpdir(), "matlab-classes-"));
  writeFileSync(join(dir, "Bell.m"), lines("classdef Bell < handle", "events (NotifyAccess = private)", "Ping", "end", "methods",
    "function ring(o), o.notify('Ping'); end", "end", "end"));
  writeFileSync(join(dir, "Hue.m"), lines("classdef Hue", "enumeration", "Red, Blue", "end", "end"));
  writeFileSync(join(dir, "main.m"), lines("v = [Bell Bell]; L = addlistener(v, 'Ping', @(~, ~) disp('ping')); ring(v), v.ring()",
    "try, v.notify('Ping'), catch e, disp('no access'), end", "k = ?Hue; disp([k.Enumeration k.Sealed]), k = ?Bell; disp([k.Enumeration k.Sealed])"));
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.stdout + r.stderr, lines("ping", "ping", "ping", "ping", "no access", "   1   1", "   0   0"));
});
