// Command syntax whose first word starts with an operator's character: paths, patterns and options (src/matlab.ts,
// pathOperand).  The rule is the one of MATLAB's page "Choose Command Syntax or Function Syntax": a space before the
// operator and none after it makes a command, spaces on both sides or on neither an expression; and a name that is a
// variable when the line runs makes no command.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lex, matlabToPython, MatlabSyntaxError } from "../src/matlab.js";
import { renameMatlabCell } from "../src/rename-matlab.js";

/** the commands of a program, each as its name and words */
const cmds = (code: string) => lex(code).filter((t) => t.t === "cmd").map((t) => [t.v, ...t.args!]);

test("a path, a pattern or an option after a space is a command's word", () => {
  for (const [code, ...want] of [
    ["cd ..", ["cd", ".."]],
    ["cd ..\r\nx = 4;", ["cd", ".."]],
    ["cd ..; cd ../../up, cd ..\\two\\", ["cd", ".."], ["cd", "../../up"], ["cd", "..\\two\\"]],
    ["cd /", ["cd", "/"]],
    ["cd ~/work", ["cd", "~/work"]],
    ["cd _out", ["cd", "_out"]],
    ["dir .", ["dir", "."]],
    ["dir .hidden", ["dir", ".hidden"]],
    ["dir **", ["dir", "**"]],
    ["dir **/*.txt % all", ["dir", "**/*.txt"]],
    ["ls ./q", ["ls", "./q"]],
    ["ls *oak*", ["ls", "*oak*"]],
    ["ls -l", ["ls", "-l"]],
    ["delete *.tmp;", ["delete", "*.tmp"]],
    ["delete .*", ["delete", ".*"]],
    ["mkdir ../elm leaf", ["mkdir", "../elm", "leaf"]],
    ["movefile *.log ../logs", ["movefile", "*.log", "../logs"]],
    ["whos -file elm.mat", ["whos", "-file", "elm.mat"]],
    ["who -regexp ^a\\d$", ["who", "-regexp", "^a\\d$"]],
    ["which @double/plus", ["which", "@double/plus"]],
    ["if true\n  cd ..\nend", ["cd", ".."]],
    ["dirs = 3; s.dir = 2; cd ..; dir *.m", ["cd", ".."], ["dir", "*.m"]],
    ["mytool ../in ..", ["mytool", "../in", ".."]],
  ] as [string, ...string[][]][]) assert.deepEqual(cmds(code), want, code);
});

test("an operator with a space after it, an =, a call, and a variable's name are no commands", () => {
  for (const code of [
    "ls ./ d", "ls./d", "ls * d", "clear && y", "clear || y", "ls =d", "ls ==d", "ls ~=d", "ls (4)", "ls .'", "ls ...\n",
    "x -1", "x *2", "x ./y", "x ~y",
    "dir = 6; dir *2", "dir(3) = 6; dir -1", "[a, dir] = size(4); dir ./a", "for dir = 1:3, dir *2, end",
    "global dir\ndir *2", "function f(dir)\ndir *2\nend", "x = 1; if x, dir = 2; dir *2, end",
  ]) assert.deepEqual(cmds(code), [], code);
});

test("what the rule leaves open is refused in words", () => {
  const refused = (code: string, why: RegExp) => assert.throws(() => matlabToPython(code), (e: any) => e instanceof MatlabSyntaxError && why.test(e.message), code);
  refused("x = 1;\n!make all", /operating system.*not supported/);
  refused("delete *.tmp ...\n  *.log", /'\.\.\.' after a command's words/);
  refused("function f\nfor k = 1:2\ndir *.m\ndir = 5;\nend\nend", /dir is a variable here/);
  refused("clear -regexp a{0,31}", /use function syntax/);
  refused("disp it's\nx = 1", /unterminated character vector/);
  // (a form feed is a space; another space character ended a word and was never passed: the lexer hung)
  assert.deepEqual(cmds("cd ..\f"), [["cd", ".."]]);
  refused("mkdir elm\u00a0oak", /invalid character/);
  // (not at the start of a statement: Octave's spelling of ~)
  assert.doesNotThrow(() => matlabToPython("x = !true; if !x, y = 1; end"));
});

const run = (args: string[], cwd: string) => new Promise<string>((ok) =>
  execFile(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", ...args], { cwd, encoding: "utf8" },
    (_e, out, err) => ok(out + err)));

test("the commands work on files and on the workspace; a variable made further down makes the line an expression", async () => {
  const d = mkdtempSync(join(tmpdir(), "mcmd-"));
  try {
    mkdirSync(join(d, "in"));
    for (const f of ["a.tmp", "b.tmp", "keep.txt"]) writeFileSync(join(d, "in", f), "");
    const [files, names, late] = await Promise.all([
      run(["-c", "cd in\ndelete *.tmp\nmkdir ../out leaf\ncd ..\nelm = [1 2 3]; oak = 5; ash = 6;\nsave ./t.mat elm\nclear *k\nwho -file t.mat\ndisp(exist('oak', 'var'))"], d),
      run(["-c", "oak1 = 5; oak2 = 6; elm = 7;\nwho -regexp 2$"], d),
      run(["-c", "for k = 1:2\n if k == 2\n  type *2\n end\n type = 1:50;\nend"], d),
    ]);
    assert.deepEqual(readdirSync(join(d, "in")), ["keep.txt"]);
    assert.ok(existsSync(join(d, "out", "leaf")));
    assert.deepEqual(files.split(/\s+/).filter(Boolean), ["Your", "variables", "are:", "elm", "0"]);
    assert.deepEqual(names.split(/\s+/).filter(Boolean), ["Your", "variables", "are:", "oak2"]);
    assert.deepEqual(late.split(/\s+/).filter(Boolean).slice(-3), ["96", "98", "100"]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("whether the name is a variable is asked when the line runs: a command, or the statement its text is", async () => {
  const d = mkdtempSync(join(tmpdir(), "mcmd-"));
  const words = (t: string) => t.split(/\s+/).filter(Boolean);
  try {
    for (const f of ["a.elm", "b.oak"]) writeFileSync(join(d, f), "");
    const [cells, cleared, fns, more, not] = await Promise.all([
      run(["-c", "if false, ls = 3; end\nls *.elm\ndir = 5; clear x\ndir *2\nls = 12; ls ./3\nls -1;\ndisp(ans)"], d),
      run(["-c", "dir = 123; clear dir; dir *.elm\nother(4)\nfunction other(dir)\ndir *2\nend"], d),
      run(["-c", "f(4)\ng\nfunction f(dir)\ndir *2\nclear dir\ndir *.elm\nend\nfunction g\nfor k = 1:2, ls = k; ls *3; end\ndisp(ans), clear -regexp ^l\nls *.oak\nend"], d),
      // (rows over lines, a continuation, transposes whose quotes would be the command's, an assignment to a field)
      run(["-c", "clear x\nls = 12; type = [1 2;3 4]; what.x = 1;\nls *[1 2\n3 4]\nls *3 ...\n +1\ntype *type'; y = type', disp(ans)\nwhat .x = 7;\ndisp(what.x)"], d),
      run(["-c", "try, delete .x = 3, catch e, disp(e.message), end\nclear x\ntry, delete *'a', catch e, disp(e.message), end\ndelete = 1;\ndelete *.elm"], d),
    ]);
    assert.deepEqual(words(cells), ["a.elm", "ans", "=", "10", "ans", "=", "4", "11"]);
    assert.deepEqual(words(cleared), ["a.elm", "ans", "=", "8"]);
    assert.deepEqual(words(fns), ["ans", "=", "8", "a.elm", "6", "b.oak"]);
    assert.deepEqual(words(more), ["ans", "=", "12", "24", "36", "48", "ans", "=", "37", "y", "=", "1", "3", "2", "4", "5", "11", "11", "25", "7"]);
    assert.match(not, /delete is no variable here, so this line assigns nothing/);
    assert.match(not, /delete is a variable here, so this line is not a command/);
    assert.deepEqual(readdirSync(d).sort(), ["a.elm", "b.oak"]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("a cell asks at run time whether an earlier cell made the name a variable; one that did itself needs no question", () => {
  const cell = (code: string) => matlabToPython(code, "<cell>", { cell: true });
  assert.match(cell("dir *2"), /if .*"dir" in globals.*:\n.*(?:_L.*\n.*)?mtimes\(dir, 2\.0\)[^]*else:\n[^]*_m\.Char\("\*2"\)/);
  assert.match(cell("dir *.m"), /if .*"dir" in globals.*:\n.*raise _m\._err\("dir is a variable here/);
  assert.doesNotMatch(cell("dir abc"), /is a variable here/);
  assert.doesNotMatch(cell("dir = 5; dir *2"), /globals|Char/);
  // (a renamed variable may be the command's word: not renamed)
  assert.equal(renameMatlabCell("dir *x", "x", "x\u02b92"), null);
  assert.equal(renameMatlabCell("dir = 2; dir *x", "x", "x\u02b92"), "dir = 2; dir *x\u02b92");
});
