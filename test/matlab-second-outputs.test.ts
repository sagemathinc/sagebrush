import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Built-ins' second outputs, as their pages document them: [S, M] = std(A) and [V, M] = var(A) with the mean,
// [S, M] = movstd(A, k) and movvar with the moving mean, [S, P] = orderfields(S1, ...) with the permutation, and
// [C, matches] = strsplit(...) with the delimiters found. Values as the pages print them.

const cli = join(__dirname, "..", "src", "cli.js");

function run(src: string) {
  const dir = mkdtempSync(join(tmpdir(), "sb-nout-"));
  writeFileSync(join(dir, "main.m"), src + "\n");
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("std and var: the second output is the mean over the same dimension, with the same NaN flag", () => {
  const out = run([
    "A = [4 -5 1; 2 3 5; -9 1 7];",
    "[S, M] = std(A); fprintf('%.4f ', S, M); fprintf('\\n')",
    "[V, M] = var(A, 0, 2); fprintf('%.4f ', V, M); fprintf('\\n')",
    "[S, M] = std([1 NaN 3], 'omitnan'); fprintf('%.4f ', S, M); fprintf('\\n')",
    "[S, M] = std([], [], 1); disp(size(M))",
    "[V, M] = var([true false true true]); fprintf('%.4f ', V, M); fprintf('\\n')",
  ].join("\n"));
  assert.equal(out, "7.0000 4.1633 3.0551 -1.0000 -0.3333 4.3333 \n" +
    "21.0000 2.3333 65.3333 0.0000 3.3333 -0.3333 \n1.4142 2.0000 \n     1     0\n0.2500 0.7500 \n");
});

test("movstd and movvar: the second output is the moving mean over the same windows", () => {
  const out = run([
    "A = [4 8 6 -1 -2 -3 -1 3 4 5];",
    "[S, mu] = movstd(A, 3); fprintf('%.4f ', S, mu); fprintf('\\n')",
    "[V, mu2] = movvar(A, [1 0]); fprintf('%.4f ', V, mu2); fprintf('\\n')",
  ].join("\n"));
  assert.equal(out, "2.8284 2.0000 4.7258 4.3589 1.0000 1.0000 3.0551 2.6458 1.0000 0.7071 " +
    "6.0000 6.0000 4.3333 1.0000 -2.0000 -2.0000 -0.3333 2.0000 4.0000 4.5000 \n" +
    "0.0000 8.0000 2.0000 24.5000 0.5000 0.5000 2.0000 8.0000 0.5000 0.5000 " +
    "4.0000 6.0000 7.0000 2.5000 -1.5000 -2.5000 -2.0000 1.0000 3.5000 4.5000 \n");
});

test("orderfields: the second output is a column of the new fields' old positions", () => {
  const out = run([
    "s.x = 1; s.y = 2; s.title = 't';",
    "[S, P] = orderfields(s, {'title', 'x', 'y'}); disp(strjoin(fieldnames(S)', ' ')), disp(size(P)), disp(P')",
    "[S, P] = orderfields(s); disp(P')",
    "t.b = 1; t.a = 2; S2 = orderfields(t, [2 1]); disp(strjoin(fieldnames(S2)', ' '))",
  ].join("\n"));
  assert.equal(out, "title x y\n     3     1\n     3     1     2\n     3     1     2\na b\n");
});

test("strsplit: the second output is the delimiters as found, a collapsed run as one", () => {
  const out = run([
    "str = 'The rain in Spain stays mainly in the plain.';",
    "[C, m] = strsplit(str, {' ', 'ain'}, CollapseDelimiters=true); disp(numel(C)), disp(strjoin(m, '|'))",
    "[C, m] = strsplit('a,b,,c', ',', 'CollapseDelimiters', false); disp(size(C)), disp(size(m))",
    "[C, m] = strsplit('abc', ','); disp(size(m)), disp(class(m))",
  ].join("\n"));
  assert.equal(out, "    11\n |ain | |ain | |ain| | | |ain\n     1     4\n     1     3\n     1     0\ncell\n");
});

test("the Codex review's rows: overlapping delimiters in the order given, string input gives string arrays, a complex mean keeps a finite part beside an infinite one", () => {
  const out = run([
    // (the page's overlapping-delimiters example: the first listed wins where two match at one place)
    "[C, m] = strsplit('bacon, lettuce, and tomato', {', ', ', and '}); fprintf('%s|', C{:}, m{:}); fprintf('\\n')",
    "[C, m] = strsplit('bacon, lettuce, and tomato', {', and ', ', '}); fprintf('%s|', C{:}, m{:}); fprintf('\\n')",
    // (a string scalar's parts and matches are strings)
    "[C, m] = strsplit(\"a,b\", \",\"); disp([class(C) ' ' class(m) ' ' mat2str(size(C)) ' ' char(m)])",
    // (mean, std's and var's M: a complex sum's parts divided each)
    "[~, M] = std(complex(Inf, 1)); [~, M2] = var(complex(1, Inf)); disp([real(M) imag(M) real(M2) imag(M2)])",
    "disp(mean([complex(Inf, 1) 2]))",
  ].join("\n"));
  assert.equal(out, "bacon|lettuce|and tomato|, |, |\nbacon|lettuce|tomato|, |, and |\nstring string [1 2] ,\n" +
    "   Inf     1     1   Inf\n      Inf + 0.5000i\n");
});

test("strsplit collects the matches only when they are asked for: a 70000-piece split fits the 128 MiB test heap (Codex round 2 on #8400)", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-nout-"));
  writeFileSync(join(dir, "main.m"), "C = strsplit(repmat('a',1,70000),'a','CollapseDelimiters',false); disp(numel(C))\n[C, m] = strsplit('a,b', ','); disp(numel(m))\n");
  const r = spawnSync(process.execPath, ["--max-old-space-size=128", cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 600000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.split("\n").map((l) => l.trim()).filter(Boolean), ["70001", "1"]);
});
