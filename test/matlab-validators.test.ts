import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Validation functions, fullfile, clock, complex and numeric display as their MathWorks pages describe them: findings of
// issues #2893, #2885, #2902 and #2903.
function run(lines: string[], env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-validators-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n") + "\nfunction r = accepts(f, varargin)\ntry, f(varargin{:}); r = true; catch e, r = false; "
      + "if ~startsWith(e.identifier, 'MATLAB:validators:'), disp(e.message), end, end\nend\n");
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "main.m"],
      { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.split("\n").filter((x) => x.trim() !== "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("validation functions accept and refuse what their pages say", () => {
  const cases: [string, boolean][] = [
    ["@mustBeNonsparse, sparse(1)", false], ["@mustBeNonsparse, 1", true], ["@mustBeSparse, 1", false], ["@mustBeSparse, sparse(1)", true], ["@mustBeSparse, []", true],
    ["@mustBeReal, complex(1, 0)", false], ["@mustBeReal, 1", true], ["@mustBeNonmissing, {'a', ''}", false], ["@mustBeNonmissing, {'a'}", true],
    ["@mustBeText, ['ab'; 'cd']", false], ["@mustBeText, {['ab'; 'cd']}", false], ["@mustBeText, {'a', ''}", true], ["@mustBeText, ''", true],
    ["@mustBeTextScalar, ['a'; 'b']", false], ["@mustBeNonzeroLengthText, [\"a\" \"b\"]", true], ["@mustBeNonzeroLengthText, [\"a\" \"\"]", false],
    ["@mustBeVector, zeros(1, 0)", true], ["@mustBeVector, []", false], ["@mustBeVector, [], 'allow-all-empties'", true], ["@mustBeVectorOrEmpty, zeros(0, 3)", true], ["@mustBeVectorOrEmpty, ones(2)", false],
    ["@mustBeRow, zeros(1, 0)", true], ["@mustBeRow, [1; 2]", false], ["@mustBeColumn, [1; 2]", true], ["@mustBeColumn, [1 2]", false],
    ["@mustBeMatrix, []", true], ["@mustBeMatrix, ones(2, 3, 2)", false], ["@mustBeScalar, 3", true], ["@mustBeScalar, zeros(0, 1)", false],
    ["@mustBeFloat, single(1)", true], ["@mustBeFloat, int8(1)", false], ["@mustBeFolder, [\".\" \".\"]", true], ["@mustBeFile, 'none'", false],
    ["@mustBeInRange, [0 1], 0, 1", true], ["@mustBeInRange, 0, 0, 1, 'exclude-lower'", false], ["@mustBeInRange, 1, 0, 1, 'exclude-lower'", true],
    ["@mustBeInRange, 0.5, 0, 1, 'exclude-lower', 'exclude-upper'", true], ["@mustBeBetween, [3 4 5], 0, 5, 'open'", false], ["@mustBeBetween, [3 4 5], 0, 5", true],
    ["@mustBeBetween, 5, 0, 5, 'openleft'", true], ["@mustBeBetween, 5, 0, 5, 'closedleft'", false], ["@mustBePositive, 1i", false], ["@mustBePositive, 2 - 1i", true], ["@mustBeInteger, 1i", true], ["@mustBeInteger, 1.5i", false],
  ];
  const out = run([`r = [${cases.map(([c]) => `accepts(${c})`).join(" ")}]; fprintf('%d\\n', r);`]);
  assert.deepEqual(out.map((x, i) => `${cases[i][0]} ${x}`), cases.map(([c, ok]) => `${c} ${ok ? 1 : 0}`));
  assert.deepEqual(run(["try, mustBeInRange(255, 0, 1), catch e, disp(e.message), end", "try, mustBeBetween([3 4 5], 0, 5, \"open\"), catch e, disp(e.message), end"]),
    ["Value must be greater than or equal to 0, and less than or equal to 1.", "Value must be within the range specified by 0 and 5."]);
});

test("the messages of mustBeA, mustBeMember, mustBeNonsparse and mustBeNonempty, alone and in an arguments block", () => {
  const caught = (call: string) => `try, ${call}, catch e, disp(e.message), disp(e.identifier), end`;
  assert.deepEqual(run([caught("mustBeA(int16(4), [\"cell\", \"logical\"])"), caught("mustBeA('x', {'double', 'struct'})")]), [
    "Value must be of the following types: 'cell' or 'logical'.", "MATLAB:validators:mustBeA",
    "Value must be of the following types: 'double' or 'struct'.", "MATLAB:validators:mustBeA"]);
  assert.deepEqual(run([caught("mustBeMember('north', {'left', 'right'})"), caught("pick(1, 'up')"), caught("mustBeMember('no', \"yes\")"), "mustBeMember('left', {'left', 'right'})",
    "function pick(n, side)", "arguments", "n", "side {mustBeMember(side, {'left', 'right'})}", "end", "end"]), [
    "Value", "    'north'", "must be a member of this set:", "    'left'", "    'right'", "MATLAB:validators:mustBeMember",
    "Invalid argument at position 2. Value", "    'up'", "must be a member of this set:", "    'left'", "    'right'", "MATLAB:validators:mustBeMember",
    "Value", "    'no'", "must be a member of this set:", "    'yes'", "MATLAB:validators:mustBeMember"]);
  assert.deepEqual(run([caught("mustBeNonsparse(sparse([0 7]))"), "mustBeNonsparse(sparse(0, 3))", caught("dense(sparse(2))"),
    "function dense(S)", "arguments", "S {mustBeNonsparse}", "end", "end"]), [
    "Value must not be sparse.", "MATLAB:validators:mustBeNonsparse",
    "Invalid argument at position 1. Value must not be sparse.", "MATLAB:validators:mustBeNonsparse"]);
  // (as isempty decides: a map without keys is empty)
  assert.deepEqual(run(["m = containers.Map('KeyType', 'double', 'ValueType', 'any');", caught("mustBeNonempty(m)"), "m(3) = 'c'; mustBeNonempty(m)",
    caught("mustBeNonempty(sparse(0, 2))"), "mustBeNonempty(sparse(2, 2)), mustBeNonempty(\"\"), mustBeNonempty(struct()), mustBeNonempty(NaN)"]), [
    "Value must not be empty.", "MATLAB:validators:mustBeNonempty", "Value must not be empty.", "MATLAB:validators:mustBeNonempty"]);
});

test("fullfile: arrays of names, '.' parts, separators at the ends", () => {
  assert.deepEqual(run([
    "c = fullfile('a', {'b'; 'c'}); disp([size(c) iscellstr(c)]), fprintf('%s ', c{:}), fprintf('\\n')",
    "s = fullfile(\"a\", [\"b\" \"c\"]); disp(class(s)), fprintf('%s ', s), fprintf('\\n')",
    "x = {fullfile('a', '.', 'b'), fullfile('//a', 'b'), fullfile('a/', '/b//'), fullfile('a', '..', 'b'), fullfile('a', '.'), fullfile('/', 'a'), fullfile('a', '')}; fprintf('%s\\n', x{:})",
  ]), ["     2     1     1", "a/b a/c ", "string", "a/b a/c ", "a/b", "//a/b", "a/b/", "a/../b", "a/.", "/a", "a"]);
});

test("complex: a complex value unchanged, sparse parts, sizes; double keeps complex storage", () => {
  assert.deepEqual(run([
    "z = complex(sparse([1 0; 0 2]), sparse([0 0; 0 3])); disp([issparse(z) isequal(full(z), [1 0; 0 2+3i])])",
    "disp([isreal(complex(sparse(1))) isreal(double(complex(1, 0))) isreal(double(complex(single(1), 0))) imag(complex(1i))])",
    "try, complex([1 2], [3; 4]), catch e, disp(e.message), end",
  ]), ["   1   1", "     0     0     0     1", "complex: the real and imaginary parts must have the same size, or one must be a scalar."]);
});

test("display: subnormal scale factors, singles in format long, complex numbers in e-notation, disp with an output", () => {
  assert.deepEqual(run([
    "disp([3*eps*realmin, 0])", "disp(realmax(\"like\", single(1i)))", "format long", "disp(complex(single(0.125), single(-0.25)))", "disp(sparse(single(0.125)))", "disp(complex(0.125, -0.25))",
    "try, x = disp(1); catch e, disp(e.message), end",
  ]), ["  1.0e-322 *", "    0.1482         0", "  3.4028e+38 +0.0000e+00i", "  0.1250000 - 0.2500000i", "   (1,1)      0.1250000", "  0.125000000000000 - 0.250000000000000i", "Too many output arguments."]);
});

test("clock is the local time; cputime, verLessThan, version, beep and randperm's count", () => {
  assert.deepEqual(run([
    "[c, tf] = clock; d = datetime('now'); disp([size(c) tf]), disp(abs(seconds(d - datetime(c))) < 60)",
    "disp([cputime < 3600, verLessThan('matlab', '999.0'), verLessThan('matlab', '9.5')]), disp(version('-release'))",
    "beep off; s = beep; disp(s)", "try, randperm(1, 2), catch, disp('refused'), end",
  ], { TZ: "Asia/Tokyo" }), ["     1     6     0", "   1", "   1   1   0", "2023a", "off", "refused"]);
});

test("clock is the time in the system's zone, ten hours behind UTC in Etc/GMT+10 (issue #9986)", () => {
  const hour = (t: number) => new Date(t - 10 * 3600e3).getUTCHours();
  const before = hour(Date.now());
  const got = Number(run(["c = clock; disp(c(4))"], { TZ: "Etc/GMT+10" })[0]);
  // (the hour may turn while it runs)
  assert.ok(got === before || got === hour(Date.now()), `clock gave hour ${got}, the zone's is ${before}`);
});
