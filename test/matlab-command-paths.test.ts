// Command syntax whose first word starts with an operator's character: paths, patterns and options (src/matlab.ts,
// pathOperand).  The rule is the one of MATLAB's page "Choose Command Syntax or Function Syntax": a space before the
// operator and none after it makes a command, spaces on both sides or on neither an expression.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lex, matlabToPython, MatlabSyntaxError } from "../src/matlab.js";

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
    "global dir\ndir *2", "function f(dir)\ndir *2\nend",
  ]) assert.deepEqual(cmds(code), [], code);
});

test("what the rule leaves open is refused in words", () => {
  const refused = (code: string, why: RegExp) => assert.throws(() => matlabToPython(code), (e: any) => e instanceof MatlabSyntaxError && why.test(e.message), code);
  refused("x = 1;\n!make all", /operating system.*not supported/);
  refused("delete *.tmp ...\n  *.log", /'\.\.\.' after a command's words/);
  refused("function f\nfor k = 1:2\ndir *2\ndir = 5;\nend\nend", /dir is a variable here/);
  refused("ls *{a,b}", /use function syntax/);
  // (a form feed is a space; another space character ended a word and was never passed: the lexer hung)
  assert.deepEqual(cmds("cd ..\f"), [["cd", ".."]]);
  refused("mkdir elm\u00a0oak", /invalid character/);
  // (not at the start of a statement: Octave's spelling of ~)
  assert.doesNotThrow(() => matlabToPython("x = !true; if !x, y = 1; end"));
});

const run = (args: string[], cwd: string) => new Promise<string>((ok) =>
  execFile(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", ...args], { cwd, encoding: "utf8" },
    (_e, out, err) => ok(out + err)));

test("the commands work on files and on the workspace; a variable made further down is refused, not indexed", async () => {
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
    assert.match(late, /type is a variable here/);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("a cell checks at run time that an earlier cell did not make the name a variable", () => {
  assert.match(matlabToPython("dir *2", "<cell>", { cell: true }), /if .*"?dir.*: raise _m\._err\("dir is a variable here/);
  assert.doesNotMatch(matlabToPython("dir abc", "<cell>", { cell: true }), /is a variable here/);
});
