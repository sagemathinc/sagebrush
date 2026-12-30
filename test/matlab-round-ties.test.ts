import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// round(x, n) at ties: a single is read as the decimal it shows (#16716), and x*10^n is a tie only within roundoff of
// a half (#16714); norm(S, 'fro') of a sparse matrix with an Inf (#16567). The expected values: the nearest
// multiple of 10^-n by exact arithmetic, a tie within roundoff away from zero.
const cli = join(__dirname, "..", "src", "cli.js");

function checks(rows: string[]) {
  const r = spawnSync(process.execPath, [cli, "--matlab", "-c",
    rows.map((c, i) => `if ~isequaln(${c}, true), disp('row ${i}: ${c.replace(/'/g, "''")}'), end`).join("\n")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "");
}

test("round of singles: ties as written, away from zero (#16716)", () => {
  checks([
    "isequal(round(single(4.35), 1), single(4.4)) && isa(round(single(4.35), 1), 'single')",
    "isequal(round(single(4.35), 2, 'significant'), single(4.4))",
    "isequal(round(single([4.35 1.05 1.15 .35 -4.35]), 1), single([4.4 1.1 1.2 0.4 -4.4]))",
    "isequal(round(single([1.04 1.06 1234.5 3.14159 1.5e-7 0]), 1), single([1 1.1 1234.5 3.1 0 0]))",
    "isequaln(round(single([NaN Inf -Inf]), 1), single([NaN Inf -Inf]))",
    "isequal(round(single([155 145]), -1), single([160 150])) && isequal(round(single(123456.789), 2), single(123456.789))",
    "isequal(round(single(3.14159), 3, 'significant'), single(3.14)) && isequal(round(single(4.35 + 1.15i), 1), single(4.4 + 1.2i))",
  ]);
});

test("round to 15 and 16 digits gives the nearest multiple; ties of a few digits stay ties (#16714)", () => {
  checks([
    "round(3/13, 16) == 0.2307692307692308 && round(3/13, 16, 'significant') == 0.2307692307692308",
    "round(5/6, 15) == 0.833333333333333 && round(7/11, 15) == 0.636363636363636",
    "isequal(round(3.065:7.065, 2), [3.07 4.07 5.07 6.07 7.07]) && isequal(round([4.35 4.35-eps(4.35) 104.35-100], 1), [4.4 4.3 4.3])",
  ]);
  // every k/d with d <= 60 at 15 and 16 digits, against exact integer arithmetic
  const rows: string[] = [], want: string[] = [];
  const f64 = new Float64Array(1), u64 = new BigUint64Array(f64.buffer);
  for (let d = 2; d <= 60; d++) for (let k = 1; k < d; k++) for (const n of [15, 16]) {
    const x = k / d;
    f64[0] = x;
    const e = Number((u64[0] >> 52n) & 2047n) - 1075, m = (u64[0] & ((1n << 52n) - 1n)) | (1n << 52n);
    const num = 2n * m * 10n ** BigInt(n) + (1n << BigInt(-e)), q = num / (1n << BigInt(-e + 1));
    // (skip an x whose shortest decimal is itself a tie at n digits: rounded as written)
    if (/^0\.\d*5$/.test(String(x)) && String(x).length === n + 3) continue;
    rows.push(`${k}/${d} ${n}`);
    want.push(String(Number(`${q}e-${n}`)));
  }
  const r = spawnSync(process.execPath, [cli, "--matlab", "-c",
    `R = [${rows.map((s) => s).join(";")}];\nfor n = [15 16], K = R(:,2) == n; R(K,1) = round(R(K,1), n); end\nfprintf('%.17g\\n', R(:,1));`], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const got = r.stdout.trim().split("\n").map((s) => String(Number(s)));
  assert.equal(got.length, want.length);
  assert.deepEqual(rows.filter((_, i) => got[i] !== want[i]).slice(0, 5), []);
});

test("the Frobenius norm of a sparse matrix with an Inf or NaN (#16567)", () => {
  checks([
    "norm(sparse([Inf 0;0 1]), 'fro') == Inf && norm(sparse([-Inf 2;0 1]), 'fro') == Inf",
    "isnan(norm(sparse([NaN 0;0 Inf]), 'fro')) && norm(sparse([3 0;0 4]), 'fro') == 5",
  ]);
});
