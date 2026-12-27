import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// ?Name of MATLAB's own classes, findobj of metaclass objects (lib/_matlab_fn/language_classes.py), and
// matlab.metadata.abstractDetails (language_abstract.py). What is expected follows MathWorks' pages of the classes and functions.

const cli = join(__dirname, "..", "src", "cli.js");
const lines = (...ls: string[]) => ls.join("\n") + "\n";

const FILES: Record<string, string> = {
  "+paint/Tool.m": lines("classdef Tool < handle", "  properties (Abstract)", "    Hue", "  end", "  properties (Abstract, SetAccess = protected)", "    Wid", "  end",
    "  methods (Abstract)", "    r = spin(o)", "  end", "  methods (Abstract, Access = protected, Hidden)", "    halt(o)", "  end", "end"),
  "Brush.m": lines("classdef Brush < paint.Tool", "  properties", "    Hue = 3", "  end", "  methods", "    function r = spin(o), r = 1; end", "  end",
    "  methods (Abstract)", "    r = flip9(o)", "  end", "end"),
  "Solid.m": lines("classdef Solid", "  properties", "    A = 1", "  end", "end"),
  "Listy.m": lines("classdef Listy", "  methods (Abstract, Access = {?Solid})", "    go(o)", "  end", "end"),
};

function run(...src: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-abstract-"));
  for (const [rel, text] of Object.entries(FILES)) {
    mkdirSync(join(dir, rel, ".."), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  writeFileSync(join(dir, "main.m"), "format compact\n" + lines(...src));
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
  return { out: r.stdout.trimEnd().split("\n"), err: r.stderr };
}
const show = (...es: string[]) => es.map((e) => `disp(mat2str(${e}))`);
const fails = (s: string) => `try, ${s}; disp('no error'), catch e, disp(e.message), end`;

test("?Name of MATLAB's own classes, and findobj of metaclass objects", () => {
  const r = run("s = ?matlab.lang.OnOffSwitchState; c = ?matlab.mixin.Copyable; h = ?matlab.mixin.Heterogeneous;",
    "disp(strjoin({s.EnumerationMemberList.Name}))",
    ...show("s.Enumeration", "size(s.EventList)", "c.Abstract", "c.ConstructOnLoad", "c < ?handle", "h < ?handle", "h.HandleCompatible", "size(h.SuperclassList)", "c == ?matlab.mixin.Copyable"),
    "e = findobj(c.EventList, 'Name', \"ObjectBeingDestroyed\");", ...show("e.NotifyAccess", "e.ListenAccess", "e.DefiningClass.Name"),
    "p = metaclass(Solid).PropertyList; k = ?Brush;",
    ...show("findobj(p, 'Name', 'A').DefaultValue", "isempty(findobj(p, 'Name', 'a'))", "class(findobj(p, 'Name', 'a'))",
      "findobj(k.PropertyList, 'Abstract', true, 'SetAccess', 'protected').DefiningClass.Name", "isempty(findobj(k.PropertyList, 'Abstract', true, 'Name', 'Hue'))"),
    fails("findobj(p, 'Nam', 'A')"), fails("findobj(p, '-not', 'Name', 'A')"), fails("findobj(p, 'Name')"), fails("s.Sealed"), fails("c.MethodList"), fails("?matlab.mixin.Nope"));
  assert.equal(r.err, "");
  assert.deepEqual(r.out, ["off on", "true", "[0 1]", "true", "true", "true", "false", "true", "[0 1]", "true", "'private'", "'public'", "'handle'",
    "1", "true", "'matlab.metadata.Property'", "'paint.Tool'", "true", "findobj: a matlab.metadata.Property object has no property 'Nam'.",
    ...Array(2).fill("findobj: Sagebrush finds metaclass objects by pairs of a property's name and a value only."),
    "matlab.metadata.Class's property Sealed is not supported in Sagebrush yet.", "matlab.metadata.Class's property MethodList is not supported in Sagebrush yet.",
    "Sagebrush has no metaclass object for 'matlab.mixin.Nope': no class file defines it."]);
});

test("abstractDetails: methods, then properties, with their defining classes; one kind's array is of its class", () => {
  const r = run("a = matlab.metadata.abstractDetails(?paint.Tool); b = matlab.metadata.abstractDetails(\"Brush\");",
    "disp(strjoin(sort({a.Name}))), disp(strjoin(sort({b.Name})))", ...show("class(a)", "size(a)", "class(a(1))", "class(a(4))", "class(a(1:2))", "class(a(3:4))"),
    "for k = 1:numel(b), fprintf('%s:%s ', b(k).Name, b(k).DefiningClass.Name); end, disp(' ')",
    "h = findobj(a(1:2), 'Name', 'halt');", ...show("h.Access", "h.Hidden", "h.Abstract", "h.Static", "isempty(matlab.metadata.abstractDetails('Solid'))"),
    "matlab.metadata.abstractDetails('paint.Tool')", fails("matlab.metadata.abstractDetails('Brush')"), fails("matlab.metadata.abstractDetails('Solid')"),
    fails("matlab.metadata.abstractDetails('Nope')"), fails("matlab.metadata.abstractDetails(3)"), fails("matlab.metadata.abstractDetails()"),
    fails("x = matlab.metadata.abstractDetails('Listy')"), fails("x = matlab.metadata.abstractDetails('handle')"), fails("h.Signature"));
  assert.equal(r.err, "");
  assert.deepEqual(r.out.slice(0, 8), ["Hue Wid halt spin", "Wid flip9 halt", "'matlab.metadata.MetaData'", "[4 1]", "'matlab.metadata.Method'", "'matlab.metadata.Property'",
    "'matlab.metadata.Method'", "'matlab.metadata.Property'"]);
  assert.deepEqual(r.out[8].trim().split(" ").sort(), ["Wid:paint.Tool", "flip9:Brush", "halt:paint.Tool"]);
  assert.deepEqual(r.out.slice(9), ["'protected'", "true", "true", "false", "true",
    "Abstract methods for class paint.Tool:", "    halt   % defined in paint.Tool", "    spin   % defined in paint.Tool", "",
    "Abstract properties for class paint.Tool:", "    Hue   % defined in paint.Tool", "    Wid   % defined in paint.Tool",
    "Sagebrush does not display abstract methods with names of different lengths yet: ask for an output.",
    "Sagebrush does not print an empty list of abstract members: ask for an output.",
    "Sagebrush has no metaclass object for 'Nope': no class file defines it.",
    "matlab.metadata.abstractDetails: the input must be a class's name or a matlab.metadata.Class object.", "Not enough input arguments.",
    "matlab.metadata.abstractDetails: 'go' of class 'Listy' has a list of classes with access, which is not supported in Sagebrush yet.",
    "matlab.metadata.abstractDetails of MATLAB's own class 'handle' is not supported in Sagebrush yet.",
    "matlab.metadata.Method's property Signature is not supported in Sagebrush yet."]);
});
