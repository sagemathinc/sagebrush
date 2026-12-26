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

/** near, its recursion begun `shift` arguments further down (which end a step falls on differs with it) */
const nearAt = (shift: number, up: number, f: () => unknown) => ((..._: unknown[]) => near(up, f)).apply(null, Array(shift).fill(0));

/** the distances from the end of the stack tried where a call makes an instance (which takes far more stack) */
const far = [...Array(60).keys(), ...Array.from({ length: 60 }, (_, i) => 60 + 7 * i)];

test("a new instance made next to the end of the stack isn't kept half made: the next call is right", async () => {
  // (the first engine call of a session, or the first after a Stop)
  for (const call of [sym, calls.engineCall, calls.binCall]) {
    const want = call();
    for (const up of far) {
      H.reset();
      nearAt(up % 6, up, call);
      assert.equal(H.state().inCall, 0, `${up} frames up`);
      assert.equal(call(), want, `${up} frames up`);
      await later();
    }
  }
  H.reset();
});

test("a retired instance collected after a call that ended early: the instance that call left isn't called", async () => {
  H.reset();
  const want = sym();
  for (const up of far) {
    H.reset();
    H.setRegister(() => {});
    sym();
    H.retire();
    const { id } = H.state().pending[0];
    nearAt(up % 6, up, sym);
    // (the two finalizers, which run between calls: what they raise ends the process)
    H.collected(id, "memory");
    H.collected(id, "buffer");
    assert.equal(sym(), want, `${up} frames up`);
    await later();
  }
  H.reset();
});

test("two and three stack overflows in engine calls in a row, then an ordinary call: it is right", async () => {
  const want = sym();
  for (const first of [[15], [15, 20], [30]]) for (let up = 0; up < 60; up++) {
    for (const k of first) nearAt(up % 6, k, sym);
    nearAt(up % 6, up, sym);
    assert.equal(sym(), want, `${first}, ${up} frames up`);
    await later();
  }
});

test("Ctrl-C where the stack runs out: KeyboardInterrupt in the call or at the next check, never lost", async () => {
  const { R } = require("../src/runtime/index");
  const Obj = require("../src/runtime/object");
  const m = Obj.hooks.importModule("_sbengine"), math = Obj.hooks.importModule("math");
  const isStop = (e: any) => e !== undefined && Obj.isinstance(Obj.toPyExc(e), Obj.T.KeyboardInterrupt);
  const symPy = Obj.getattr(m, "sym"), gcd = Obj.getattr(math, "gcd");
  const a = 3n ** 9000n * 7n ** 5000n, b = 3n ** 8000n * 11n ** 5000n;
  const request = ["diff", "P{s1:x}{n3/1;}", "x", "1"].join("\x1f");
  for (const [name, call] of [["sym", () => symPy(request)], ["gcd", () => gcd(a, b)], ["the check itself", () => R.interrupted()]] as [string, () => unknown][]) {
    call();
    let atOnce = 0, afterwards = 0;
    for (const up of far) {
      // (a new instance asks for a Ctrl-C at its first check)
      H.retire();
      I.requestCtrlC();
      const got = near(up, call);
      if (isStop(got.error)) atOnce++;
      else {
        let error: any;
        try {
          R.interrupted();
        } catch (err) {
          error = err;
        }
        assert.ok(isStop(error), `${name}, ${up} frames up: the Ctrl-C is lost`);
        afterwards++;
      }
      assert.equal(I.INTR[0] & I.INTR_CTRL_C, 0, `${name}, ${up} frames up`);
      await later();
    }
    assert.ok(atOnce > 0 && afterwards > 0, `${name}: ${atOnce} at once, ${afterwards} afterwards`);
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
var('y')
for r in [1/x >= abs(y), x*abs(x) <= abs(y), abs(x - y) <= x/2, x >= 0]:
    forget(); assume(r); print(solve(x^2 == -1, x))
`), `False True 1/2*(x + conjugate(x))/abs(x) 2
False (x + 1)*(x - 1) -1
False False
False False
False
False True 1
False 3*x^2
[x == -I if I >= abs(y), x == I if -I >= abs(y)]
[x == -I if -I <= abs(y), x == I if I <= abs(y)]
[x == -I if abs(-y - I) <= (-1/2*I), x == I if abs(-y + I) <= (1/2*I)]
[]
`);
});
