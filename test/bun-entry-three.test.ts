import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// scripts/bun-entry.cjs: a program started without its input, output or errors, with a stand-in for the system's files (the
// program itself: scripts/test-bun-exe.mjs).
const text = readFileSync(join(__dirname, "..", "..", "scripts", "bun-entry.cjs"), "utf8");
const part = text.slice(text.indexOf("function holdThree()"), text.indexOf("if (isMainThread) {"));

/** what is open after its start, and what its output wrote, where `open` are given and a new file takes the first free number
 * (`others`: numbers that something else has taken by then; `failing`: the first look at each fails all the same) */
function start(open: number[], others: number[] = [], failing: number[] = []) {
  const is = new Map<number, string>(open.map((n) => [n, "given"])), wrote: string[] = [], process: any = {};
  const fs = {
    fstatSync: (n: number) => { const i = failing.indexOf(n); if (i >= 0) { failing.splice(i, 1); throw new Error("EIO"); } if (!is.has(n)) throw Object.assign(new Error("EBADF"), { code: "EBADF" }); },
    openSync: (p: string) => { let n = 0; while (is.has(n) || others.includes(n)) n++; is.set(n, p); return n; },
    closeSync: (n: number) => is.delete(n),
    writeSync: (n: number, b: Buffer) => { fs.fstatSync(n); wrote.push(`${is.get(n)} ${b}`); return b.length; },
  };
  const mods: Record<string, unknown> = { "node:fs": fs, "node:os": { devNull: "null" }, "node:tty": { isatty: () => false }, "node:stream": require("node:stream") };
  const [hold, at] = new Function("process", "require", part + "\nreturn [holdThree, writeAtOnce];")(process, (n: string) => mods[n]);
  const none = hold();
  at("stdout", 1, none);
  at("stderr", 2, none);
  const errors: Error[] = [];
  for (const k of ["stdout", "stderr"]) { process[k].on("error", (e: Error) => errors.push(e)); process[k].write(k); }
  return { is: [...is].sort((a, b) => a[0] - b[0]), wrote, errors, none };
}

test("all three given: nothing is opened", () => {
  assert.deepEqual(start([0, 1, 2]), { is: [[0, "given"], [1, "given"], [2, "given"]], wrote: ["given stdout", "given stderr"], errors: [], none: [] });
});
test("one or all missing: the null device has its number, and output to it is no error", () => {
  assert.deepEqual(start([0, 2]), { is: [[0, "given"], [1, "null"], [2, "given"]], wrote: ["null stdout", "given stderr"], errors: [], none: [] });
  assert.deepEqual(start([]), { is: [[0, "null"], [1, "null"], [2, "null"]], wrote: ["null stdout", "null stderr"], errors: [], none: [] });
});
test("a number that can't be had: output there goes nowhere, and no other file is left open or written", () => {
  assert.deepEqual(start([0, 2], [1]), { is: [[0, "given"], [2, "given"]], wrote: ["given stderr"], errors: [], none: [1] });
});
test("a look that fails once says nothing: what is given stays", () => {
  assert.deepEqual(start([0, 1, 2], [], [1, 2]), { is: [[0, "given"], [1, "given"], [2, "given"]], wrote: ["given stdout", "given stderr"], errors: [], none: [] });
});
