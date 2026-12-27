import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// addpref, getpref, ispref, rmpref, setpref (lib/_matlab_fn/system_preferences.py).  What is expected follows from the
// functions' pages; the errors' wording is ours, so most tests look only at whether there is one.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
// each statement alone must be an error
const refused = (setup: string[], calls: string[]) =>
  assert.equal(run([...setup, ...calls.map((c) => `try, ${c}; disp('no error'), catch, disp('error'), end`)]), "error\n".repeat(calls.length));

test("preferences: made, read, changed, removed", () => {
  assert.equal(run([
    "addpref('lab', 'rate', 48); disp(getpref('lab', 'rate'))",
    "setpref('lab', 'rate', 96); disp(getpref('lab', 'rate'))",
    "setpref('other', 'x', 3); disp([ispref('other'), ispref('other', 'x'), ispref('other', 'rate'), ispref('none'), ispref('none', 'x')])",
    "rmpref('lab', 'rate'); disp(ispref('lab', 'rate'))",
    "rmpref other; disp(ispref('other'))",
    "addpref('lab', 'rate', 5); disp(getpref('lab', 'rate'))",
  ]), "    48\n    96\n   1   1   0   0   0\n   0\n   0\n     5\n");
});

test("preferences: several settings, as a cell array or a string array of names", () => {
  assert.equal(run([
    "addpref('lab', {'a', 'b'}, {7, 'mV'}); addpref('lab', [\"c\"; \"d\"], {{1, 2}, [3 4]})",
    "v = getpref('lab', {'b', 'a', 'c'}); disp(class(v)); disp(size(v)); disp(v{1}); disp(v{2}); disp(size(v{3}))",
    "t = ispref('lab', [\"a\" \"no\" \"d\"]); disp(class(t)); disp(t)",
    "setpref('lab', {'e'}, {8}); disp(getpref('lab', 'e'))",
    "rmpref('lab', {'a', 'd'}); disp(ispref('lab', {'a', 'b', 'c', 'd'}))",
    "s = getpref; disp(strjoin(fieldnames(s), ',')); disp(s.lab.b)",
  ]), "cell\n     1     3\nmV\n     7\n     1     2\nlogical\n   1   0   1\n     8\n   0   1   1   0\nlab\nmV\n");
});

test("preferences: getpref's default makes a setting that doesn't exist, and only that", () => {
  assert.equal(run([
    "disp(getpref('lab', 'gain', 2)); disp(getpref('lab', 'gain', 9)); disp(getpref('lab', 'gain'))",
    "v = getpref('lab', {'gain', 'unit'}, {4, 'V'}); disp(v{1}); disp(v{2}); disp(getpref('lab', 'unit'))",
  ]), "     2\n     2\n     2\n     2\nV\nV\n");
});

test("preferences: values keep class, size and contents; a string scalar becomes a character vector; copies are apart", () => {
  assert.equal(run([
    "c = {[], zeros(0, 3), int8([1 2; 3 4]), single(2.5), true, 1 + 2i, [NaN; Inf; -Inf], '', {}, struct('u', {1, 2}), 'text', sparse([0 5]), datetime(2021, 3, 4)};",
    "for k = 1:numel(c), setpref('lab', 'v', c{k}); w = getpref('lab', 'v'); fprintf('%d', isequaln(w, c{k}) && strcmp(class(w), class(c{k})) && issparse(w) == issparse(c{k})); end, disp(' ')",
    "f = getpref('lab', 'f', @(x) x + 1); disp(f(4))",
    "setpref(\"lab\", \"s\", \"one\"); w = getpref(\"lab\", \"s\"); disp(class(w)); disp(w)",
    "x = zeros(1, 1e6); setpref('lab', 'x', x); x(1) = 1; y = getpref('lab', 'x'); y(2) = 1; z = getpref('lab', 'x'); disp([numel(z), any(z)])",
    "clear all; disp(ispref('lab', 'x'))",
  ]), "1".repeat(13) + " \n     5\nchar\none\n     1000000           0\n   1\n");
});

test("preferences: errors change nothing", () => {
  assert.equal(run([
    "addpref('lab', 'a', 1)",
    "try, addpref('lab', 'a', 2), catch, disp('error'), end, disp(getpref('lab', 'a'))",
    "try, addpref('lab', {'b', 'a'}, {5, 6}), catch, disp('error'), end, disp(ispref('lab', {'a', 'b'}))",
    "try, rmpref('lab', {'a', 'b'}), catch, disp('error'), end, disp(ispref('lab', 'a'))",
    "try, x = addpref('lab', 'c', 1); catch e, disp(e.message), end, disp(ispref('lab', 'c'))",
    "try, x = rmpref('lab'); catch e, disp(e.message), end, disp(ispref('lab'))",
    "try, getpref('lab', {'a', 'z'}), catch, disp('error'), end",
    "try, getpref('new', 'bad name', 3), catch, disp('error'), end, disp(ispref('new'))",
  ]), "error\n     1\nerror\n   1   0\nerror\n   1\nToo many output arguments.\n   0\nToo many output arguments.\n   1\nerror\nerror\n   0\n");
});

test("preferences: refused arguments", () => {
  refused(["addpref('lab', 'a', 1)"], [
    "getpref('lab', 'z')", "getpref('none', 'a')", "rmpref('lab', 'z')", "rmpref('none')", "rmpref('none', 'a')",
    // names
    "addpref('1x', 'b', 1)", "addpref('lab', 'b c', 1)", "setpref('lab', 'end', 1)", "setpref('', 'b', 1)", "setpref('lab', '', 1)",
    "setpref(3, 'b', 1)", "setpref('lab', 3, 1)", "setpref('lab', {'b', 3}, {1, 2})", "setpref(['ab'; 'cd'], 'b', 1)", "setpref({'lab'}, 'b', 1)",
    "setpref('lab', {'b', 'b'}, {1, 2})", "setpref('lab', {}, {})", "ispref(3)", "ispref('lab', 3)",
    // values
    "setpref('lab', {'b', 'c'}, {1})", "setpref('lab', {'b', 'c'}, 1)", "getpref('lab', {'b', 'c'}, 1)",
    "setpref('lab', 'b', [\"x\" \"y\"])", "setpref('lab', 'b', {\"x\"})", "setpref('lab', 'b', struct('u', \"x\"))", "setpref('lab', 'b', containers.Map())",
    // what the pages leave open
    "getpref('lab')", "getpref('lab', {'a'})", "ispref('lab', {'a'; 'b'})", "getpref('lab', {'a'; 'a'})",
    // the number of arguments
    "addpref('lab', 'b')", "setpref('lab')", "addpref()", "ispref()", "rmpref()", "addpref('lab', 'b', 1, 2)", "getpref('lab', 'a', 1, 2)", "rmpref('lab', 'a', 1)",
  ]);
});
