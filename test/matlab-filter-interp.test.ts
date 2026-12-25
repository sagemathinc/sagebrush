// MATLAB mode: filter's states, classes and special values; interp1's cubic convolution, modified Akima and matrix
// queries; interp2's query grids, complex values and grid lines; fft's range and arguments; conv2 with an empty
// kernel. Expected values: MathWorks' pages, their formulas, or exact arithmetic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(__dirname, "..", "src", "cli.js");

function runM(src: string): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-filter-"));
  try {
    writeFileSync(join(dir, "main.m"), src);
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** runs one program that checks each condition ("statements :: condition"), and reports those that fail */
function checks(conds: string[]): void {
  const out = runM(conds.map((c, k) => {
    const [pre, cond] = c.includes(" :: ") ? c.split(" :: ") : ["", c];
    return `try, ${pre}\nif ~(${cond}), disp('false ${k + 1}'), end, catch e, disp(['error ${k + 1}: ' e.message]), end`;
  }).join("\n") + "\ndisp('end')\n");
  const bad = out.split("\n").filter((l) => /^(false|error) \d+/.test(l)).map((l) => `${l}   ${conds[Number(l.split(" ")[1].replace(":", "")) - 1]}`);
  assert.deepEqual(bad, []);
  assert.match(out, /^end$/m);
}

function refused(codes: string[], patterns: RegExp[]): void {
  const got = runM(codes.map((c) => `try, ${c}; disp('ran'), catch e, disp(e.message), end`).join("\n") + "\n").trimEnd().split("\n");
  assert.equal(got.length, codes.length, got.join("\n"));
  got.forEach((l, k) => assert.match(l, patterns[k], codes[k]));
}

test("filter: complex and vector states, the same values with one output or two, single throughout for a single x", () => {
  checks([
    "[y, zf] = filter([1 1], 1, 1, 1i); :: y == 1+1i && zf == 1",
    "filter([1 1], 1, 0, 1i) == 1i",
    "x = [1 1e16 -1e16]; [y, zf] = filter([1 1 1], 1, x); :: isequal(y, [1 1e16 0]) && isequal(filter([1 1 1], 1, x), y) && isequal(zf, [0; -1e16])",
    "[y, zf] = filter([1 1], 1, [Inf 1 2]); :: isequal(y, [Inf Inf 3]) && zf == 2",
    "x = single([16777216 1 -16777216]); [y, zf] = filter([1 1 1], 1, x); :: isequal(y, single([16777216 16777216 0])) && isa(zf, 'single') && isequal(filter([1 1 1], 1, x), y)",
    "isa(filter(single(2), 1, 3), 'double') && isa(filter(2, 1, single(3)), 'single')",
    "isequal(filter([1 1], 1, [0 0; 0 0], 1), [1 1; 0 0]) && isequal(filter([1 1], 1, [0 0; 0 0], [1 2]), [1 2; 0 0])",
    "[y, zf] = filter([1 2], [2 1 3], [1 2 3 4]); :: isequal(y, [0.5 1.75 1.875 1.4375]) && isequal(zf, [0.46875; -2.15625])",
    "[a, z] = filter([1 2], [2 1 3], 1:2); b = filter([1 2], [2 1 3], 3:4, z); :: isequal([a b], [0.5 1.75 1.875 1.4375])",
    "X = magic(6); Y = filter([1 2], [2 1 3], X); :: isequal(Y(:, 5), filter([1 2], [2 1 3], X(:, 5))) && isequal(filter([1 2], [2 1 3], X, [], 2), filter([1 2], [2 1 3], X')')",
  ]);
  refused(["filter([1 1 1], 1, zeros(3, 2), zeros(3, 2), 2)", "filter(ones(2), 1, 1)", "filter(1, 0, 1)"],
    [/^Initial conditions must be/, /must be vectors/, /must be non-zero/]);
});

test("interp1: cubic convolution, spline for uneven points, modified Akima, samples exact, matrix queries", () => {
  checks([
    "interp1(0:3, [0 1 0 0], 1.25, 'cubic') == 0.8671875 && interp1(0:3, [0 1 0 0], 1.25, 'v5cubic') == 0.8671875",
    "interp1([0 1 3], [0 1 9], 2, 'cubic') == 4 && isnan(interp1(0:2, [0 1 4], 3, 'cubic'))",
    "interp1(0:3, [0 1 4 9], [0.5 2.5], 'cubic'), :: isequal(ans, [0.25 6.25]) && interp1(0:3, [0 1 4 9], 3.5, 'cubic', 'extrap') == 12.25",
    "interp1([0 1], [0 2], 0.5, 'makima') == 1 && interp1(1:7, [-1 -1 -1 0 1 1 1], 2.5, 'makima') == -1",
    "abs(interp1(0:3, [0 1 2 3], 5, 'makima') - 5) < 1e-14 && abs(interp1([0 1 3 4], 2*[0 1 3 4] + 1, 2.2, 'makima') - 5.4) < 1e-14",
    "interp1([0 1], [1e16 1], 1) == 1 && isequal(interp1([0 1], [0 Inf], [0 1]), [0 Inf])",
    "r = interp1([0 1], [0 1; 1 2], [0 1; 1 0]); :: isequal(size(r), [2 2 2]) && isequal(r(:)', [0 1 1 0 1 2 2 1])",
    "isequal(size(interp1([0 1], reshape(1:12, 2, 3, 2), [0 1 .5])), [3 3 2]) && isequal(interp1([1 2 3], [1 2 3; 4 5 6]', [1.5 2.5]), [1.5 4.5; 2.5 5.5])",
    "real(interp1(0:3, complex(0:3, [0 NaN 0 0]), 1.5, 'pchip')) == 1.5",
    "abs(interp1([0 1 2], [0 1e-200 4e-200], 0.5, 'pchip') / 3.125e-201 - 1) < 1e-14 && abs(pchip([0 1 2], [0 1e-310 4e-310], 0.5) / 3.125e-311 - 1) < 1e-10",
  ]);
  refused(["interp1([1 2], [3 4], 1.5, 'cubic')"], [/needs at least three sample points/]);
});

test("interp2: vectors of different orientations are a grid, complex values, values on grid lines", () => {
  checks([
    "isequal(interp2([1 2; 3 4], [1; 2], [1 2]), [1 2; 3 4]) && isequal(interp2([1 2; 3 4], [1 2], [1; 2]), [1 2; 3 4])",
    "isequal(interp2([1 2; 3 4], [1 2], [1 2]), [1 4]) && interp2([0 1; 1 2], 0, 0, 'linear', 2i) == 2i",
    "real(interp2(complex([1 2; 3 4], [Inf 0; 0 0]), 1.5, 1.5)) == 2.5",
    "isequaln(interp2([NaN 2; 3 4], 0), [NaN 2; 3 4]) && isequal(interp2([1 2; 3 4], 1), [1 1.5 2; 2 2.5 3; 3 3.5 4])",
    "V = [1 2 3; 4 5 6; 7 8 10]; :: abs(interp2(V, 1.5, 1.5, 'spline') - interp2(V, 1.5, 1.5, 'cubic')) < 0.5 && interp2(V, 2, 3, 'cubic') == 8 && interp2(V, 2, 3, 'spline') == 8",
  ]);
});

test("fft of values near the end of the double range; fft's arguments; conv2 and filter2 with an empty kernel", () => {
  checks([
    "isequal(fft([1e308 0]), [1e308 1e308]) && all(abs(ifft([1e308 1e308]) / 1e308 - [1 0]) < 1e-15) && isequal(fft([1e308 1e308]), [Inf 0])",
    "isequal(conv2(ones(2), [], 'same'), zeros(2)) && isequal(filter2([], ones(2), 'same'), zeros(2)) && isequal(conv2([1 2], [1; 1], [1 2; 3 4]), [1 3 2; 5 13 8; 6 14 8])",
  ]);
  refused(["fft(1, [1 2])", "ifft(1, 1+1i)", "fft(1, [], 1, 7)", "fft(1, [], 0)", "conv2([1 2; 3 4], 1, 1)"],
    [/^N must be/, /^N must be/, /too many input/, /Dimension argument must be/, /must be vectors/]);
});
