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
function check(conditions: string[], refused: string[] = [], setup: string[] = [], after: string[] = [], files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sb-cells-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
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

const BOX = `classdef Box
  properties
    pub = {1,2}
  end
  properties (Access = private)
    hid = {3,4}
  end
  methods
    function o = fill(o, varargin), [o.hid{:}] = deal(varargin{:}); end
    function o = more(o), [o.hid{end+1:end+2}] = deal(8, 9); o.hid{end+1} = 10; end
    function v = get(o), v = [o.hid{:}]; end
  end
end
`;

test("lists on the left that set cells of an object's property", () => {
  check([
    "isequal(x.pub, {1,2,7,8,9}) && isequal(x.get(), [3 4])", "isequal(y.get(), [7 7]) && isequal(z.get(), [5 6]) && isequal(w.get(), [3 4 8 9 10])", "isequal(s.b.pub, {0,0,5})", "strcmp(m, 'refused') && isequal(v.get(), [3 4])",
  ], [], [
    "x = Box; [x.pub{end+1:end+2}] = deal(7, 8); x.pub{end+1} = 9; y = fill(Box, 7); z = fill(Box, 5, 6); w = more(Box);",
    "s.b = Box; [s.b.pub{:}] = deal(0); s.b.pub{end+1} = 5; v = Box; m = 'set'; try, [v.hid{1:2}] = deal(0); catch, m = 'refused'; end",
  ], [], { "Box.m": BOX });
});

test("lists on the left that select nothing", () => {
  check([
    // (the container is made, a new field added, and the subscripts that name positions grow it: Octave's results)
    "iscell(s.c) && isequal(size(s.c), [0 0]) && isequal(size(s.d), [0 3]) && isequal(size(s.t), [0 0]) && isfield(s.t, 'f') && isequal(size(s.e), [0 0]) && iscell(s.e)",
    "isequal(size(a), [0 3]) && isequal(size(b), [2 3]) && isequal(size(c), [3 2]) && isequal(size(d), [0 2 2]) && isequal(size(e), [2 1 3]) && isequal(size(f), [0 2]) && isequal(size(g), [0 3])",
    "isequal(size(t), [1 3]) && isequal(fieldnames(t), {'a';'f'}) && isequal([t.a], [1 2]) && isequal(h, {1, {}, []}) && isequal(size(h{2}), [0 0]) && isequal(size(k{1}), [0 2])",
    "isequal(x, 8) && isequal(n, {[]}) && ~slow",
    "isequal(size(p), [1 3]) && isequal(size(q), [2 1 2])",
  ], ["missing1()", "missing2()", "missing3()"], [
    "s = struct('e', []); [s.c{1:0}, x] = deal(8); [s.d{1:0,3}, x] = deal(8); [s.t(1:0).f, x] = deal(8); [s.e{:}, x] = deal(8);",
    "a = cell(0,2); [a{1:0,3}, x] = deal(8); b = cell(2,2); [b{1:0,3}, x] = deal(8); c = cell(2,2); [c{3,1:0}, x] = deal(8); d = cell(0,2); [d{1:0,1,2}, x] = deal(8); e = cell(2,0,2); [e{1:0,1,3}, x] = deal(8);",
    "f = cell(0,2); [f{1:0}, x] = deal(8); g = cell(0,2); [g{:,3}, x] = deal(8); t = struct('a', {1,2}); [t(1:0,3).f, x] = deal(8); h = {1}; [h{2}{1:0}, x] = deal(8); h{3} = []; k = {{}}; [k{1}{1:0,2}, x] = deal(8);",
    "n = cell(1,1); I = ones(1,3000); tic; [n{I,I,[]}, x] = deal(8); slow = toc > 2;",
    "p = []; p(:,:,:) = [1 2 3]; q = []; q(:,:,:) = reshape(1:4, 2, 1, 2);",
  ], ["function x = missing1(), s = struct(); [s.c{:}, x] = deal(8); end", "function x = missing2(), c = {1}; [c{3}{:}, x] = deal(8); end", "function x = missing3(), s = struct(); [s.t(:).f, x] = deal(8); end"]);
});

test("arguments of permute, circshift and flip, empty arrays that do not fit, and empty pages of text", () => {
  check([
    "isequal(size([cell(0,2), zeros(1,0)]), [0 0]) && iscell([cell(0,2), zeros(1,0)]) && isequal(size([cell(0,2), zeros(0,3)]), [0 2]) && isequal(size([struct('a',cell(0,2)), zeros(1,0)]), [0 0])",
    "isequal(size([sparse(0,2), sparse(1,0)]), [0 0]) && issparse([sparse(0,2), sparse(1,0)]) && isequal(size([sparse(0,2), sparse(0,3)]), [0 5]) && isequal(size([sparse(2,0); zeros(3,0)]), [5 0]) && islogical([sparse(false(0,2)), sparse(false(0,1))])",
    "isequal(size([NaT(0,2), NaT(1,0)]), [0 0]) && isdatetime([NaT(0,2), NaT(1,0)]) && isequal(size([NaT(0,2), NaT(0,1)]), [0 3])",
    "isequal(string(reshape('',2,0,3)), repmat(\"\", 2, 1, 3)) && isequal(size(string(reshape('',0,2,3))), [0 1 3])",
    "isequal(permute({1,2}, int8([2 1])), {1;2}) && isequal(circshift({1,2,3}, [0 1]), {3,1,2}) && isequal(flip(\"hi\", 3), \"hi\")",
  ], [
    "permute({1,2}, [2.5 1])", "permute({1,2}, [1 1])", "permute({1,2}, 1)", "permute(1:2, [2.5 1])", "circshift({1,2,3}, 1.5)", "circshift({1,2,3}, [1 2], 2)", "circshift(1:3, 1.5)", "circshift(1:3, [1 2], 2)", "circshift({1,2,3}, 1, 0)",
    "flip(\"hi\", 0)", "flip({1,2}, 0)", "flip(1:3, 1.5)",
  ]);
});

test("a mask without a true grows nothing in a list on the left, an empty list of positions lets the others grow", () => {
  // (Octave 11.1's sizes; an assignment through () grows with either)
  check([
    "isequal(size(C), [2 2]) && isequal(C{1,2}, 'done')",
    "isequal(size(a1), [2 1]) && isequal(size(a2), [2 2]) && isequal(size(b1), [2 2]) && isequal(size(b2), [2 2]) && isequal(size(c1), [2 1]) && isequal(size(c2), [3 1])",
    "isequal(size(s1), [2 1]) && isequal(size(s2), [2 2]) && isequal(size(t1), [2 2]) && isequal(size(t2), [2 2]) && isequal([s1.f], [1 2]) && isequal([t1.f], [1 2])",
    "isequal(size(n1), [2 2]) && isequal(size(n2), [2 2]) && isequal(size(z), [2 2])",
    "isfield(g1, 'g') && isequal(size(g1), [2 1]) && isfield(g2, 'g') && isequal(size(g2), [2 2])",
    "isequal(d, {1;5}) && isequal(e, {1,[];2,5})",
  ], [], [
    "C = {'ok';'ok'}; bad = strcmp(C, 'bad'); [C{bad,2}] = deal('retry'); C(:,end+1) = {'done'};",
    "a1 = {1;2}; [a1{bad,2}] = deal(8); a2 = {1;2}; [a2{[],2}] = deal(8); b1 = {1;2}; b1(bad,2) = {8}; b2 = {1;2}; b2([],2) = {8}; c1 = {1;2}; [c1{3,false}] = deal(8); c2 = {1;2}; [c2{3,[]}] = deal(8);",
    "S = struct('f', {1;2}); s1 = S; [s1(bad,2).f] = deal(8); s2 = S; [s2([],2).f] = deal(8); t1 = S; t1(bad,2) = struct('f', 8); t2 = S; t2([],2) = struct('f', 8);",
    "n1 = [1;2]; n1(bad,2) = 8; n2 = [1;2]; n2([],2) = 8; z = {1;2}; [z{false(0,1),2}] = deal(8); g1 = S; [g1(bad,2).g] = deal(8); g2 = S; [g2([],2).g] = deal(8);",
    "d = {1;2}; [d{[false;true],1}] = deal(5); e = {1;2}; [e{[false;true],2}] = deal(5);",
  ]);
});

test("lists on the left: every target's subscripts are made before the assignment", () => {
  check([
    "isequal(c, {1,2,5}) && isequal(d, {1,2,4,5}) && isequal(e, {7,8,3})", "isequal([s.a], [1 2 6]) && isequal(t.c, {1,2,6})", "n == 3 && isequal(f, {1,4,5})", "isequal(k, {[3 1],2,9})",
  ], [], [
    "c = {1,2}; [c{end+1}, c{end+1}] = deal(4, 5); d = {1,2}; [d{end+1}, d{end+2}] = deal(4, 5); e = {1,2,3}; [e{1:end-1}] = deal(7, 8);",
    "s = struct('a', {1,2}); [s(end+1).a, s(end+1).a] = deal(5, 6); t.c = {1,2}; [t.c{end+1}, t.c{end+1}] = deal(5, 6);",
    "f = {1,2,3}; n = 2; [n, f{n:n+1}] = deal(3, 4, 5); k = {[3 1],2}; [k{2}, k{k{1}(1)}] = deal(2, 9);",
  ]);
});
