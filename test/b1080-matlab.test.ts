// Audit B1080, MATLAB mode: null assignment, empty right sides, brace assignment, dot, factor, fzero, linspace, cummin/cummax, cross, cell conversion, validateattributes (MATLAB R2026b recordings).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const cli = __dirname + "/../src/cli.js";
type Row = [string, string[]];

function matlab(item: number, rows: Row[]) {
  test(`B1080 #${item} MATLAB recordings`, () => {
    const source = rows.map(([expr]) =>
      `try, ${expr}; fprintf('@@OK|\\n'); catch err, fprintf('@@%s|%s\\n',err.identifier,strrep(err.message,sprintf('\\n'),' ')); end`).join("\n");
    const run = spawnSync(process.execPath, [cli, "--matlab", "-c", source], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    const actual = run.stdout.split("\n").filter((line) => line.startsWith("@@"))
      .map((line) => line.slice(2).split("|"));
    assert.deepEqual(actual, rows.map(([, expected]) => expected));
  });
}

const badNull = ["MATLAB:badnullassign", "A null assignment can have only one non-colon index."];
const emptyRhs = ["MATLAB:matrix:singleSubscriptNumelMismatch",
  "Unable to perform assignment because the left and right sides have a different number of elements."];
const sparseEmptyRhs = ["MATLAB:index_assign_element_count_mismatch",
  "In an assignment  A(I) = B, the number of elements in B and I must be the same."];
matlab(7, [
  ["A=1; A(1,1)=[]", badNull],
  ["A=reshape(1:4,2,2); A(1:2,2)=[]", badNull],
]);
matlab(8, [
  ["A=1; E=[]; A(1)=E", emptyRhs],
  ["A=1; A(1)=zeros(0,0)", emptyRhs],
  ["A=sparse([1 2]); E=[]; A(1)=E", sparseEmptyRhs],
  ["A=sparse([1 2]); A(1)=zeros(0,0)", sparseEmptyRhs],
]);
matlab(9, [
  ["A={1 2}; A{:}=9", ["MATLAB:index:expected_one_output_for_assignment",
    "Assigning to 2 elements using a simple assignment statement is not supported. Consider using comma-separated list assignment."]],
]);
matlab(10, [
  ["dot([1 2],[1;2],1)", ["MATLAB:dot:InputSizeMismatch", "A and B must be same size."]],
]);
const invalidFactor = ["MATLAB:factor:InputNotPosInt", "N must be a real nonnegative integer."];
matlab(11, [
  ["factor(0.5)", invalidFactor],
  ["factor(-1)", invalidFactor],
  ["factor(NaN)", invalidFactor],
  ["factor(2+1i)", invalidFactor],
  ["factor([1 2])", ["MATLAB:factor:NonScalarInput", "N must be a scalar."]],
]);

matlab(18, [
  // (the identifier is the recorded one, the words are Sagebrush's own)
  ["[xq, fq] = fzero(@(x) NaN, 1)", ["MATLAB:fzero:ValueAtInitGuessComplexOrNotFinite",
    "fzero: the function's value at the start x = 1 must be real and finite."]],
]);
matlab(19, [["linspace(1,2,'a')", ["OK", ""]]]);
matlab(20, [
  ["[v,i]=cummin(1)", ["MATLAB:maxlhs", "Too many output arguments."]],
  ["[v,i]=cummin([3 1 2])", ["MATLAB:maxlhs", "Too many output arguments."]],
  ["[v,i]=cummax(1)", ["MATLAB:maxlhs", "Too many output arguments."]],
]);
matlab(21, [["cross(ones(3),ones(3),1,2)", ["MATLAB:TooManyInputs", "Too many input arguments."]]]);
matlab(22, [["A=[1 2 3]; A(2)={}", ["MATLAB:invalidConversion", "Conversion to double from cell is not possible."]]]);

matlab(27, [["validateattributes(1,{'char'},{})", ["MATLAB:invalidType",
  "Expected input to be one of these types:  char  Instead its type was double."]]]);

// (review rows: a literal [] or '' deletes only from an array; a map stores the value, '' as an empty char, as
// MATLAB documents and as before this change)
matlab(8, [
  ["M=containers.Map(); M('k')=''; assert(strcmp(class(M('k')),'char') && isempty(M('k')))", ["OK", ""]],
  ["M=containers.Map('KeyType','char','ValueType','char'); M('k')=''; assert(ischar(M('k')) && isempty(M('k')))", ["OK", ""]],
  ["M=containers.Map(); M('k')=[]; assert(strcmp(class(M('k')),'double') && isempty(M('k')))", ["OK", ""]],
  // (an empty value into a struct array: the vendored test_null_assignment.m's message; [] still deletes)
  ["S=struct('a',{1,2,3}); S(2)=zeros(0,0)", ["", "Assignment between unlike types is not allowed."]],
  ["S=struct('a',{1,2,3}); S(2)=[]; assert(numel(S)==2)", ["OK", ""]],
]);
// (growth past MATLAB's 2^48-byte limit is refused before any index is made)
matlab(7, [
  ["A=zeros(2^45,0); A(:,1)=1", ["MATLAB:pmaxsize", "Requested array exceeds the maximum possible variable size."]],
  ["A=zeros(2^40,0); A(:,1)=1", ["MATLAB:array:SizeLimitExceeded",
    "Requested 1099511627776x1 (8192.0GB) array exceeds maximum array size preference (5.0GB) and might cause MATLAB to become unresponsive."]],
]);
// (validateattributes with the function name, variable name and argument index: a passing input passes)
matlab(27, [
  ["validateattributes(1,{'numeric'},{},'f')", ["OK", ""]],
  ["validateattributes(1,{'numeric'},{},'f','x',2)", ["OK", ""]],
  ["validateattributes(1,{'char'},{},'')", ["MATLAB:invalidType",
    "Expected input to be one of these types:  char  Instead its type was double."]],
  ["x=validateattributes(1,{'numeric'},{},'f')", ["MATLAB:maxlhs", "Too many output arguments."]],
  ["x=validateattributes(1,{'numeric'},{})", ["MATLAB:maxlhs", "Too many output arguments."]],
  ["validateattributes(1,{'char'},{},'f','x',2)", ["Sagebrush:validateattributes:UnsupportedAttributes",
    "validateattributes: a failure naming the function, variable or argument index is not supported yet."]],
]);
