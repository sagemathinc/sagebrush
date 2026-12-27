import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// lib/_matlab_fn/language_introspect.py: functions, localfunctions, mislocked, innerNamespaces, enumeration, events,
// superclasses and matlab.lang.OnOffSwitchState. What is expected is each function's MathWorks page's rule.
const CLI = join(__dirname, "..", "src", "cli.js");
const run = (lines: string[], files: Record<string, string> = {}) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "introspect-")));
  try {
    for (const [name, text] of Object.entries({ ...files, "main.m": lines.join("\n") + "\n" })) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout.split(dir).join("DIR");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const O = "matlab.lang.OnOffSwitchState";
const refused = (code: string) => `try, ${code}, disp('not refused'), catch e, disp(~isempty(regexp(e.message, 'support|there is no|not an enumeration|must be|does not print'))), end`;
const CIRCLE = "function [c, h, n, a, locked] = circle()\nc = localfunctions; h = @rim; n = @inner; a = @(t) t + 1; locked = mislocked;\n" +
  "  function y = inner(x), y = x; end\nend\nfunction r = rim(x), r = 6*x; end\nfunction r = disc(x), r = 3*x^2; end\n";

test("functions: named, local and anonymous function handles", () => {
  assert.equal(run([
    "k = 4; word = 'ab'; f = @(u, v) u*k + numel(word) + v;",
    "s = functions(f); disp(s.function); disp(s.type); disp(isempty(s.file)); disp(class(s.workspace)); disp(s.workspace{1}); disp(strjoin(fieldnames(s)', ' '))",
    "s = functions(@() 1); disp(numel(fieldnames(s.workspace{1})))",
    "s = functions(@sin); disp(s.function); disp(s.type); disp(s.file); disp(strjoin(fieldnames(s)', ' '))",
    "s = functions(@circle); disp(s.type); disp(s.file)",
    "s = functions(@shapes.side); disp(s.function); disp(s.file)",
    "[c, h, n, a] = circle(); s = functions(h); disp(s.function); disp(s.type); disp(s.file); disp(strjoin(s.parentage, ' '))",
    "s = functions(@own); disp(s.type); disp(s.file)",
    "function r = own(x), r = x; end",
  ], { "circle.m": CIRCLE, "+shapes/side.m": "function r = side(x), r = x; end\n" }), [
    "@(u,v)u*k+numel(word)+v", "anonymous", "   1", "cell", "       k: 4", "    word: 'ab'", "function type file workspace within_file_path",
    "     0", "sin", "simple", "MATLAB built-in function", "function type file", "simple", "DIR/circle.m", "shapes.side", "DIR/+shapes/side.m",
    "rim", "scopedfunction", "DIR/circle.m", "rim circle", "scopedfunction", "DIR/main.m", ""].join("\n"));
});

test("functions: what its page leaves open is refused", () => {
  const cases = ["functions(n)", "functions(a)", "functions(3)", "functions('sin')", "functions(@nosuchfunction)", "functions(h2(1))"];
  assert.equal(run(["[c, h, n, a] = circle(); h2 = @(x) @(y) x + y;", ...cases.map(refused), "after", refused("functions(@(x) x)")],
    { "circle.m": CIRCLE, "after.m": "z = 1;\n" }), "   1\n".repeat(cases.length + 1));
});

test("localfunctions: of a function file, a program and a script file; none in an anonymous function", () => {
  const show = "disp(size(c)); disp(strjoin(cellfun(@func2str, c', 'UniformOutput', false), ' '))";
  assert.equal(run([
    `c = circle(); ${show}; disp(c{2}(5))`,
    `c = localfunctions; ${show}; disp(c{2}(5))`,
    `c = list(1); ${show}`,
    "g = @() localfunctions; disp(iscell(g())); disp(isempty(g()))",
    "try, broken, catch, end",
    `part, ${show}; c = fromlocal; ${show}`,
    `c = localfunctions; ${show}`,
    refused("later(1)"),
    "function r = list(x), r = localfunctions; end",
    "function r = twice(x), r = 2*x; end",
  ], { "circle.m": CIRCLE, "part.m": "c = localfunctions; fromlocal = only(1); later = @only;\nfunction r = only(x), r = localfunctions; end\n", "broken.m": "error('stop')\n" }),
  ["     2     1", "rim disc", "    75", "     2     1", "list twice", "    10", "     2     1", "list twice", "   1", "   1",
    "     1     1", "only", "     1     1", "only", "     2     1", "list twice", "   1", ""].join("\n"));
});

test("mislocked: nothing is locked; a name that is no function is refused", () => {
  assert.equal(run(["[~, ~, ~, ~, l] = circle(); x = mislocked('circle'); y = mislocked(\"sin\"); disp([l x y mislocked]); disp(class(x))",
    refused("mislocked('nosuchfunction')")], { "circle.m": CIRCLE }),
  "   0   0   0   0\nlogical\n   1\n");
});

test("innerNamespaces: the +folders in a namespace, in every folder of the path", () => {
  const f = "function r = f(), r = 1; end\n";
  assert.equal(run(["disp(innerNamespaces('shapes')); addpath more; x = innerNamespaces(\"shapes\"); disp(class(x)); disp(size(x)); disp(x(2))",
    "x = innerNamespaces('shapes.flat'); disp(class(x)); disp(numel(x))", refused("innerNamespaces('nowhere')"), refused("innerNamespaces('matlab.unittest')")],
  { "+shapes/+flat/f.m": f, "+shapes/plain/f.m": f, "more/+shapes/+round/f.m": f }),
  "shapes.flat\nstring\n     2     1\nshapes.round\nstring\n     0\n   1\n   1\n");
});

test("enumeration, events, superclasses: shown, and as values", () => {
  assert.equal(run([
    `enumeration ${O}`, `[m, s] = enumeration(${O}.off); m, disp(s'), disp(size(m)), disp(size(s))`,
    "events(containers.Map), superclasses containers.Map", `superclasses(${O}.on)`,
    "e = events('handle'); disp(e{1}); disp(isempty(superclasses('handle')))",
    "p = Point; disp(isempty(events(p))); disp(isempty(superclasses([p p]))); disp(class(events('Point')))",
    refused("events('Point')"), refused("enumeration('Point')"), "enumeration('Colour')", refused("events('sin')"), refused("superclasses(5)"),
  ], { "Point.m": "classdef Point\n  properties\n    x = 1\n  end\nend\n", "Colour.m": "classdef Colour\n  enumeration\n    Red\n  end\nend\n" }), [
    "", `Enumeration members for class '${O}':`, "", "    off", "    on", "", "", "m = ", "", "  2×1 OnOffSwitchState enumeration array", "", "    off", "    on ", "",
    "    {'off'}    {'on'}", "     2     1", "     2     1", "", "Events for class containers.Map:", "", "    ObjectBeingDestroyed", "",
    "", "Superclasses for class containers.Map:", "", "    handle", "", "", `Superclasses for class ${O}:`, "", "    logical", "",
    "ObjectBeingDestroyed", "   1", "   1", "   1", "cell", "   1", "   1", "", "Enumeration members for class 'Colour':", "", "    Red", "", "   1", "   1", ""].join("\n"));
});

test("OnOffSwitchState: its page's comparisons and concatenations", () => {
  assert.equal(run([
    `a = ${O}.on; b = ${O}.off; m = [b a a];`,
    "disp([a == 'on', a == \"off\", a == 1, b == false, b ~= a, isequal(b, 'off'), isequal(a, 0), isequal(m, [0 1 1]), isequal(a, {1})])",
    "disp(class(m)); disp(size(m')); disp(class(m(2))); disp(isa(a, 'logical')); disp(class(logical(a))); disp(double(m)); disp(m == 'on')",
    "x = ['it is ' b]; disp(x); disp(class(x)); y = [\"s\" b]; disp(y(2)); disp(class(['c' b \"s\"]))",
    "disp(char(a)); disp(string(m)); switch a, case 'off', disp no, case 'on', disp yes, end",
    refused("a + 1"), refused("a == 5"), refused("isequal(a, 'maybe')"), refused("[a 1]"), refused("m(1) = a"), refused("~a"),
    "try, matlab.lang.nosuch(1), catch e, disp(e.identifier), end",
  ]), ["   1   0   1   1   1   1   0   1   0", O, "     3     1", O, "   1", "logical", "     0     1     1", "   0   1   1", "it is off", "char", "off", "string",
    "on", "    \"off\"    \"on\"    \"on\"", "yes", ..."   1".repeat(6).match(/.{4}/g)!, "MATLAB:UndefinedFunction", ""].join("\n"));
});
