import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// help, lookfor, doc and docsearch (lib/_matlab_fn/language_help.py). Where a program's help comments stand is
// MathWorks' documented rule; the programs and texts here are this test's own.
const CLI = join(__dirname, "..", "src", "cli.js");

/** What a script prints, in a new folder with the given files. */
function run(code: string, files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "matlab-help-"));
  try {
    for (const [name, text] of Object.entries({ ...files, "case_main.m": code })) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    const r = spawnSync(process.execPath, [CLI, "--matlab", "case_main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true });
  }
}
const message = (call: string) => `try, ${call}, catch e, disp(e.message), end\n`;

test("help: a program file's comments, below the function line, its continuation or its arguments blocks, or at a script's start", () => {
  assert.equal(run("help triple\nhelp('scale_by')\nhelp blocky.m\nhelp bare\nhelp late\n", {
    "triple.m": "function y = triple(x)\n% TRIPLE  Three times x.\n%   y = triple(x)\n\n% not help\ny = 3*x;\nend\n",
    "scale_by.m": "function y = scale_by(x, ... % the data\n    k)\narguments\n  x\n  k = 2\nend\n% scale_by  k times x.\ny = k*x;\nend\n",
    "blocky.m": "\n%{\nA script.\n  indented\n%}\n% tail\nx = 1;\n",
    "bare.m": "function bare\nend\n",
    "late.m": "function late\nx = '% no';\n% not help\nend\n",
  }), " TRIPLE  Three times x.\n   y = triple(x)\n\n scale_by  k times x.\n\nA script.\n  indented\n tail\n\nbare has no help text.\nlate has no help text.\n");
});

test("help: a class, its members and a variable of the class", () => {
  const cls = [
    "classdef Tank", "% Tank  Holds water.", "  properties", "    % the level", "    %   in metres", "    Level = 'a%b' % not this",
    "    Shape = [1 2]' % its two radii", "    Plain", "  end", "  methods", "    function o = Tank()", "    end",
    "    function [a, b] = drain(o, n)", "      % drain  Lets n out.", "      a = 1; b = 2;", "    end", "  end", "end", ""].join("\n");
  assert.equal(run("help Tank\nhelp Tank.drain\nhelp Tank/Level\nhelp Tank.Shape\nhelp Tank.Plain\nhelp Tank.none\nt = Tank;\nhelp t\nhelp t.Shape\n", { "Tank.m": cls }),
    " Tank  Holds water.\n\n drain  Lets n out.\n\n Level - the level\n   in metres\n\n Shape - its two radii\n\nTank.Plain has no help text.\n" +
    "Sagebrush has no help text for 'Tank.none'. To search the help texts: lookfor WORD\n" +
    "--- help for Tank ---\n\n Tank  Holds water.\n\n--- help for Tank/Shape ---\n\n Shape - its two radii\n\n");
});

test("help: texts with dots, quotes and percent signs in a class, and a member named m", () => {
  const cls = ["classdef Label", "properties", "Text='...'", "Count=1 % number of copies", "Half = 'it''s 50% ...' % of all", 'Wide = "a ... %" % its width',
    "Long = [1 2 ... the rest", "  Fake=3]", "After % the last", "end", "end", ""].join("\n");
  assert.equal(run("help Label.Count\nhelp Label.Half\nhelp Label.Wide\nhelp Label.After\nhelp Label.Text\nhelp Label.Fake\n", { "Label.m": cls }),
    " Count - number of copies\n\n Half - of all\n\n Wide - its width\n\n After - the last\n\nLabel.Text has no help text.\n" +
    "Sagebrush has no help text for 'Label.Fake'. To search the help texts: lookfor WORD\n");
  // (Particle.m is the file, p.m the member)
  assert.equal(run("p = Particle;\nhelp p.m\nhelp Particle.m\nhelp p\nhelp Particle/m\n", {
    "Particle.m": "classdef Particle\n% A particle\nproperties\nm % mass\nend\nend\n" }),
    "--- help for Particle/m ---\n\n m - mass\n\n A particle\n\n--- help for Particle ---\n\n A particle\n\n m - mass\n\n");
});

test("help: a built-in with a summary and nothing else shows it", () => {
  const [help, look] = run("help beep\ndisp('@@')\nlookfor beep\n").split("@@\n");
  const said = /^beep - (\S.*)\n\n$/.exec(help);
  assert.ok(said, help);
  assert.ok(look.includes(said[1]), look);
});

test("help: folders, namespaces and a file hidden by another of its name", () => {
  const f = (text: string) => `function f\n% ${text}\nend\n`;
  assert.equal(run("addpath one two\nhelp dup\nhelp two/dup\nhelp two\nhelp one\nhelp void\nhelp geo\nhelp geo.area\nhelp both\nhelp both/\n", {
    "one/dup.m": f("dup  the first"), "one/Contents.m": "% Tools\n% Version 1 2-Jan-2026\n\n% more\n",
    "two/dup.m": f("dup  the second"), "two/Alone.m": f("stands alone"), "void/Contents.m": "",
    "+geo/area.m": f("area - of a disc"), "both.m": f("a file"), "both/in.m": f("inside"),
  }), " dup  the first\n\n dup  the second\n\nContents of two:\n\n    Alone                          - stands alone\n    dup                            - the second\n\n" +
    " Tools\n Version 1 2-Jan-2026\n\nvoid is a folder.\nContents of geo:\n\n    area                           - of a disc\n\n area - of a disc\n\n" +
    " a file\n\nThere is also a folder both: help both/\nContents of both:\n\n    in                             - inside\n\n");
});

test("help and doc: Sagebrush's own reference; variables come first for help, a program's file after it for doc", () => {
  const parts = run(["help realpow", "doc realpow", "help keyboard", "help('+')", "help containers", "realpow = single(3);\nhelp realpow"].join("\ndisp('@@')\n") + "\n").split("@@\n");
  const out = parts[0];
  assert.match(out, /^realpow - \S.*\n\n    Syntax\n      Z = realpow\(X, Y\)\n/);
  assert.match(out, /\n    Examples\n      >> /);
  assert.match(out, /\n    See also reallog, realsqrt, power\n\n$/);
  assert.equal(parts[1], out);
  assert.match(parts[2], /^keyboard - .*\n\n    Sagebrush does not have this function yet\.\n    Instead: /);
  assert.match(parts[3], /^plus/);
  assert.match(parts[4], /^Contents of containers:\n\n    containers\.Map {17}- /);
  assert.match(parts[5], /^--- help for single ---\n\nsingle/);
  assert.equal(run("help realpow\ndoc realpow\n", { "realpow.m": "function realpow\n% realpow  Mine.\n" }), " realpow  Mine.\n\n" + out);
});

test("lookfor: names and first lines, or with -all every line; a program's files too", () => {
  const files = { "dimidiate.m": "function dimidiate\n% dimidiate  Cuts a Quuxity.\n%   Not a frobnicator.\n%   Nor other.\n" };
  assert.equal(run("lookfor quuxity\nlookfor DIMIDI\nlookfor frobnicator\nlookfor frobnicator -all\n", files),
    "dimidiate                      - Cuts a Quuxity.\ndimidiate                      - Cuts a Quuxity.\nNo help text has 'frobnicator'.\n" +
    "dimidiate:\n dimidiate - Cuts a Quuxity.\n    Not a frobnicator.\n");
  // (loading every function's file leaves the session as it was)
  const [none, found] = run("s = sparse([0 3]);\nlookfor frobnicator\ndisp(issparse(realpow(s, 2)))\nx = sin(0)\ndisp('@@')\nlookfor realpow\n").split("@@\n");
  assert.equal(none, "No help text has 'frobnicator'.\n   1\n\nx =\n\n     0\n\n");
  assert.match(found, /^realpow {24}- /m);
});

test("docsearch: words, phrases, NOT before OR before AND, the wildcard", () => {
  // (the entries' own texts change; the rules are tested on a text of the test's)
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import _matlab, _matlab_fn.language_help as h",
    "t = 'Plotting tools for red\\nplots and Blue-green charts'",
    "for q in ['plotting', 'plot', 'plot*', 'plot* TOOLS', 'tools plot', '\"tools for red\"', '\"for tools\"', '\"blue green\"', 'NOT plot', 'red NOT blue',",
    "          'plot OR red', 'none red OR tools', 'red OR tools none', 'red AND tools', 'NOT red OR tools', 'c*ts', 'and']:",
    "    print(q, h._query(q)(t))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.stdout, [
    "plotting True", "plot False", "plot* True", "plot* TOOLS True", "tools plot False", '"tools for red" True', '"for tools" False', '"blue green" True',
    "NOT plot True", "red NOT blue False", "plot OR red True", "none red OR tools False", "red OR tools none False", "red AND tools True",
    "NOT red OR tools True", "c*ts True", "and True", ""].join("\n"), r.stderr);
  const [list, other] = run("docsearch realpow\ndisp('@@')\ndoc logarithm\n").split("@@\n");
  assert.match(list, /^realpow {24}- /m);
  assert.match(other, /^Sagebrush has no reference text for 'logarithm'\.\nFunctions whose text mentions it:\n\n(.*\n)*log {28}- /);
});

test("help, lookfor, doc, docsearch, demo, echodemo: what is refused", () => {
  const calls = ["help", "x = help('sin')", "help(3)", "help('')", "help(['ab'; 'cd'])", "help(\"a\", \"b\")", "doc", "docsearch", "docsearch a*", "docsearch('*sort')",
    "docsearch('\"a* bc\"')", "docsearch('\"abc')", "docsearch abc OR", "lookfor", "lookfor abc -any", "demo matlab", "echodemo abc"];
  const lines = run(calls.map(message).join("")).trimEnd().split("\n");
  assert.equal(lines.length, calls.length, lines.join("\n"));
  const want = [/without a name is not supported/, /with an output is not supported/, /must be a character vector/, /must be a character vector/, /must be a character vector/,
    /Too many input/, /without a name is not supported/, /without an expression is not supported/, /at least two characters/, /start of a word/, /within an exact phrase/,
    /quotation mark at both ends/, /need a word/, /Not enough input/, /only option is -all/, /demo is not supported in Sagebrush/, /echodemo is not supported in Sagebrush/];
  want.forEach((w, i) => assert.match(lines[i], w, calls[i]));
  assert.match(run("f\nfunction f\n  w = 3;\n  help w\nend\n"), /no help text for 'w'.*\n\(In a function, help does not see the function's variables/);
});
