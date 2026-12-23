import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// find, sparse and spdiags where the result was silently wrong or a wrong argument was accepted (audit #2946): the
// expected values are what MathWorks' pages of the functions state.
const cli = join(__dirname, "..", "src", "cli.js");

function run(text: string) {
  const dir = mkdtempSync(join(tmpdir(), "sb-sparse-exact-"));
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
    `try, ${s} r = ${c}; catch e, r = false; disp(e.message), end, if ~isequal(r, true), disp('row ${i}: ${(s + c).replace(/'/g, "''")}'), end`).join("\n")), "");
}

/** each statement stops with an error whose message contains the text */
function errors(rows: [string, string][]) {
  const out = run(rows.map(([s]) => `try, ${s} disp('no error'), catch e, disp(e.message), end`).join("\n")).trimEnd().split("\n");
  assert.equal(out.length, rows.length, out.join("\n"));
  rows.forEach(([s, text], i) => assert.ok(out[i].includes(text), `${s}: ${out[i]}`));
}

test("find: a count above the number of nonzeros gives them all, from either end, and [] and a zero scalar give []", () => {
  checks([
    ["", "isequal(find([0 5 0 7], 9, 'last'), [2 4]) && isequal(find([1 0 1], 5, 'last'), [1 3]) && isequal(find([1 1 0 1], 2, 'last'), [2 4])"],
    ["[i,j,v] = find([0 3;4 0], 3, 'last');", "isequal([i j v], [2 1 4;1 2 3])"],
    ["", "isequal(find(sparse([1 2]), 3, 'last'), [1 2]) && isequal(size(find([0 0], 3, 'last')), [1 0])"],
    ["", "isequal(size(find(sparse(0))), [0 0]) && isequal(size(find(sparse([]))), [0 0]) && isequal(size(find(sparse(zeros(3,1)))), [0 1])"],
  ]);
  errors([["find(sparse([1 2]), [1 2]);", "must be a real scalar"]]);
});

test("spdiags: the result's class, long constant diagonals, and arguments it refuses", () => {
  checks([
    ["S = spdiags(2, 0, sparse(false));", "islogical(S) && issparse(S) && full(S)"],
    ["S = spdiags(single(2), 0, 1, 1);", "isa(S, 'single') && full(S) == 2"],
    ["S = spdiags([7;8;9], 0, sparse(magic(3)) > 5);", "islogical(S) && isequal(full(S), logical([1 0 1;0 1 1;0 1 1]))"],
    ["S = spdiags([10;20;30], 1, sparse(magic(3)));", "isa(S, 'double') && isequal(full(S), [8 20 6;3 5 30;4 9 2])"],
    ["", "nnz(spdiags(1, 0, 134217729, 1)) == 1"],
    ["", "isequal(full(spdiags([1 -2 1], -1:1, 3, 5)), [-2 1 0 0 0;1 -2 1 0 0;0 1 -2 1 0])"],
    ["", "isequal(full(spdiags((1:5)', 1, 3, 5)), [0 1 0 0 0;0 0 2 0 0;0 0 0 3 0]) && isequal(full(spdiags([1+2i;3], 0, 2, 2)), [1+2i 0;0 3])"],
  ]);
  errors([
    ["spdiags(1, 0.5, 1, 1);", "numbered by integers"],
    ["spdiags(magic(3), 0.5);", "numbered by integers"],
    ["spdiags([2;3], 0, 3, 3);", "at least min(m,n) = 3 elements"],
  ]);
});

test("sparse: a named class, the default room, the largest size, and subscripts of two classes", () => {
  checks([
    ["S = sparse(2, 3, \"logical\");", "islogical(S) && issparse(S) && isequal(size(S), [2 3]) && nnz(S) == 0 && isa(sparse(1,1,'single'), 'single')"],
    ["S = sparse([1 0;0 2]); B = blkdiag(S, 3);", "issparse(B) && isequal(full(B), diag([1 2 3])) && issparse(blkdiag(S, speye(2))) && issparse(blkdiag([1 2], S)) && ~issparse(blkdiag(1, 2))"],
    ["", "nzmax(sparse([1 2],[1 2],[1 0])) == 2 && nzmax(sparse(3,3)) == 1 && isequal(size(sparse(2^47,1)), [2^47 1])"],
  ]);
  errors([
    ["sparse(2, 3, \"int8\");", "the data type must be"],
    ["sparse(2^48, 1);", "exceeds the maximum allowed size"],
    ["sparse(1+1i, 1);", "must be a real scalar"],
    ["sparse(int8(1), uint8(1), 1);", "must have the same class"],
  ]);
});
