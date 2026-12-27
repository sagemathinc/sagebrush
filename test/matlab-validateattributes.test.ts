import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// validateattributes (lib/_matlab_validate.py): which inputs pass follows the rule its reference page gives for each attribute.
const cli = (code: string) => spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "-c", code], { encoding: "utf8", timeout: 120000 });
// (each call's arguments, and what it gives: "ok", or its identifier and message)
function check(cases: [string, string][]) {
  const r = cli(cases.map(([c]) => `try, validateattributes(${c}); disp('ok'), catch e, disp([e.identifier '|' strrep(e.message, newline, ' ')]), end`).join("\n"));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trimEnd().split("\n").map((x, i) => `${cases[i]?.[0]} => ${x}`), cases.map(([c, want]) => `${c} => ${want}`));
}
// (pass or fail alone: refused is what Sagebrush doesn't decide)
function verdicts(cases: [string, "ok" | "fails" | "refused"][]) {
  const r = cli(cases.map(([c]) => `try, validateattributes(${c}); disp('ok'), catch e, if contains(e.identifier, 'Unsupported'), disp('refused'), elseif startsWith(e.message, 'Expected '), disp('fails'), else, disp(e.message), end, end`).join("\n"));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trimEnd().split("\n").map((x, i) => `${cases[i]?.[0]} => ${x}`), cases.map(([c, want]) => `${c} => ${want}`));
}

test("validateattributes: shapes and sizes", () => {
  verdicts([
    ["ones(2,5), {'numeric'}, {'2d','3d','nonempty','size',[2 NaN],'numel',10,'nrows',2,'ncols',5,'ndims',2}", "ok"],
    ["ones(2,5,3), {'numeric'}, {'3d','ncols',5}", "ok"], ["ones(2,5,3), {'numeric'}, {'2d'}", "fails"], ["ones(2,1,1,2), {'numeric'}, {'3d'}", "fails"],
    ["zeros(1,0), {'numeric'}, {'row','vector'}", "ok"], ["zeros(1,0), {'numeric'}, {'nonempty'}", "fails"], ["[], {'numeric'}, {'square','2d'}", "ok"], ["[], {'numeric'}, {'scalar'}", "fails"],
    ["7, {'numeric'}, {'row','column','vector','scalar','square','diag'}", "ok"], ["[7;8], {'numeric'}, {'row'}", "fails"], ["[7 8], {'numeric'}, {'column'}", "fails"], ["ones(2), {'numeric'}, {'vector'}", "fails"],
    ["ones(2,3), {'numeric'}, {'square'}", "fails"], ["ones(2,3), {'numeric'}, {'size',[2 3 4]}", "fails"], ["ones(2,3), {'numeric'}, {'size',[2 3 1]}", "refused"],
    ["[3 0;0 5], {'numeric'}, {'diag'}", "ok"], ["[3 0;1 5], {'numeric'}, {'diag'}", "fails"], ["[3 1;0 5], {'numeric'}, {'diag'}", "fails"],
    ["sparse([3 0;0 5]), {'numeric'}, {'diag'}", "ok"], ["sparse([3 0;1 5]), {'numeric'}, {'diag'}", "fails"], ["sparse(2), {'numeric'}, {'nonsparse'}", "fails"],
    ["speye(300000), {'numeric'}, {'diag','binary','numel',9e10}", "ok"],
    ["'word', {'char'}, {'scalartext'}", "ok"], ["\"\", {'string'}, {'scalartext'}", "ok"], ["['a';'b'], {'char'}, {'scalartext'}", "fails"], ["[\"a\" \"b\"], {'string'}, {'scalartext'}", "fails"],
    ["{1,2,3}, {'cell'}, {'numel',3}", "ok"], ["{1,2,3}, {}, {'numel',4}", "fails"],
  ]);
});

test("validateattributes: values, NaN and Inf, classes", () => {
  verdicts([
    ["[], {'numeric'}, {'positive','integer','even','>',3,'increasing'}", "ok"],
    ["[0 -4 6], {'numeric'}, {'even','integer','finite'}", "ok"], ["[1 -3], {'numeric'}, {'odd'}", "ok"], ["Inf, {'numeric'}, {'even'}", "fails"], ["NaN, {'numeric'}, {'odd'}", "fails"], ["Inf, {'numeric'}, {'integer'}", "fails"],
    ["0, {'numeric'}, {'odd'}", "fails"], ["1.5, {'numeric'}, {'odd'}", "fails"], ["[true false], {'logical'}, {'binary'}", "ok"], ["uint8(2), {'uint8'}, {'binary'}", "fails"],
    ["Inf, {'numeric'}, {'nonnan','positive','>',9}", "ok"], ["Inf, {'numeric'}, {'finite'}", "fails"], ["[2 NaN], {'numeric'}, {'nonnan'}", "fails"], ["NaN, {'numeric'}, {'>',0}", "fails"], ["NaN, {'numeric'}, {'nonnegative'}", "fails"],
    ["0, {'numeric'}, {'nonnegative','>=',0,'<=',0}", "ok"], ["0, {'numeric'}, {'positive'}", "fails"], ["[2 0], {'numeric'}, {'nonzero'}", "fails"], ["4, {'numeric'}, {'<',4}", "fails"], ["4, {'numeric'}, {'>',4}", "fails"],
    ["sparse([1 0]), {'numeric'}, {'positive'}", "fails"], ["sparse([1 0]), {'numeric'}, {'nonnegative'}", "ok"], ["single(0.1), {'single'}, {'>=',0.1,'<=',0.1}", "ok"],
    ["3+4i, {'numeric'}, {'finite','nonnan','nonzero'}", "ok"], ["3+4i, {'numeric'}, {'real'}", "fails"], ["3+4i, {'numeric'}, {'positive'}", "fails"], ["3+4i, {'numeric'}, {'integer'}", "refused"], ["complex(3,0), {'numeric'}, {'real'}", "refused"],
    ["'a', {'char'}, {'positive'}", "refused"], ["1, {'numeric'}, {'nosuch'}", "refused"], ["1, {'numeric'}, {'numel'}", "refused"], ["1, {'numeric'}, {'numel',1.5}", "refused"],
  ]);
});

test("validateattributes: the order of a column's elements", () => {
  verdicts([
    ["[1 9;2 10], {'numeric'}, {'increasing','nondecreasing'}", "ok"], ["[1 9;2 9], {'numeric'}, {'increasing'}", "fails"], ["[1 9;2 9], {'numeric'}, {'nondecreasing'}", "ok"], ["[1 9;2 8], {'numeric'}, {'nondecreasing'}", "fails"],
    ["[5;4;-1], {'numeric'}, {'decreasing','nonincreasing'}", "ok"], ["[5;4;4], {'numeric'}, {'decreasing'}", "fails"], ["[5;4;4], {'numeric'}, {'nonincreasing'}", "ok"], ["[1;NaN], {'numeric'}, {'nondecreasing'}", "fails"], ["NaN, {'numeric'}, {'increasing'}", "fails"],
    ["cat(3,[1;2],[4;3]), {'numeric'}, {'increasing'}", "fails"], ["sparse([1 2;3 4]), {'numeric'}, {'increasing'}", "ok"],
    // (the page doesn't say whether a row is a vector here, or columns of one element)
    ["[1 2 3], {'numeric'}, {'increasing'}", "ok"], ["[1 3 2], {'numeric'}, {'increasing'}", "refused"],
  ]);
});

test("validateattributes: messages, identifiers and the names in them", () => {
  check([
    ["[2 -3], {'numeric'}, {'positive'}", "MATLAB:expectedPositive|Expected input to be positive."],
    ["-3, \"double\", \"nonnegative\", 5", "MATLAB:expectedNonnegative|Expected input number 5 to be nonnegative."],
    ["-3, {'double'}, {'positive'}, 'f', 'width'", "MATLAB:f:expectedPositive|Expected width to be positive."],
    ["2.5, {'double'}, {'integer'}, \"f\", 'width', 3", "MATLAB:f:expectedInteger|Expected input number 3, width, to be integer-valued."],
    ["-3, {'double'}, {'positive'}, '', '', 2", "MATLAB:expectedPositive|Expected input number 2 to be positive."],
    ["-3, {'double'}, {'positive'}, missing, string(missing)", "MATLAB:expectedPositive|Expected input to be positive."],
    ["ones(2,6), {'double'}, {'size',[3 6]}", "Sagebrush:validateattributes:not_size|Expected input to be of size 3x6 when it is actually size 2x6."],
    ["ones(2,6), {'double'}, {'numel',7,'ncols',2}", "MATLAB:incorrectNumel|Expected input to be an array with number of elements equal to 7."],
    ["ones(2,3), {'double'}, {'square'}, 'f', 'width'", "Sagebrush:validateattributes:not_square|Expected width to be a matrix with as many rows as columns."],
    ["ones(2,3), {'double'}, {'nrows',4}", "Sagebrush:validateattributes:not_nrows|Expected input to be an array whose number of rows is 4."],
    ["4, {'double'}, {'>=',5}", "Sagebrush:validateattributes:not_at_least|Expected input to be an array with all of the values >= 5."],
    ["'q', [\"numeric\" \"cell\"], {}, 'f'", "MATLAB:f:invalidType|Expected input to be one of these types:  double, single, uint8, uint16, uint32, uint64, int8, int16, int32, int64, cell  Instead its type was char."],
    ["1, {'numeric'}, {}, 'f', 'x', 1, 1", "MATLAB:TooManyInputs|Too many input arguments."],
  ]);
  const r = cli("validateattributes(12, {'numeric'}, {'<=', 11}, 'volume')");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^Error using volume\nExpected input to be an array with all of the values <= 11\.\n/);
  assert.match(cli("validateattributes(12, {'numeric'}, {'<=', 11})").stderr, /^Expected input to be an array/);
});
