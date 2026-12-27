import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// inputParser (lib/_matlab_fn/language_inputparser.py).  What is expected follows the rules on MathWorks' pages for
// inputParser and its functions; messages the pages don't give are Sagebrush's own.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[], status = 0) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, status, r.stdout + r.stderr);
  return status ? r.stderr : r.stdout;
};
// (each call on a line of its own: ok, or the error's message)
const CHK = ["function chk(p, varargin)", "try, parse(p, varargin{:}), disp('ok'), catch e, disp(e.message), end", "end"];
const UNKNOWN = (n: string) => `'${n}' is not a recognized parameter. For a list of valid name-value pair arguments, see the documentation for this function.\n`;

test("inputParser: positional inputs, names, defaults, and the methods with a dot", () => {
  assert.equal(run([
    "p = inputParser; addRequired(p, 'mass', @isnumeric); p.addOptional('zone', 3); addParameter(p, 'Label', 'none'); addParamValue(p, 'edge', 11)",
    "parse(p, 20); disp(strjoin(fieldnames(p.Results)', ' ')); disp(strjoin(p.UsingDefaults, ' ')); disp(strjoin(p.Parameters, ' '))",
    "p.parse(20, 4, 'LABEL', 'x', edge=[1 2]); disp(p.Results.zone); disp(p.Results.Label); disp(p.Results.edge); disp(numel(p.UsingDefaults))",
    "parse(p, 20, 'zone', 8); disp(p.Results.zone); parse(p, 20, 4, 'zone', 9); disp(p.Results.zone)",
    "q = inputParser; addOptional(q, 'z', int8(5)); q.parse; disp(class(q.Results.z)); q.parse(); disp(q.UsingDefaults)",
  ]), "Label edge mass zone\nzone Label edge\nmass zone Label edge\n     4\nx\n     1     2\n     0\n     8\n     9\nint8\n    {'z'}\n");
});

test("inputParser: validation functions that return false, stop with an error, or return nothing", () => {
  assert.equal(run([
    "p = inputParser; addRequired(p, 'n', @(x) isnumeric(x) && x > 2); addOptional(p, 'how', 'up', @(x) any(validatestring(x, {'up', 'down'})));",
    "addParameter(p, 'k', -1, @(x) assert(x > 0, 'k is %d.', x)); addParameter(p, 'c', 'a', @(x) validateattributes(x, {'char'}, {}));",
    "chk(p, 1); chk(p, 'x'); chk(p, 5, 'down', 'k', 4, 'c', 'b'); chk(p, 5, 'left'); chk(p, 5, 'k', -7); chk(p, 5, 'c', 6)",
    "parse(p, 5); disp(p.Results.k)",
    "q = inputParser; addRequired(q, 'v', @(x) x > 0); chk(q, [1 2]); chk(q, 1); chk(q, NaN)",
    "r = inputParser; addRequired(r, 'v', @pos); chk(r, 0); chk(r, 1)",
    "function t = pos(x), t = x > 0; end", ...CHK,
  ]), "The value of 'n' is invalid. It must satisfy the function: @(x)isnumeric(x)&&x>2.\n" .repeat(2) +
    "ok\nThe value of 'how' is invalid. Expected input to match one of these values:\n\n'up', 'down'\n\nThe input, 'left', did not match any of the valid values.\n" +
    "The value of 'k' is invalid. k is -7.\nThe value of 'c' is invalid. Expected input to be one of these types:\n\nchar\n\nInstead its type was double.\n    -1\n" +
    "inputParser: the validation function of 'v' returned a value of class logical and size 1×2. In Sagebrush it must return one true or false, or nothing (for example @(x) any(validatestring(x, list))).\n" +
    "ok\nThe value of 'v' is invalid. It must satisfy the function: @(x)x>0.\nThe value of 'v' is invalid. It must satisfy the function: pos.\nok\n");
});

test("inputParser: what Sagebrush refuses inside a validation function is no verdict on the value", () => {
  assert.equal(run(["p = inputParser; addRequired(p, 'v', @(x) validateattributes(x, {'numeric'}, {'frob'})); chk(p, 3)", ...CHK]),
    "validateattributes: 'frob' is not one of the attributes.\n");
});

test("inputParser: case, shortened names and their priority", () => {
  assert.equal(run([
    "p = inputParser; addParameter(p, 'Width', 1); addParameter(p, 'Weight', 2); addParameter(p, 'We', 3); addOptional(p, 'option', 4);",
    "parse(p, 'wid', 5); disp(p.Results.Width); parse(p, 'we', 6); disp([p.Results.We p.Results.Weight]); chk(p, 'W', 7); chk(p, 'opt', 7)",
    "p.CaseSensitive = true; chk(p, 'width', 7); chk(p, 'Wid', 7); p.PartialMatching = false; chk(p, 'Wid', 7)",
    "q = inputParser; addParameter(q, 'stepSize', 1, 'PartialMatchPriority', 2); addParameter(q, 'stepCount', 1, @isnumeric, 'PartialMatchPriority', 1);",
    "parse(q, 'step', 9); disp([q.Results.stepSize q.Results.stepCount]); disp(isempty(lastwarn))", ...CHK,
  ]), "     5\n     6     2\n'W' is ambiguous: it matches more than one parameter name. Give more of the name.\n" + UNKNOWN("opt") + UNKNOWN("width") + "ok\n" + UNKNOWN("Wid") +
    "     1     9\n   0\n");
});

test("inputParser: KeepUnmatched", () => {
  assert.equal(run([
    "p = inputParser; addOptional(p, 'n', 1, @isnumeric); addParameter(p, 'alpha', 2); addParameter(p, 'alps', 3); chk(p, 'other', 5); disp(isempty(fieldnames(p.Unmatched)))",
    "p.KeepUnmatched = true; parse(p, 'other', 5, 'alp', 6, 'alpha', 7); disp(p.Unmatched); disp(p.Results.alpha); chk(p, 'other')",
    "parse(p, 4); disp(size(p.Unmatched)); disp(isempty(fieldnames(p.Unmatched)))", ...CHK,
  ]), "The value of 'n' is invalid. It must satisfy the function: isnumeric.\n   1\n    other: 5\n      alp: 6\n     7\nThe value of 'n' is invalid. It must satisfy the function: isnumeric.\n     1     1\n   1\n");
});

test("inputParser: structures", () => {
  assert.equal(run([
    "s.low = 3; s.high = 4; p = inputParser; addParameter(p, 'low', 0); addParameter(p, 'high', 0); addParameter(p, 'mid', 0);",
    "parse(p, 'mid', 1, s, 'low', 9); disp([p.Results.low p.Results.mid p.Results.high]); chk(p, struct('hi', 1))",
    "q = inputParser; q.StructExpand = false; addOptional(q, 'opts', 0); parse(q, s); disp(q.Results.opts.high); chk(q, 1, s)",
    "r = inputParser; addRequired(r, 'a', @isstruct); addOptional(r, 'b', 0); parse(r, s); disp(r.Results.a.low); try, parse(r, s, s), catch e, disp(contains(e.message, 'not supported')), end", ...CHK,
  ]), "     9     1     4\n" + UNKNOWN("hi") + "     4\nToo many input arguments.\n     3\n   1\n");
});

test("inputParser: too few and too many inputs, and mistakes in the scheme", () => {
  assert.equal(run([
    "p = inputParser; addRequired(p, 'a'); chk(p); chk(p, 1, 2); try, parse(p), catch e, disp(e.identifier), end",
    "addParameter(p, 'b', 2); chk(p, 1, 2, 3); chk(p, 1, 'b')",
    "try, addRequired(p, 'A'), catch e, disp(e.message), end", "try, addRequired(p, '2x'), catch e, disp(e.message), end",
    "try, addOptional(p, 'c'), catch e, disp(e.identifier), end", "try, parse(3), catch e, disp(e.message), end",
    "try, p.Results = 1; catch e, disp(e.identifier), end", "try, p.Colour = 1; catch e, disp(e.message), end", ...CHK,
  ]), "Not enough input arguments.\nToo many input arguments.\nMATLAB:minrhs\nExpected the name of a parameter, not a value of class double.\nThe name 'b' has no value after it: name-value arguments come in pairs.\n" +
    "addRequired: the input parser already has an input named 'a'.\naddRequired: the name must be text that is a valid variable name.\nMATLAB:minrhs\nUndefined function 'parse' for input arguments of type 'double'.\n" +
    "MATLAB:class:SetProhibited\nUnrecognized property 'Colour' for class 'inputParser'.\n");
});

test("inputParser: a handle, its display, and the values it holds", () => {
  assert.equal(run([
    "p = inputParser; q = p; q.FunctionName = \"area\"; disp(p.FunctionName); disp(class(p.FunctionName)); disp([q == p, isequal(p, q), isequal(p, inputParser), isa(p, 'handle'), isobject(p)])",
    "v = [1 2 3]; addOptional(p, 'v', v); v(1) = 9; parse(p); r = p.Results; r.v(2) = 8; disp(p.Results.v); c = {p}", "p",
    "a = [p inputParser]; disp(size(a)); disp(a == p); try, p(2), catch, disp('no'), end",
    "s = inputParser; addRequired(s, 'm'); parse(s, sparse([0 1])); disp(issparse(s.Results.m)); parse(s, []); disp(size(s.Results.m))",
    "delete(q); disp(isvalid(p))",
  ]), "area\nchar\n   1   1   0   1   1\n     1     2     3\n\nc =\n\n  1×1 cell array\n\n    {1×1 inputParser}\n\n\np = \n\n  inputParser with properties:\n\n" +
    "       FunctionName: 'area'\n      CaseSensitive: 0\n      KeepUnmatched: 0\n    PartialMatching: 1\n       StructExpand: 1\n         Parameters: {'v'}\n            Results: [1×1 struct]\n          Unmatched: [1×1 struct]\n      UsingDefaults: {'v'}\n\n     1     2\n   1   0\nno\n   1\n     0     0\n   0\n");
});

test("inputParser: an error's report names the function that called parse; a program's own parse comes first", () => {
  assert.match(run(["area(-1)", "function area(x)", "p = inputParser;", "addRequired(p, 'x', @(x) x > 0)", "parse(p, x)", "end"], 1), /^Error using area\nThe value of 'x' is invalid\./);
  assert.equal(run(["disp(parse(4))", "function y = parse(x)", "y = 2 * x;", "end"]), "     8\n");
});
