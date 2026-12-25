import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The JavaScript stack runs out in an engine call, or in the clean-up after it (#24668): the call is over, its instance
// is retired, and the next call is right. Once, the call stayed counted and every later engine call of the session failed
// ("an engine instance must be created at the outer boundary ... calls 1").
const E = require("../src/runtime/engine");
const I = require("../src/runtime/interrupt");
const H = E.retireTest;
const cli = join(__dirname, "..", "src", "cli.js");

/** f's result or error, called `up` frames above the one in which the stack ran out */
function near(up: number, f: () => unknown): { value?: unknown; error?: any } {
  let level = 0;
  let out: { value?: unknown; error?: any } | null = null;
  const deep = (): void => {
    try {
      deep();
    } catch (err) {
      if (out !== null || level++ < up) throw err;
      try {
        out = { value: f() };
      } catch (error) {
        out = { error };
      }
    }
  };
  deep();
  return out!;
}
const later = () => new Promise((r) => setTimeout(r, 0));
const sym = () => E.symCall(["diff", "P{s1:x}{n3/1;}", "x", "1"].join("\x1f"));
const calls: Record<string, () => unknown> = {
  symCall: sym,
  engineCall: () => E.engineCall('{"fn":"progress_tables"}'),
  mpCall: () => Buffer.from(E.mpCall(new Uint8Array([1]))).toString("latin1"),
  binCall: () => Buffer.from(E.binCall(new Uint8Array([1]))).toString("latin1"),
  binCallPieces: () => E.binCallPieces([new Uint8Array([1])]).map((b: Uint8Array) => Buffer.from(b).toString("latin1")).join(""),
};

test("an engine call next to the end of the stack: it answers rightly or raises, is no longer counted, and the next one is right", async () => {
  for (const [name, call] of Object.entries(calls)) {
    const want = call();
    let raised = 0;
    for (let up = 0; up < 60; up++) {
      const got = near(up, call);
      if (got.error) raised++;
      else assert.equal(got.value, want, `${name}, ${up} frames up`);
      assert.equal(H.state().inCall, 0, `${name}, ${up} frames up`);
      assert.equal(call(), want, `after ${name}, ${up} frames up`);
      await later();
    }
    assert.ok(raised > 0, `${name}: the stack never ran out`);
  }
});

test("Ctrl-C in an engine call next to the end of the stack isn't lost: it stays pending until it is raised, and the next call is right", async () => {
  const want = sym();
  for (let up = 0; up < 60; up++) {
    I.requestCtrlC();
    near(up, sym);
    assert.notEqual(I.INTR[0] & I.INTR_CTRL_C, 0, `${up} frames up`);
    Atomics.and(I.INTR, 0, ~I.INTR_CTRL_C);
    assert.equal(H.state().inCall, 0, `${up} frames up`);
    assert.equal(sym(), want, `${up} frames up`);
    await later();
  }
});

/** the program's output */
function run(name: string, text: string): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-stack-"));
  try {
    writeFileSync(join(dir, name), text);
    return execFileSync(process.execPath, [cli, name], { cwd: dir, encoding: "utf8", timeout: 120_000, env: { ...process.env, SAGEBRUSH_ENGINE: "wasm" } });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("Python: a recursion without end that calls the engine, then an ordinary engine call", () => {
  assert.equal(run("main.py", `import math, sys
a, b = 3**9000 * 7**5000, 3**8000 * 11**5000
want = 3**8000
sys.setrecursionlimit(10**7)
def deep(up):
    try:
        return deep(up) + 1
    except RecursionError:
        if left[0] == 0:
            try:
                got.append(math.gcd(a, b) == want)
            except RecursionError:
                got.append("RecursionError")
        left[0] -= 1
        if left[0] < 0:
            return 0
        raise
seen, wrong = set(), 0
for up in range(40):
    left, got = [up], []
    deep(up)
    seen.update(got)
    wrong += math.gcd(a, b) != want
print(seen <= {True, "RecursionError"}, "RecursionError" in seen, wrong)
`), "True True 0\n");
});

test("Sage mode: assume(abs(x) < 1) and a question about another variable, then later questions", () => {
  assert.equal(run("main.sage", `var('n x a')
assume(abs(x) < 1)
print(bool(n < 2), bool(abs(x) < 1), abs(x).diff(x), 1 + 1)
try: limit(x^n, n=oo)
except (ValueError, NotImplementedError): pass
print(bool(n < 2), factor(x^2 - 1), matrix(QQ, 2, [1, 2, 3, 5]).det())
forget(); assume(abs(x) > 1); print(bool(n < 2), bool(x < 2))
forget(); assume(abs(x) < a); print(bool(n < 2), bool(x < 2))
forget(); assume(x^2 < 1); print(bool(n < 2))
forget(); assume(abs(x) < 1, x > 0); print(bool(n < 2), bool(x > 0), abs(x).diff(x))
forget(); print(bool(n < 2), diff(x^3, x))
`), `False True 1/2*(x + conjugate(x))/abs(x) 2
False (x + 1)*(x - 1) -1
False False
False False
False
False True 1
False 3*x^2
`);
});
