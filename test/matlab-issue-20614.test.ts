import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const cli = join(__dirname, "..", "src", "cli.js");

function run(lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-matlab-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim().split("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function caught(stmt: string) {
  return `try, ${stmt}; catch e, fprintf('%s|%s\\n', e.identifier, e.message), end`;
}

// MATLAB R2026b, sortrows: direction applies to every sort column unless specified
// per column, overrides column signs, and preserves the order of tied rows.
test("sortrows accepts a direction with or without column indices", () => {
  assert.deepEqual(run([
    "disp(mat2str(sortrows([1;2],'descend')))",
    "disp(mat2str(sortrows([1;2],1,'descend')))",
    "A = [1 2; 2 1; 1 4; 1 2];",
    "[B,i] = sortrows(A, \"descend\"); disp(mat2str(B)), disp(mat2str(i))",
    "[~,i] = sortrows(A, 1, 'descend'); disp(mat2str(i))",
    "[~,i] = sortrows(A, -1); disp(mat2str(i))",
    "[~,i] = sortrows(A, [-1 -2], {'ascend','descend'}); disp(mat2str(i))",
    "[~,i] = sortrows(A, [\"ascend\" \"descend\"]); disp(mat2str(i))",
    // The page's fourth-column example, with the printed matrix in place of rand.
    "X = [95 27 95 79 67 70 69; 95 7 48 95 75 3 31; 95 7 48 65 74 27 95;",
    "     95 7 14 3 39 4 3; 76 15 42 84 65 9 43; 76 97 91 93 17 82 38];",
    "[~,i] = sortrows(X,4,'descend'); disp(mat2str(i))",
  ]), [
    "[2;1]", "[2;1]", "[2 1;1 4;1 2;1 2]", "[2;3;1;4]",
    "[2;1;3;4]", "[2;1;3;4]", "[3;1;4;2]", "[3;1;4;2]", "[2;6;5;1;3;4]",
  ]);
});

test("max requires an input array", () => {
  assert.deepEqual(run([
    caught("max()"),
    "disp(mat2str(max([23 42 37 18 52])))",
  ]), ["MATLAB:minrhs|Not enough input arguments.", "52"]);
});

test("cellfun requires data even with options and accepts two outputs from size", () => {
  assert.deepEqual(run([
    caught("cellfun(@abs)"),
    caught("cellfun(@abs, 'UniformOutput', false)"),
    "[nr,nc] = cellfun(@size,{1:10, [2;4;6], []}); disp(mat2str(nr)), disp(mat2str(nc))",
  ]), [
    "MATLAB:minrhs|Not enough input arguments.", "MATLAB:minrhs|Not enough input arguments.",
    "[1 3 0]", "[10 1 0]",
  ]);
});

test("arrayfun requires as many outputs from the callback as the caller requests", () => {
  assert.deepEqual(run([
    caught("[a,b] = arrayfun(@abs,1)"),
    caught("[a,b,c] = arrayfun(@max,1)"),
    caught("arrayfun(@abs)"),
    "disp(mat2str(arrayfun(@abs,[-5 2])))",
    "S(1).f1 = 1:10; S(2).f1 = [2;4;6]; S(3).f1 = [];",
    "[nr,nc] = arrayfun(@(x) size(x.f1),S); disp(mat2str(nr)), disp(mat2str(nc))",
    "[a,b] = arrayfun(@abs,[1 2],'ErrorHandler',@recover); disp(mat2str(a)), disp(mat2str(b))",
    "function [x,y] = recover(err,a), x = -a; y = err.index; end",
  ]), [
    "MATLAB:TooManyOutputs|Too many output arguments.", "MATLAB:TooManyOutputs|Too many output arguments.",
    "MATLAB:minrhs|Not enough input arguments.", "[5 2]", "[1 3 0]", "[10 1 0]", "[-1 -2]", "[1 2]",
  ]);
});
