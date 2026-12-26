import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_fn/system_env.py: environment variables, .env files, and what a program asks about its MATLAB. The rules
// are those of each function's documentation page; what a page leaves open is refused.
const CLI = join(__dirname, "..", "src", "cli.js");
const run = (args: string[], input = "", cwd?: string) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { input, cwd, encoding: "utf8", timeout: 120000, env: { ...process.env, SB_OUTER: "from outside", HOME: "/home/someone" } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const matlab = (lines: string[], cwd?: string) => run(["--matlab"], lines.join("\n") + "\n", cwd).split("\n").filter((l) => l.trim()).map((l) => l.trim());
// (each statement's error message; the statement prints nothing itself)
const errors = (statements: string[], cwd?: string) => matlab(statements.map((s) => `try, ${s}; disp('no error'), catch e, disp(e.message), end`), cwd);
const inFolder = (f: (d: string) => void) => {
  const d = mkdtempSync(join(tmpdir(), "sb-env-"));
  try { f(d); } finally { rmSync(d, { recursive: true, force: true }); }
};

test("getenv, setenv, isenv, unsetenv: one name and arrays of names, empty and missing values", () => {
  assert.deepEqual(matlab([
    "disp(getenv('SB_OUTER')), disp(class(getenv(\"SB_OUTER\"))), disp(size(getenv('SB_NONE')))",
    "setenv(\"SB_1\", \"a;$b%\"); disp(getenv('SB_1'))",
    "setenv([\"SB_2\"; \"SB_3\"], {'two'; 'three'}); v = getenv([\"SB_2\"; \"SB_3\"]); disp(class(v)), disp(size(v)), disp(v(2))",
    "c = getenv({'SB_2', 'SB_NONE'}); disp(class(c)), disp(size(c)), disp(isempty(c{2}))",
    "setenv('SB_4'); disp(isenv([\"SB_4\" \"SB_NONE\"; \"SB_2\" \"SB_3\"])), disp(isempty(getenv('SB_4')))",
    "setenv([\"SB_2\" \"SB_3\"], [\"new\" missing]); disp(isenv({'SB_2', 'SB_3'}))",
    "setenv('SB_2', missing); unsetenv([\"SB_1\" \"SB_NONE\"]); disp(isenv([\"SB_1\" \"SB_2\"])), disp(size(isenv(strings(0, 3))))",
  ]), ["from outside", "char", "0     0", "a;$b%", "string", "2     1", "three", "cell", "1     2", "1", "1   0", "1   1", "1", "1   0", "0   0", "0     3"]);
});

test("setenv and getenv: what is refused, and nothing is set when one of the names is wrong", () => {
  const name = "a variable name can't be empty or contain '=' or a null character.";
  const text = "must be a string array, a character vector or a cell array of character vectors.";
  assert.deepEqual(errors([
    "setenv('A=B', '1')", "setenv('', '1')", "setenv('SB_X', char(0))", "setenv(repmat('x', 1, 32767), '1')", "setenv('SB_X', 7)",
    "setenv([\"SB_X\" \"SB_Y\"], \"1\")", "setenv(string(missing), '1')", "setenv(['ab'; 'cd'], '1')", "setenv([\"SB_X\" \"B=\"], [\"1\" \"2\"])",
    "getenv(3)", "getenv([\"SB_OUTER\" \"SB_NONE\"])", "x = getenv()", "if isenv('SB_X'), error('it is set'), end",
  ]), ["setenv: " + name, "setenv: " + name, "setenv: a value can't contain a null character.", "setenv: a variable name can have at most 32766 characters.",
    "setenv: a numeric value is not supported in Sagebrush. Convert it to text first, for example with string.",
    "setenv: the names and the values must have the same size.", "setenv: a variable name is a missing string.", "setenv: the variable names " + text, "setenv: " + name,
    "getenv: the variable names " + text,
    "getenv: the variable 'SB_NONE' does not exist, and its value in a string array is not supported in Sagebrush. Test the names with isenv first, or use a cell array of character vectors.",
    "getenv: returning a dictionary is not supported in Sagebrush, which has no dictionary type yet.", "no error"]);
});

const WRITE = (text: string, file = "t.env") => `f = fopen('${file}', 'w'); fwrite(f, ${text}); fclose(f);`;

test("loadenv: comments, quotes, line breaks, empty values, duplicates and ${VAR}", () => inFolder((d) => {
  assert.deepEqual(matlab([
    WRITE("['# note' 10 10 'K1 = one two  # x' 13 10 'K2=\"p # \\n q\" # y' 10 'K3=''r \\n ''' 10 'K4=' 10 'K5=old' 10 'K5=new' 10 'K.6-x=<${K1}|${SB_OUTER}|${SB_NONE:-d e}|${SB_NONE}|$K1>' 10 'K7=\"${K3}\\n\"']"),
    "loadenv('t.env')",
    "disp(getenv('K1')), disp(double(getenv('K2'))), disp(['[' getenv('K3') ']']), disp(isenv('K4') && isempty(getenv('K4'))), disp(getenv('K5')), disp(getenv('K.6-x'))",
    "disp(isequal(getenv('K7'), ['r \\n ' newline]))",
  ], d), ["one two", "112    32    35    32    10    32   113", "[r \\n ]", "1", "new", "<one two|from outside|d e||$K1>", "1"]);
}));

test("loadenv: the options", () => inFolder((d) => {
  assert.deepEqual(matlab([
    WRITE("'O1=${SB_OUTER}'"), "loadenv(\"t.env\", ExpandVariables=false); disp(getenv('O1'))",
    "loadenv('t.env', 'OverwriteEnvironmentVariable', false); disp(getenv('O1'))", "loadenv('t.env'); disp(getenv('O1'))",
    WRITE("['O2=' 252]", "t.txt"), "loadenv('t.txt', 'FileType', 'env', 'Encoding', 'ISO-8859-1'); disp(double(getenv('O2')))",
  ], d), ["${SB_OUTER}", "${SB_OUTER}", "from outside", "252"]);
  const line = (why: string) => `loadenv: line 1 ${why}`;
  const bad = (text: string, rest = "") => `${WRITE(text)} loadenv('t.env'${rest})`;
  assert.deepEqual(errors([
    bad("'secret'"), bad("'a b=1'"), bad("'A=\"x'"), bad("'A=\"x\\\"y\"'"), bad("'A=\"x\" y'"), bad("'A=it''s'"), bad("'A=''${B}'''"), bad("'A=${B'"),
    bad("'A=${A}:x'"), bad("['A=${B}' 10 'B=1']"), bad("['A=' 252]"), bad("['A=' 252]", ", 'Encoding', 'auto'"), "loadenv('t.txt')", "loadenv('none.env')", "loadenv('https://example.com/a.env')",
    "x = loadenv('t.env', 'Encoding', 'ISO-8859-1')", "if isenv('A'), error('it is set'), end",
  ], d), [
    line("is not key=value with a key of letters, digits, '_', '.' and '-'."), line("is not key=value with a key of letters, digits, '_', '.' and '-'."),
    line("has a quote that isn't closed on the line."), line("has a backslash before a double quote, which is not supported in Sagebrush."),
    line("has text after the closing quote, which is not supported in Sagebrush."), line("has a quote inside a value without quotes, which is not supported in Sagebrush."),
    line("has ${...} in single quotes, which is not supported in Sagebrush with ExpandVariables on."), line("has a ${...} that isn't ${VAR} or ${VAR:-default}."),
    line("uses a variable that the file sets on that line or a later one, which is not supported in Sagebrush."), line("uses a variable that the file sets on that line or a later one, which is not supported in Sagebrush."),
    "loadenv: the file is not valid UTF-8 text. Name its encoding with Encoding.",
    "loadenv: detecting the encoding is not supported in Sagebrush for a file that isn't plain ASCII. Name it with Encoding.",
    "loadenv: the type of a file whose name doesn't end in .env is not detected in Sagebrush, which is not supported yet. Use FileType=\"env\".",
    "Unable to find file or directory 'none.env'.", "loadenv: reading a remote file is not supported in Sagebrush.",
    "loadenv: returning a dictionary is not supported in Sagebrush, which has no dictionary type yet.", "no error",
  ]);
}));

test("getenv() and D = loadenv(...) hand the names and values to dictionary once there is one", () => inFolder((d) => {
  assert.equal(run(["-c", [
    "import _matlab as m",
    "open('t.env', 'w').write('D1=x\\nD2=${D1}y\\n')",
    "m._B['dictionary'] = m.Builtin(lambda nargout, k, v: (k.a, v.a, k.shape), 'dictionary')",
    "print(m._B['loadenv'].call(1, [m.Char('t.env')]), m._B['isenv'].call(1, [m.Char('D1')]))",
    "k, v, _ = m._B['getenv'].call(1, [])",
    "print(v[k.index('SB_OUTER')])",
  ].join("\n")], "", d), "(['D1', 'D2'], ['x', 'xy'], (2, 1)) False\nfrom outside\n");
}));

test("matlabRelease and isMATLABReleaseOlderThan agree with version", () => {
  assert.deepEqual(matlab([
    "r = matlabRelease; disp(r.Release == \"R\" + version('-release')), disp(r.Stage), disp(r.Update), disp(class(r)), disp(isequal(r, matlabRelease))",
    "disp([isMATLABReleaseOlderThan(\"R2016b\"), isMATLABReleaseOlderThan('R2098a'), isMATLABReleaseOlderThan(r.Release)])",
    "disp([isMATLABReleaseOlderThan(r.Release, 'prerelease', 3), isMATLABReleaseOlderThan(r.Release, 'release', 0), isMATLABReleaseOlderThan(r.Release, 'release', 2)])",
    "r",
  ]), ["1", "release", "0", "matlabRelease", "1", "0   1   0", "0   0   1", "r =", "matlabRelease with properties:", "Release: \"R2023a\"", "Stage: \"release\"", "Update: 0"]);
  assert.deepEqual(errors(["r = matlabRelease; r.Date", "r = matlabRelease; r.Stage = 'x'", "isMATLABReleaseOlderThan('16b')", "isMATLABReleaseOlderThan('R2016b', 'beta')", "isMATLABReleaseOlderThan('R2016b', 'release', NaN)"]), [
    "matlabRelease: the Date property is not supported in Sagebrush.", "Unable to set the 'Stage' property of class 'matlabRelease' because it is read-only.",
    "isMATLABReleaseOlderThan: the release must be a full release name such as \"R2020b\".", "isMATLABReleaseOlderThan: the stage must be \"release\" or \"prerelease\".",
    "isMATLABReleaseOlderThan: the update must be a whole number, 0 or more."]);
});

test("license: matlab, and no toolbox", () => {
  assert.deepEqual(matlab([
    "license('inuse')", "s = license('inuse', 'Matlab'); disp(s.feature), disp(isempty(s.user))", "s = license('inuse', 'Signal_Toolbox'); disp(isempty(s.feature))",
    "disp([license('test', 'MATLAB'), license('test', 'Signal_Toolbox')])", "[a, b] = license('checkout', 'matlab'); disp(a), disp(isempty(b))",
    "[a, b] = license('checkout', 'Signal_Toolbox'); disp(a), disp(isempty(b))",
  ]), ["matlab", "matlab", "1", "1", "1     0", "1", "1", "0", "0"]);
  assert.deepEqual(errors(["license", "license('renew')", "license('test')"]), [
    "license: there is no license number, as Sagebrush needs no MATLAB license; this form is not supported.",
    "license: the first input must be 'inuse', 'test' or 'checkout'.", "Not enough input arguments."]);
});

test("mexext, namelengthmax, filemarker, matlabProcessID, prefdir, maxNumCompThreads, memory, computer", () => {
  assert.deepEqual(matlab([
    "disp(mexext), l = mexext('all'); disp(l(strcmp({l.arch}, computer('arch'))).ext), disp(numel(l))",
    "disp(namelengthmax), disp(filemarker), disp(class(matlabProcessID)), disp(matlabProcessID == matlabProcessID)",
    "disp([isvarname(repmat('a', 1, namelengthmax)), isvarname(repmat('a', 1, namelengthmax + 1)), isvarname(['a' char(233)])])",
    "s = jsondecode(['{\"' repmat('b', 1, 70) '\": 1}']); disp(numel(fieldnames(s){1}))",
    "disp(prefdir)",
    "n = maxNumCompThreads; disp(maxNumCompThreads(6) == n), disp(maxNumCompThreads('automatic')), disp(maxNumCompThreads == n)",
    "[c, n, e] = computer; disp(c), disp(n == 2^48 - 1), disp(e), disp(computer)",
  ]), ["mexa64", "mexa64", "3", "2048", ">", "uint64", "1", "1   0   0", "70", "/home/someone/.matlab/R2023a", "1", "6", "1", "GLNXA64", "1", "L", "GLNXA64"]);
  assert.deepEqual(errors(["maxNumCompThreads(0)", "maxNumCompThreads(2.5)", "maxNumCompThreads(Inf)", "prefdir(1)", "memory"]), [
    ...Array(3).fill("maxNumCompThreads: the input must be a positive integer or 'automatic'."),
    "prefdir: creating the settings folder is not supported in Sagebrush, which keeps no settings there.",
    "memory is available on Windows only; Sagebrush behaves as MATLAB on Linux."]);
});
