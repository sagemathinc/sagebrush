import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/language_names.py. The expected values follow from the rules on the functions' documentation pages.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const refused = (calls: string[]) => run(calls.map((c) => `try, x = ${c}; disp('no error'), catch e, disp(e.message), end`)).trimEnd().split("\n");

test("namelengthmax, and functions two namespaces deep: handles, unknown members", () => {
  assert.equal(run([
    "disp(namelengthmax)",
    "f = @matlab.lang.makeValidName; disp(f('3d'))",
    "c = cellfun(@matlab.lang.makeValidName, {'1', 'b c'}, 'UniformOutput', false); disp(strjoin(c))",
    "try, matlab.lang.nothing(1), catch e, disp(e.message), end",
  ]), "        2048\nx3d\nx1 bC\nUnrecognized function or variable 'matlab.lang.nothing'.\n");
});

test("matlab.lang.makeValidName: whitespace, replacement styles, prefix, kinds and sizes", () => {
  assert.equal(run([
    "c = {'net %', 'a/b', '2nd run'; 'ok', '_k', sprintf('p \\t q R')};",
    "[n, t] = matlab.lang.makeValidName(c); disp(size(n)); disp(strjoin(n(:)', ' ')); disp(class(t)); disp(t)",
    "n = matlab.lang.makeValidName(c, 'ReplacementStyle', 'hex'); disp(strjoin(n(:)', ' '))",
    "n = matlab.lang.makeValidName(c, ReplacementStyle=\"delete\", Prefix=\"v_\"); disp(strjoin(n(:)', ' '))",
    // (the prefix comes after the replacement)
    "disp(matlab.lang.makeValidName('+up', ReplacementStyle='delete')); disp(matlab.lang.makeValidName('+up'))",
    "disp(matlab.lang.makeValidName('')); disp(matlab.lang.makeValidName(char([233 97])))",
    "[n, t] = matlab.lang.makeValidName(\"a b\"); disp(class(n)); disp(n); disp(t)",
    "disp(size(matlab.lang.makeValidName(strings(0, 3)))); disp(size(matlab.lang.makeValidName({})))",
    "disp(length(matlab.lang.makeValidName(repmat('a', 1, 2048))))",
  ]), "     2     3\nnet_ ok a_b x_k x2ndRun pQR\nlogical\n   1   1   1\n   0   1   1\n"
    + "net0x25 ok a0x2Fb x_k x2ndRun pQR\nnet ok ab v__k v_2ndRun pQR\nup\nx_up\nx\nx_a\nstring\naB\n   1\n     0     3\n     0     0\n        2048\n");
});

test("matlab.lang.makeValidName refuses what its page leaves open, and wrong inputs", () => {
  const f = "matlab.lang.makeValidName";
  const want: [string, RegExp][] = [
    [`${f}('end')`, /keyword/], [`${f}('f+or', ReplacementStyle='delete')`, /keyword/], [`${f}(' ab')`, /whitespace before/],
    [`${f}(char(233), ReplacementStyle='hex')`, /ASCII/], [`${f}(char([97 160]))`, /code 160/], [`${f}(repmat('a', 1, 2049))`, /namelengthmax/],
    [`${f}('a', Prefix='if')`, /Prefix/], [`${f}('a', Prefix='_')`, /Prefix/], [`${f}('a', ReplacementStyle='none')`, /ReplacementStyle/],
    [`${f}('a', 'Other', 'b')`, /unknown option/], [`${f}('a', 'Prefix')`, /pairs/], [`${f}(5)`, /not double/], [`${f}({1})`, /character vectors/],
    [`${f}(['ab'; 'cd'])`, /matrix/], [`${f}(string(missing))`, /missing/], [`${f}()`, /Not enough input/],
  ];
  const got = refused(want.map((w) => w[0]));
  want.forEach(([call, rx], i) => assert.match(got[i] as string, rx, call));
});

test("matlab.lang.makeUniqueStrings: duplicates, exclusions, places, lengths", () => {
  const f = "matlab.lang.makeUniqueStrings";
  assert.equal(run([
    `[u, t] = ${f}(["a"; "b"; "a"]); disp(class(u)); disp(size(u)); disp(strjoin(u', ' ')); disp(t')`,
    `disp(${f}('a', {'a', 'a_1'})); disp(${f}('b', "a"))`,
    `aa = 3; disp(${f}('aa', who))`,
    `disp(strjoin(${f}({'a_1', 'a', 'a', 'A'})))`,
    // (outside the places chosen nothing changes, and the chosen ones differ from it)
    `disp(strjoin(${f}({'a', 'a', 'a', 'a'}, logical([0 1 1 0]))))`,
    `disp(strjoin(${f}({'a', 'a', 'b', 'b'}, 1:3))); disp(strjoin(${f}({'a', 'a'}, 1:0)))`,
    // (cut to the length; the number's digits come off the stem)
    `[u, t] = ${f}([repmat({'wxyz9'}, 1, 11) {'longer'}], 1:11, 4); disp(strjoin(u([1 2 10 11 12]))); disp(t([1 12]))`,
    `disp(strjoin(${f}({'abcdX', 'abcdY', 'abceZ'}, {}, 4)))`,
    `disp(size(${f}({}))); u = ${f}(repmat({'q'}, 1, 3000)); disp(u{end}); disp(numel(unique(u)))`,
  ]), "string\n     3     1\na b a_1\n   0   0   1\na_2\nb\naa_1\na_1 a a_2 A\na a_1 a_2 a\na a_1 b_1 b\na a\nwxyz wx_1 wx_9 w_10 longer\n   1   0\n"
    + "abcd ab_1 abce\n     0     0\nq_2999\n        3000\n");
});

test("matlab.lang.makeUniqueStrings refuses what its page leaves open, and wrong inputs", () => {
  const f = "matlab.lang.makeUniqueStrings";
  const want: [string, RegExp][] = [
    [`${f}({'a', 'a', 'a_1'})`, /later element/], [`${f}({'a', 'a'}, {}, 2)`, /at most 2 characters/], [`${f}({'a', 'a'}, [])`, /use \{\}/],
    [`${f}({'a', 'a'}, [2 1])`, /increasing/], [`${f}({'a', 'a'}, [1 3])`, /from 1 to 2/], [`${f}({'a', 'a'}, [1 NaN])`, /from 1 to 2/],
    [`${f}({'a', 'a'}, 1i)`, /real/], [`${f}({'a', 'a'}, [true; true])`, /size of S/], [`${f}({'a', 'a'}, {}, Inf)`, /integer/],
    [`${f}({'a', 'a'}, {}, 2.5)`, /integer/], [`${f}(5)`, /not double/], [`${f}()`, /Not enough input/],
  ];
  const got = refused(want.map((w) => w[0]));
  want.forEach(([call, rx], i) => assert.match(got[i] as string, rx, call));
});
