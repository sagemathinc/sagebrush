import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Cell arrays, string arrays and empty arrays: assignments and joins that gave a wrong answer, a Python error or a
// refusal of ordinary code. The rules are MathWorks' pages', and where a page is silent Octave's results.

const cli = join(__dirname, "..", "src", "cli.js");

/** the conditions that do not hold, by their text; refused: the calls that must be errors and are not */
function check(conditions: string[], refused: string[] = [], setup: string[] = [], after: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "sb-cells-"));
  writeFileSync(join(dir, "main.m"), [...setup,
    ...conditions.map((c, i) => `if ~(${c}), fprintf('F%d\\n', ${i}); end`),
    ...refused.map((c, i) => `try, x = ${c}; fprintf('A%d\\n', ${i}); catch, end`), ...after].join("\n") + "\n");
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout.trim().split("\n").filter(Boolean).map((l) => (l[0] === "F" ? conditions : refused)[Number(l.slice(1))] ?? l);
  assert.deepEqual(out, []);
}

test("isreal: false for what is not a number, a logical, a char array or a duration", () => {
  check([
    "~isreal({1}) && ~isreal(struct()) && ~isreal(@sin) && ~isreal(\"a\") && ~isreal([\"a\" \"b\"]) && ~isreal(containers.Map) && ~isreal(datetime(2020,1,1)) && ~isreal(1i) && ~isreal(complex(1,0)) && ~isreal(sparse(1i))",
    "isreal(1) && isreal('a') && isreal(true) && isreal(int8(3)) && isreal([1 2]) && isreal(sparse(1)) && isreal(seconds(3)) && isreal([])",
    "isequal(cellfun('isreal', {{}, 1, 'a'}), [false true true])",
  ]);
});

test("[varargout{1:nargout}] = f(...), and lists on the left that make or grow their variable", () => {
  check([
    "isequal([a b], [9 2]) && isequal(a1, 2) && isequal(o, {2,3,4})", "isequal(c, {1,2}) && isequal(d, {3,4}) && isequal(e, {5;5})", "isequal(size(f), [0 0]) && iscell(f) && g == 7",
    "isequal(h, {1,3;2,4}) && isequal(k, {1,2;3,4;0,0}) && isequal(l, {4,4,4}) && isequal(m, {8,[],[],9})", "isequal(q, {1,9,[];3,4,[];[],[],8})",
    "isequal(r, struct('x',1,'y',2)) && isequal([s.a], [1 2]) && isequal([t.k], [4 0 0 0]) && isequal(u, struct('zz',1,'b',2))",
    "isequal(v.x, {8,9}) && isequal(v.q, {3,4}) && isequal([v.r.v], [5 7 8]) && isequal(w, {{5,6},3,3})", "isequal(G, {1,2})",
  ], [], [
    "[a, b] = both([3 9 2]); a1 = both([1 2]); both(5); [o{1:3}] = size(ones(2,3,4));", "[c{1:2}] = deal(1, 2); [d{1}, d{2}] = deal(3, 4); [e{1:2,1}] = deal(5); [f{1:0}, g] = deal(7);",
    "[h{1:2,1:2}] = deal(1,2,3,4); k = {1,2;3,4}; [k{3,1:2}] = deal(0); l = {1}; [l{1:3}] = deal(4); m = {}; [m{1}, m{4}] = deal(8, 9); q = {1,2;3,4}; [q{3,3}, q{1,2}] = deal(8, 9);",
    "[r.x, r.y] = deal(1, 2); [s(1).a, s(2).a] = deal(1, 2); [t(1:3).k] = deal(4,5,6); [t(2:4).k] = deal(0); n = 'zz'; [u.(n), u.b] = deal(1, 2);",
    "v.x = {1,2}; [v.x{1:2}] = deal(8, 9); [v.q{1:2}] = deal(3, 4); v.r(2).v = 1; [v.r.v] = deal(5, 6); [v.r(2:3).v] = deal(7, 8); w = {{0,0}}; [w{1}{1:2}] = deal(5, 6); [w{end+1:end+2}] = deal(3);",
    "global G; G = {0}; [G{1:2}] = deal(1, 2);", "try, [y{:}] = deal(1, 2); disp('made'); catch, end", "try, clear nq; [nq{1:2}] = noout(1); disp('made'); catch, end",
  ], ["function varargout = both(varargin), [varargout{1:nargout}] = max(varargin{:}); end", "function noout(x), end"]);
});

test("an empty array grown, assigned through a colon, and deleted from", () => {
  check([
    "isequal(size(grown(cell(5,0), 3, {2})), [1 3]) && isequal(size(grown(cell(0,5), 3, {2})), [1 3]) && isequal(size(grown(zeros(5,0), 3, 2)), [1 3]) && isequal(size(grown(zeros(0,1), 3, 2)), [1 3])",
    "isequal(size(column(zeros(0,3), 1, 7)), [0 3]) && isequal(column([], 1, [7;8]), [7;8]) && isequal(column(zeros(3,0), 2, [1;2;3]), [0 1;0 2;0 3]) && isequal(size(column(zeros(0,3), 4, 7)), [0 4])",
    "isequal(pages, cat(3, [1 2 3], [4 5 6])) && isequal(all2, [1 2 3]) && isequal(part, [1 2]) && isequal(size(mid), [2 1 3]) && isequal(row, [1;2;3]) && isequal(tail, cat(3, [1;3], [2;4])) && isequal(one, 5)",
    "isequal(size(removed([], [])), [0 0]) && isequal(size(removed(1:3, 2)), [1 2])",
  ], [
    "grown(cell(0,2,3), 3, {2})", "grown(zeros(2,0,3), 1, 2)", "column(zeros(0,3), 1, [7;8;9])", "removed([], 1)", "removedcol([], 2)",
  ], [
    "pages = []; pages(:,:,1) = [1 2 3]; pages(:,:,2) = [4 5 6]; all2(:,:) = [1 2 3]; part = []; part(:,1:2) = [1 2]; mid = []; mid(2,:,:) = [1 2 3];",
    "row = []; row(:,1) = [1 2 3]; tail = []; tail(:,1,:) = [1 2;3 4]; one = []; one(:,:) = 5;",
  ], ["function a = grown(a, k, v), a(k) = v; end", "function a = column(a, k, v), a(:,k) = v; end", "function a = removed(a, k), a(k) = []; end", "function a = removedcol(a, k), a(:,k) = []; end"]);
});

test("empty arrays joined, rows without elements in the set functions, and cells moved", () => {
  check([
    "isequal([{}, zeros(1,0)], {}) && isequal([{}, ''], {}) && isequal([{}, []], {}) && isequal([{}; []], {}) && isequal(size([cell(1,0), zeros(1,0)]), [1 0]) && numel([{1}, zeros(1,0)]) == 1",
    "isequal(size([cell(0,3), cell(1,0)]), [0 0]) && iscell([cell(0,3), cell(1,0)]) && isequal(size([zeros(0,3), zeros(1,0)]), [0 0]) && isequal(size([zeros(0,1), zeros(0,2)]), [0 3]) && isa([int8(zeros(0,3)), zeros(1,0)], 'int8')",
    "isstruct([struct('a',{}), []]) && isequal(size([zeros(1,0), []]), [1 0]) && isequal(size(cat(3,[],[])), [0 0 2])",
    "isequal(size(union(cell(1,0), {'a','b'})), [1 2]) && isequal(setxor(zeros(1,0), [1 2]), [1 2]) && isequal(size(setdiff(cell(1,0), {'a'})), [1 0]) && isequal(size(intersect(zeros(1,0), [1 2])), [1 0]) && isequal(union([], [1 2]), [1;2])",
    "isequal(size(ia), [0 1]) && isequal(size(ic), [0 1])",
    "isequal(size([zeros(0,1); zeros(0,2)]), [0 0]) && isequal(size(vertcat(zeros(1,0), zeros(2,0))), [3 0]) && isequal(size(horzcat(zeros(1,0), zeros(2,0))), [0 0])",
    "isequal(permute({1,2,3;4,5,6}, [2 1]), {1,4;2,5;3,6}) && isequal(circshift({1,2,3}, 1), {3,1,2}) && isequal(circshift({1,2;3,4}, 1, 2), {2,1;4,3}) && isequal(size(permute({1,2,3;4,5,6}, [3 1 2])), [1 2 3])",
    "isequal(permute([\"a\" \"b\"], [2 1]), [\"a\";\"b\"]) && isequal(circshift([\"a\" \"b\" \"c\"], 1), [\"c\" \"a\" \"b\"]) && isequal(flip(\"ab\"), \"ab\") && isequal([S.a], [3 1 2])",
  ], [], ["[c, ia, ic] = unique([]); S = circshift(struct('a', {1,2,3}), 1);"]);
});

test("a string array: grown from empty, emptied, and assigned values that string converts", () => {
  check([
    "isequal(x, [\"a\" \"b\"]) && isequal(y, \"a\") && isequal(s.list, \"q\") && isequal(q, \"a\")",
    "isempty(e1) && isstring(e1) && isempty(e2) && isempty(e3)",
    "isequal(ismissing(z), [false true false]) && isequal(z([1 3]), [\"a\" \"c\"])", "isequal(u, [\"xyz\" \"xyz\" \"long\"]) && ismissing(v(3)) && isequal(v([1 2 4]), [\"5\" \"true\" \"d\"]) && isequal(w, [\"1\" \"2\" \"c\" \"\"])",
    "isequal(l, [\"9\" \"10\" \"11\"])", "~ischar(m) && ismissing(m)", "isequal(size(p), [2 1 2]) && isequal(p(:)', [\"ac\" \"bd\" \"eg\" \"fh\"])",
  ], [], [
    "x = strings(0); x(end+1) = \"a\"; x(end+1) = \"b\"; y = []; y(1) = \"a\"; s.list = strings(1,0); s.list(end+1) = \"q\"; q(1) = \"a\";",
    "e1 = \"a\"; e1(1) = []; e2 = \"a\"; e2(:) = []; e3 = \"a\"; e3(1,:) = [];", "z = [\"a\" \"b\" \"c\"]; z(2) = NaN; u = [\"a\" \"b\"]; u(1:2) = 'xyz'; u(3) = 'long';",
    "v = [\"a\" \"b\"]; v(1) = int8(5); v(2) = true; v(4) = 'd'; e = ''; w = strings(1,4); w(1:2) = [1 2]; w(3:4) = {'c','d'}; w(4) = e;",
    "l = strings(0); for k = 9:11, l(end+1) = sprintf('%d', k); end", "m = string(missing); m = m{1}; p = string(reshape('abcdefgh', 2, 2, 2));",
  ]);
});
