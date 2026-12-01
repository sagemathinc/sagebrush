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
  ["[xq, fq] = fzero(@(x) NaN, 1)", ["MATLAB:fzero:ValueAtInitGuessComplexOrNotFinite",
    "Initial function value must be finite and real."]],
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
