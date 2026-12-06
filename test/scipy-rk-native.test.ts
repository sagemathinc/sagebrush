import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

// scipy.integrate's explicit Runge-Kutta arithmetic is native (_numpy._rk_*, #4220): the same float
// operations in the same order as lib/scipy/integrate.py's Python loops, so every result is master's,
// bit for bit (test/scipy_rk_native_cases.expected is master bca0d763's output), and an input the native
// code does not take falls back to those loops.
const TEST = __dirname + "/../../test/";
const run = (f: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + f], { encoding: "utf8" });
test("RK23, RK45 and DOP853 give master's bits through solve_ivp, odeint and ode", () => {
  const want = readFileSync(TEST + "scipy_rk_native_cases.expected", "utf8").split("\n");
  const got = run("scipy_rk_native_cases.py").split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `scipy_rk_native_cases.py line ${i + 1}`);
});
test("the native arithmetic's contract: results, fallbacks, every stage row written, tables unchanged", () => {
  assert.equal(run("scipy_rk_native_contract.py").trim(), "rk native contract: ok");
});
