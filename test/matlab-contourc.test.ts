import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// contourc's levels and the order of the points on a closed line. The expected numbers are linear interpolation done
// by hand on small grids, by the rules in design/matlab.md ("Contours").

const cli = join(__dirname, "..", "src", "cli.js");
const run = (lines: string[]) =>
  execFileSync(process.execPath, [cli, "--matlab", "-c", lines.join("\n")], { encoding: "utf8" }).trim().split("\n").map((s) => s.trim());

test("contourc: a closed line starts where Z first rises through the level, columns first, higher values on the left", () => {
  assert.deepEqual(run([
    // a pit at (2, 2): the edges along Y in column 2 are crossed at y = 1.5 (falling) and 2.5 (rising)
    "P = 4*ones(3); P(2,2) = 0; disp(mat2str(contourc(P, [2 2])));",
    // a peak: rising at y = 1.5
    "disp(mat2str(contourc(4 - P, [2 2])));",
    // x and y scale the points and change no order
    "disp(mat2str(contourc([0 10 20], [0 100 200], P, [2 2])));",
    // two pits: the one in the earlier column first
    "Q = 4*ones(5); Q(4,2) = 0; Q(2,4) = 0; C = contourc(Q, [2 2]); disp(mat2str(C(:, [1 2 7 8])));",
    // the levels come in ascending order
    "C = contourc(P, [1 3]); disp(mat2str(C(:, [1 2 7 8])));",
    // a NaN corner leaves its cells out: the line around the pit is open, 4 points
    "N = P; N(1,1) = NaN; C = contourc(N, [2 2]); disp(mat2str(C(:, 1)));",
    "disp(mat2str(size(contourc(ones(3)))));",
    "try, contourc(), catch e, disp(e.message), end",
    "try, contourc(1:3, 1:3, P, [2 2], 1), catch e, disp(e.message), end",
  ]), [
    "[2 2 2.5 2 1.5 2;5 2.5 2 1.5 2 2.5]",
    "[2 2 2.5 2 1.5 2;5 1.5 2 2.5 2 1.5]",
    "[2 10 15 10 5 10;5 150 100 50 100 150]",
    "[2 2 2 4;5 4.5 5 2.5]",
    "[1 2 3 2;5 2.25 5 2.75]",
    "[2;4]",
    "[2 0]",
    "Not enough input arguments.",
    "Too many input arguments.",
  ]);
});

test("contourc without levels: multiples of the smallest step 1, 2 or 5 times a power of 10 with no more than 20 in the range", () => {
  // (a ramp along x: one line of 2 points for each level strictly inside the range)
  const levels = (z: string) => `C = contourc(repmat(${z}, 2, 1)); disp(mat2str(C(1, 1:3:end)));`;
  assert.deepEqual(run([levels("[0.5 14.5]"), levels("[0.5 30.5]"), levels("[-31 62]"), levels("[0.05 0.95]"), levels("[NaN 0.5 14.5 Inf]")]), [
    "[1 2 3 4 5 6 7 8 9 10 11 12 13 14]",
    "[2 4 6 8 10 12 14 16 18 20 22 24 26 28 30]",
    "[-30 -25 -20 -15 -10 -5 0 5 10 15 20 25 30 35 40 45 50 55 60]",
    "[0.05 0.1 0.15 0.2 0.25 0.3 0.35 0.4 0.45 0.5 0.55 0.6 0.65 0.7 0.75 0.8 0.85 0.9]",
    // (NaN and Inf set no range)
    "[1 2 3 4 5 6 7 8 9 10 11 12 13 14]",
  ]);
});
