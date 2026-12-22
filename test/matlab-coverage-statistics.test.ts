import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// MATLAB statistics fixes (audit B1850 and its reviews): cumprod 'omitnan' on complex values, histcounts edges near realmax and 'integers' rounding, unique's complex order, sum(sparse([])).

const run = (code: string, env: Record<string, string> = {}) => {
  const d = mkdtempSync(join(tmpdir(), "sb-cov-"));
  try {
    return execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--matlab", "-c", code],
      { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
// (the CLI's notes of the figures it draws are not MATLAB's output)
const lines = (s: string) => s.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() !== "" && !/^(Plot: |Saved |\(figures are removed )/.test(l.trim()));
// (the CLI's notes of the figures it draws are not MATLAB's output)

test("cumprod 'omitnan' skips a complex NaN; histcounts edges near realmax and integer bins by round; unique orders complex as sort does; sum(sparse([])) (audit B1850)", () => {
  const out = lines(run([
    // (an omitted complex NaN multiplied the running product by 1+0i, Inf*0 turning the imaginary part NaN)
    "x = cumprod(complex([Inf NaN], [1 1]), 'omitnan'); disp([real(x); imag(x)])",
    // (BinLimits with NumBins: (hi - lo)*k overflowed to Inf near realmax)
    "h = 2^1023; [N, E, B] = histcounts(h, 'BinLimits', [0 h], 'NumBins', 4); disp(N), disp(E/h), disp(B)",
    // ('integers': the bins are round() of the data, floor(x + 0.5) put 0.5 - 2^-54 with 1)
    "[N, E, B] = histcounts(0.5 - 2^-54, 'BinMethod', 'integers'); disp(N), disp(E), disp(B)",
    // (unique's complex order took atan2's -pi for -1-0i, putting it before 1i; sort puts it at pi)
    "[C, ia, ic] = unique(complex([-1 0], [-0.0 1])); disp(C), disp([ia ic])",
    // (sum of a 0-by-0 sparse is the 1-by-1 0, as sum([]) is)
    "z = sum(sparse([])); disp([size(z) full(z) issparse(z)])",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, [
    "Inf   Inf", "1     1",
    "0     0     0     1", "0    0.2500    0.5000    0.7500    1.0000", "4",
    "1", "-0.5000    0.5000", "1",
    "0.0000 + 1.0000i  -1.0000 + 0.0000i", "2     2", "1     1",
    "1     1     0     1",
  ], out.join("\n"));
});

test("histcounts: an exact edge stays exact when the edges are scaled near realmax; 'integers' bins hold [k - 0.5, k + 0.5), -0.5 in 0's (Codex round 1 on #9254)", () => {
  const out = lines(run([
    "q=2^1018; [N,E,B]=histcounts(0,'BinLimits',q*[-6 9],'NumBins',5); disp([E/q N B])",
    "[N,E,B]=histcounts([-0.5 65535],'BinMethod','integers'); disp([numel(N) B])",
    "[N,E,B]=histcounts([-0.5 0],'BinMethod','integers'); disp([E N B])",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, [
    "-6    -3     0     3     6     9     0     0     1     0     0     3",
    "65536           1       65536",
    "-0.5000    0.5000    2.0000    1.0000    1.0000",
  ], out.join("\n"));
});

test("histcounts near realmax: a tiny positive lower limit stays the first edge, a value below it is not counted (Codex final round on #9254)", () => {
  const out = lines(run([
    "a=2^-100; h=2^1023; [N,E,B]=histcounts([0 a h],'BinLimits',[a h],'NumBins',2); disp([N E(1)==a E(2)==h/2 B])",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, ["1     1     1     1     0     1     2"], out.join("\n"));
});

test("histcounts near realmax: 8 bins over [0 2^1023] and [-realmax realmax] keep every edge finite (TESTS on #9254)", () => {
  const out = lines(run([
    "h=2^1023; [N,E,B]=histcounts(h,'BinLimits',[0 h],'NumBins',8); disp([all(isfinite(E)) E(5)/h E(8)/h B])",
    "r=realmax; [N,E]=histcounts(0,'BinLimits',[-r r],'NumBins',4); disp([all(isfinite(E)) E(2)/r E(3) E(4)/r])",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, ["1.0000    0.5000    0.8750    8.0000", "1.0000   -0.5000         0    0.5000"], out.join("\n"));
});

test("histcounts: equal bins are a + (b - a)*i/n correctly rounded, so an exact edge near realmax stays exact (Codex train review on #12256)", () => {
  const out = lines(run([
    "q=2^1017; [N,E,B]=histcounts(0,'BinLimits',q*[-117 26],'NumBins',11); disp([E(10)==0 N(10) B])",
    "[N,E]=histcounts(0.3,'BinLimits',[0 1],'NumBins',10); disp([E(4)==0.3 N(4)])",
  ].join("\n"))).map((l) => l.trim());
  assert.deepEqual(out, ["1     1    10", "1     1"], out.join("\n"));
});
