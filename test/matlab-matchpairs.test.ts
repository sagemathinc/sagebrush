import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's matchpairs (lib/_matlab_optim.py), written from MathWorks' public documentation page.  No MATLAB run was
// observed: the totals are compared with every partial assignment, enumerated in the test itself.

const cli = join(__dirname, "..", "src", "cli.js");

function run(name: string, src: string, ...flags: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-pairs-"));
  writeFileSync(join(dir, name), src);
  const r = spawnSync(process.execPath, [cli, ...flags, name], { cwd: dir, encoding: "utf8" });
  assert.equal(r.stderr, "");
  assert.equal(r.status, 0);
  return r.stdout;
}

const PAIRS = `0 1

M =

     2     1
     1     2


uR =

     3


uC =

  0×1 empty double column vector

     0     2     0     1     2     1
double
     1     1
     2     2
     0     2
matchpairs: Not enough input arguments: costUnmatched is needed.
matchpairs: Cost must not contain NaN, and 2*costUnmatched must be finite.
matchpairs: Cost must not contain -Inf with goal 'min': the total would be infinite.
matchpairs: Cost must not contain Inf with goal 'max': the total would be infinite.
matchpairs: Cost must not contain NaN, and 2*costUnmatched must be finite.
matchpairs: costUnmatched must be a scalar.
matchpairs: Cost must be a real matrix of class single or double.
matchpairs: Cost must be a real matrix of class single or double.
matchpairs: a sparse matrix is not supported: its documentation doesn't say whether an entry that isn't stored costs 0 or can't be matched. Use full(Cost), with Inf where a pair is not allowed.
matchpairs: goal must be 'min' or 'max'.
matchpairs: Cost must be a matrix.
`;

test("MATLAB's matchpairs: the best of all partial assignments, the leftovers, ends of the range, and what it refuses", () => {
  // (best tries every partial assignment, so nothing here rests on the method itself)
  assert.equal(run("main.m", `
s = 7; bad = 0; left = 0;
for t = 1:60
  m = 1 + mod(t, 4); n = 1 + mod(floor(t/4), 4); C = zeros(m, n);
  for k = 1:m*n, s = mod(16807*s, 2147483647); C(k) = mod(s, 41) - 12; end
  cu = mod(t, 9) - 1.25;
  for goal = {'min', 'max'}
    sgn = 1 - 2*strcmp(goal{1}, 'max');
    [M, uR, uC] = matchpairs(C, cu, goal{1});
    total = sum(C(sub2ind(size(C), M(:,1), M(:,2)))) + cu*(m + n - 2*size(M,1));
    bad = bad + (abs(total - sgn*best(sgn*C, sgn*cu)) > 1e-9);
    bad = bad + ~isequal(sort([M(:,1); uR]), (1:m)') + ~isequal(sort([M(:,2); uC]), (1:n)') + ~issorted(M(:,2));
    left = left + (size(M,1) < min(m, n));
  end
end
fprintf('%d %d\\n', bad, left > 20);
[M, uR, uC] = matchpairs([Inf 1; 2 Inf; Inf Inf], 10)
[M, uR, uC] = matchpairs(zeros(0, 2), 1); disp([size(M) size(uR) size(uC)]), disp(class(M))
disp(matchpairs(single([1 1e30; 3 2]), 1e300, "min"))
disp(size(matchpairs(4, 2)))
C = {{[1 2]}, {[1 NaN], 1}, {-Inf, 1}, {Inf, 1, 'max'}, {1, Inf}, {1, [1 2]}, {int8(1), 1}, {1i, 1}, {sparse(eye(2)), 1}, {1, 1, 'best'}, {ones(2, 2, 2), 1}};
for k = 1:numel(C), try, matchpairs(C{k}{:}); disp('taken'), catch err, disp(err.message), end, end
function b = best(C, cu)
  if isempty(C), b = cu*sum(size(C)); return, end
  b = cu + best(C(2:end,:), cu);
  for j = 1:size(C, 2), b = min(b, C(1,j) + best(C(2:end, [1:j-1 j+1:end]), cu)); end
end
`, "--matlab"), PAIRS);
});
