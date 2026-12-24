import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Structures, cell arrays, cellfun and indexed assignment where the result was silently wrong or a documented form was
// refused (audits #2997, #3083, #3407): each expected value is what MathWorks' page of the function states.
const cli = join(__dirname, "..", "src", "cli.js");

function run(text: string) {
  const dir = mkdtempSync(join(tmpdir(), "sb-structcell-"));
  try {
    writeFileSync(join(dir, "main.m"), text);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** rows of statements and a condition that is true after them; prints those that are not */
function checks(rows: [string, string][]) {
  assert.equal(run(rows.map(([s, c], i) =>
    `clear S A C x n b, try, ${s} r = ${c}; catch e, r = false; disp(e.message), end, if ~isequal(r, true), disp('row ${i}: ${(s + c).replace(/'/g, "''")}'), end`).join("\n")), "");
}

/** each statement stops with an error whose message contains the text */
function errors(rows: [string, string][]) {
  const out = run(rows.map(([s]) => `clear S A C x n b, try, ${s} disp('no error'), catch e, disp(e.message), end`).join("\n")).trimEnd().split("\n");
  assert.equal(out.length, rows.length, out.join("\n"));
  rows.forEach(([s, text], i) => assert.ok(out[i].includes(text), `${s}: ${out[i]}`));
}

test("indexed assignment and deletion: sizes must agree, and selecting nothing changes nothing", () => {
  checks([
    ["A = magic(3); A(false) = [];", "isequal(A, magic(3))"],
    ["A = magic(3); A(5) = [];", "isequal(size(A), [1 8])"],
    ["A = zeros(0,16,5); A(:,:,1:0) = zeros(3,0);", "isequal(size(A), [0 16 5])"],
    ["a = zeros(0,0); a([],:) = 1.5; b = zeros(0,0); b(:,[]) = 1.5;", "isequal(size(a), [0 1]) && isequal(size(b), [1 0])"],
    ["a = zeros(0,0); a(:,[]) = zeros(3,0);", "isequal(size(a), [3 0])"],
    ["a = zeros(0,3); a([],:) = 1.5;", "isequal(size(a), [0 3])"],
    ["a = zeros(0,3); a(:,[]) = 1.5;", "isequal(size(a), [0 3])"],
    ["a = zeros(3,0); a([],:) = 1.5;", "isequal(size(a), [3 0])"],
    ["a = zeros(0,16,5); a(:,:,1:0) = 1.5;", "isequal(size(a), [0 16 5])"],
    ["a = zeros(0,0); a([],:) = zeros(3,0);", "isequal(size(a), [0 0])"],
    ["a = cell(0,0); a([],:) = cell(3,0);", "isequal(size(a), [0 0])"],
    ["a = zeros(0,0); a([],:) = zeros(0,3);", "isequal(size(a), [0 3])"],
    ["a = zeros(0,0); a(:,[]) = zeros(1,0);", "isequal(size(a), [1 0])"],
    ["a = zeros(0,0); a(:,:,[]) = zeros(2,3,0);", "isequal(size(a), [2 3 0])"],
    ["a = zeros(0,0); a(:,:,[]) = 1.5;", "isequal(size(a), [1 1 0])"],
    ["a = zeros(0,0,0); a([],:,:) = zeros(3,0);", "isequal(size(a), [0 0 0])"],
    ["a = zeros(0,2,3); a(:,[],4) = zeros(3,0);", "isequal(size(a), [0 2 3])"],
    // (single dimensions in the right side; an assignment that doesn't conform may be an error or leave a as it is)
    ["a = zeros(0,0); try, a([],:,1) = zeros(0,1,3); catch, end;", "isequal(size(a), [0 0])"],
    ["a = cell(0,0); try, a([],:,1) = cell(0,1,3); catch, end;", "isequal(size(a), [0 0])"],
    ["a = zeros(0,0); try, a([],:,:) = zeros(0,2,1,3); catch, end;", "isequal(size(a), [0 0])"],
    ["a = zeros(0,0); a([],:,1) = zeros(0,3);", "isequal(size(a), [0 3])"],
    ["a = zeros(0,0); a([],:) = zeros(0,1,3);", "isequal(size(a), [0 3])"],
    ["a = zeros(0,0); a(:,[],2) = zeros(1,3,0);", "isequal(size(a), [3 0 2])"],
    ["a = zeros(0,0); a([],:,:) = zeros(0,1,3);", "isequal(size(a), [0 1 3])"],
    ["A = zeros(3); A(1,:) = [1;2;3];", "isequal(A(1,:), 1:3)"],
    ["A = zeros(2,2,2); A(:,1,:) = [1 2;3 4];", "isequal(A(:,1,2), [2;4])"],
    ["A = []; A(:,:) = [1 2;3 4];", "isequal(A, [1 2;3 4])"],
    ["A = [1 2];", "isequal(size(A(false)), [0 0]) && isequal(size(A(A > 5)), [1 0])"],
    ["C = {1;2};", "isequal(size(C(false)), [0 0])"],
    ["A = [\"a\",\"b\"];", "isequal(size(A(:,:,1)), [1 2])"],
  ]);
  errors([
    ["A = zeros(2); A(:,:) = [1 2 3 4];", "size of the left side is 2-by-2 and the size of the right side is 1-by-4"],
    ["C = cell(2); C(:,:) = {1,2,3,4};", "size of the left side"],
  ]);
});

test("c{...} and s.f with several values are no base of a further index", () => {
  errors([
    ["C = {1:2,3:4}; x = C{:}(1);", "comma-separated list with 2 values"],
    ["C = {{1,2},{3}}; x = C{:}{1};", "comma-separated list with 2 values"],
    ["S = struct('a',{[1 2],[3 4]}); x = S.a(1);", "comma-separated list with 2 values"],
    ["S = struct('a',{[1 2],[3 4]}); x = S.('a')(2);", "comma-separated list with 2 values"],
    ["S = struct('a',{struct('b',1),struct('b',2)}); x = S.a.b;", "comma-separated list with 2 values"],
    ["S = struct('a',{{1},{2}}); x = {S.a{1}};", "comma-separated list with 2 values"],
  ]);
  checks([
    ["S = struct('a',{[1 2],[3 4]});", "S(2).a(1) == 3 && isequal([S.a], 1:4)"],
    ["S = struct('a',{[1 2],[3 4]}); x = S.a;", "isequal(x, [1 2])"],
    ["C = {{1,2},3};", "C{1}{2} == 2"],
    ["C = {struct('a',{1,2})};", "C{1}(2).a == 2"],
  ]);
});

test("struct: sizes, names, and assignment between structures", () => {
  checks([
    ["S = struct([]);", "isstruct(S) && isequal(size(S), [0 0]) && isempty(fieldnames(S))"],
    ["S = struct([]); S(1) = struct('a',4);", "S.a == 4"],
    ["S = struct([]); S(end+1).a = 3; S(end+1).a = 4;", "isequal([S.a], [3 4])"],
    ["S = struct('a',1,'a',2);", "isequal(fieldnames(S), {'a'}) && S.a == 2 && ~isfield(rmfield(S,'a'),'a')"],
    ["S = struct('a',1,'b',2); S(2) = struct('b',3,'a',4);", "isequal([S.a], [1 4])"],
    ["S = struct('a',1); S(3).b = 5;", "isequal(fieldnames(S), {'a';'b'}) && isempty(S(1).b) && isempty(S(3).a) && S(3).b == 5"],
    ["S = struct('a',{}); S(2) = struct('a',4);", "isequal(size(S), [1 2]) && isempty(S(1).a)"],
    ["S = struct('a',cell(0,3));", "isequal(size(S), [0 3])"],
    ["S = struct('end',1);", "isequal(fieldnames(S), {'end'})"],
    ["S = struct('a',{1,2}); [S.('a')] = deal(3,4);", "isequal([S.a], [3 4])"],
    ["S = struct('a',{1,2}); n = 'a'; [S(1:2).(n), b] = deal(7,8,9);", "isequal([S.a b], 7:9)"],
    ["S = struct('a',1,'b',2,'c',3);", "isequal(fieldnames(rmfield(S,[\"a\",\"b\"])), {'c'}) && isequal(fieldnames(rmfield(S,['a';'b'])), {'c'})"],
  ]);
  errors([
    ["struct('a',{1,2},'b',{3;4});", "dimensions of input cell arrays must match"],
    ["struct('a',cell(0,2),'b',cell(0,3));", "dimensions of input cell arrays must match"],
    ["S = struct('a',1); S(2) = struct('b',2);", "dissimilar structures"],
    ["[struct('a',1), struct('b',{})];", "their fields be the same"],
    ["struct('1a',2);", "Invalid field name"],
    ["S = struct(); S.('a.b') = 1;", "Invalid field name"],
    ["S = struct(); S.(repmat('a',1,2049)) = 1;", "Invalid field name"],
  ]);
});

test("cellfun and arrayfun: uniform outputs of any one class, options, names and statements", () => {
  checks([
    ["x = cellfun(@(v) v, {complex(single(1),single(2))});", "x == 1+2i && isa(x,'single')"],
    ["x = cellfun(@(v) {v}, {1,'a'});", "isequal(x, {1,'a'})"],
    ["x = cellfun(@(v) string(v), {'a','b';'c','d'});", "isequal(x, [\"a\" \"b\";\"c\" \"d\"])"],
    ["x = cellfun(@(v) struct('a',v), {1,2;3,4});", "isequal(size(x), [2 2]) && x(2,1).a == 3"],
    ["x = arrayfun(@(k) datetime(2020,1,k), [1 2;3 4]);", "isequal(size(x), [2 2]) && x(2,1) == datetime(2020,1,3)"],
    ["x = cellfun(@(v) v, {1,2}, 'uni', 0);", "isequal(x, {1,2})"],
    ["x = cellfun('isempty', {1,[]}, 'UniformOutput', false);", "isequal(x, {false,true})"],
    ["x = cellfun(@(v) error('q'), {1,2}, 'ErrorHandler', @(e,v) e.index);", "isequal(x, [1 2])"],
    ["", "cellfun('size',{ones(2,3)},2) == 3 && cellfun('size',{3},4) == 1"],
    ["", "isequal(cellfun('isclass',{3,'a'},'double'), [true false])"],
  ]);
  assert.equal(run("cellfun(@disp, {1});\narrayfun(@(k) fprintf('%d;', k), 1:2);\nstructfun(@disp, struct('a', 5));\n"), "     1\n1;2;     5\n");
  errors([
    ["cellfun(@(v) v, {int8(1),2.5});", "int8 for the first element and double for element 2"],
    ["cellfun(@(v) v, {true,1});", "logical for the first element and double for element 2"],
    ["x = cellfun(@(v) assert(true), {1});", "Too many output arguments"],
  ]);
  errors([
    ["cellfun(@plus, {2}, 'UniformOutput', false, {3});", "after the arrays come the options"],
    ["cellfun(@(v) v, {1}, 'UniformOutput', -1);", "must be a logical scalar"],
    ["cellfun(@(v) v, {1}, 'ErrorHandler', 3);", "must be a function handle"],
    ["cellfun('abs', {1});", "not one of the function names"],
    ["cellfun(@(v) @sin, {1});", "Non-scalar in Uniform output"],
  ]);
});

test("cell2mat, num2cell, cellstr and string of cells and NaN", () => {
  checks([
    ["", "isequal(size(cell2mat(reshape({1,2},[1 1 2]))), [1 1 2])"],
    ["A = reshape(1:24,[2 3 4]);", "isequal(cell2mat(num2cell(A)), A) && isequal(cell2mat(num2cell(A,[1 3])), A)"],
    ["", "isequal(cell2mat({[1 2],3;4,[5 6]}), [1 2 3;4 5 6])"],
    ["", "isequal(num2cell([1 2 3;4 5 6],[2 1]), {[1 4;2 5;3 6]})"],
    ["", "isequal(cellstr(['a' char(9)]), {'a'}) && isequal(cellstr(['a' char(160)]), {['a' char(160)]})"],
    ["", "~(string(NaN) == \"NaN\") && isequaln([string([1 NaN]) \"x\"], [\"1\" string(NaN) \"x\"])"],
    ["", "isequal(string({1,'a',\"b\"}), [\"1\" \"a\" \"b\"])"],
    ["", "~isequal(\"1\", 1) && isequal(\"1\", '1') && ~isequal({\"1\"}, {1})"],
    ["", "isequal(reshape(\"a\",1,1), \"a\")"],
    ["S = \"a b\"; S{1}(2) = \"-\";", "S == \"a-b\""],
    ["S = [\"ab\",\"cd\"]; S{2}(1) = 'X'; S{1} = 'q';", "isequal(S, [\"q\" \"Xd\"])"],
  ]);
  errors([
    ["cell2mat({{1}});", "cannot contain cell arrays"],
    ["num2cell(ones(2,3,4),[3 1]);", "reorders the dimensions"],
    ["S = \"a\"; S{1} = 5;", "takes a character vector"],
  ]);
  assert.equal(run("x = \"a\" + NaN\ndisp(x)\n"), "\nx = \n\n    <missing>\n\n<missing>\n");
});
