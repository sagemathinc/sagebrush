// Memory on the person's own computer: no cap of ours, as in Sage or Magma (numpy.ts ARRAY_LIMITS, heap.ts). The desktop
// app's engine tells its interpreter its heap (app/engine/thread.mjs sets __SAGEBRUSH_MEMORY__, all of the computer's
// memory by default), and the interpreter's heap guards take it; arrays have no byte cap there or in the CLI (Node
// itself); the browser byte cap remains 4 GiB.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const heap = require("../src/runtime/heap");
const np = require("../src/runtime/numpy");
const GiB = 2 ** 30;

test("which host is the person's own computer: the engine (its memory given) and Node's CLI; not a browser, Bun or Deno", () => {
  const node = { versions: { node: "24.21.0" }, getBuiltinModule() {} };
  assert.equal(heap.nativeHost({ __SAGEBRUSH_MEMORY__: 8 * GiB }), true, "the desktop app's engine");
  assert.equal(heap.nativeHost({ process: node }), true, "the CLI on Node");
  assert.equal(heap.nativeHost({ process: { versions: {} } }), false, "a browser (the page's process shim)");
  assert.equal(heap.nativeHost({}), false, "a browser without any");
  assert.equal(heap.nativeHost({ process: { ...node, versions: { node: "24", bun: "1.4.4" } } }), false, "Bun");
  assert.equal(heap.nativeHost({ process: { ...node, versions: { node: "24", deno: "2.5" } } }), false, "Deno");
  for (const v of [NaN, -5, 0, Infinity, "24000000000", null]) assert.equal(heap.hostMemory({ __SAGEBRUSH_MEMORY__: v }), null, String(v));
});

test("the arrays' byte cap: none on the person's own computer (this test's Node); the element cap unchanged", () => {
  assert.equal(np.ARRAY_LIMITS.bytes, Number.MAX_SAFE_INTEGER, "this test runs on Node: no cap");
  assert.equal(np.ARRAY_LIMITS.elements, 2 ** 32);
});

test("the engine's memory is its interpreter's heap limit (in a fresh Node: it is read once)", () => {
  const out = execFileSync(process.execPath, ["-e", `globalThis.__SAGEBRUSH_MEMORY__ = ${24 * GiB}; const h = require(${JSON.stringify(require.resolve("../src/runtime/heap"))}); console.log(h.heapLimit());`], { encoding: "utf8" });
  assert.equal(Number(out.trim()), 24 * GiB);
});

test("a JavaScript engine limit hit is a MemoryError naming it; a dict or set past V8's Map size too, not an internal error", () => {
  const { R } = require("../src/compile");
  const F = require("../src/runtime/format");
  for (const [message, says] of [
    ["Invalid array length", /a list, tuple or other array past the JavaScript engine's largest \(about 2\*\*27 = 134,217,728 items in V8/],
    ["Map maximum size exceeded", /a dict or set past the JavaScript engine's largest \(2\*\*24 = 16,777,216 entries in V8/],
    ["Set maximum size exceeded", /a dict or set past/],
    ["Invalid string length", /a string past the JavaScript engine's largest \(2\*\*29 - 24 = 536,870,888 characters in V8/],
    ["Maximum BigInt size exceeded", /an int past the JavaScript engine's largest \(2\*\*30 bits in V8/],
    ["BigInt generated from this operation is too big", /an int past the JavaScript engine's largest \(2\*\*20 bits in JavaScriptCore/],
    ["Array buffer allocation failed", /the computer couldn't give the memory an array buffer needed/],
    ["Failed to allocate memory", /^the computer couldn't give the memory needed$/],
    ["WebAssembly.Memory.grow(): Maximum memory size exceeded", /a WebAssembly module's memory past its maximum \(4 GiB at most: wasm32\)/],
    ["WebAssembly.Memory.grow would exceed the memory's declared maximum size", /a WebAssembly module's memory past its maximum \(4 GiB at most: wasm32\)/],
    ["WebAssembly.Memory.grow expects the delta to be a valid page count", /a WebAssembly module's memory past its maximum \(4 GiB at most: wasm32\)/],
    ["failed to grow memory", /a WebAssembly module's memory: more than the computer could give/],
    ["WebAssembly.Memory.grow(): Unable to grow instance memory", /a WebAssembly module's memory: more than the computer could give/],
  ] as [string, RegExp][]) {
    const exc = R.toPyExc(new RangeError(message));
    assert.ok(R.typeOf(exc) === R.T.MemoryError, `${message}: ${R.typeOf(exc).$name}`);
    assert.match(F.str(exc), says, message);
  }
  // (a RangeError that isn't an allocation stays an internal error)
  assert.ok(R.typeOf(R.toPyExc(new RangeError("toFixed() digits argument must be between 0 and 100"))) === R.T.SystemError);
});

test("a real dict past 2**24 entries: a named MemoryError (V8's Map limit)", () => {
  // (the CLI, a fresh process: 2**24 + 1 int keys, about 1 GiB of heap at most, refused at the limit with its name)
  const out = execFileSync(process.execPath, ["--max-old-space-size=8192", require.resolve("../src/cli.js"), "-c", "d = {}\ntry:\n    for i in range(2**24 + 1):\n        d[i] = None\n    print('made', len(d))\nexcept MemoryError as e:\n    print(len(d), e)"], { encoding: "utf8", timeout: 600000 });
  assert.match(out.trim(), /^16777216 a dict or set past the JavaScript engine's largest \(2\*\*24 = 16,777,216 entries in V8: Chrome, Edge, the app, the CLI on Node\)$/);
});

test("an engine call whose request or reply the computer can't give the memory for is a MemoryError; another error stays a RuntimeError", () => {
  const { R } = require("../src/compile");
  require("../src/runtime/engine");
  const mp = R.getattr(R.importModule("_sbengine"), "mp");
  const real = globalThis.TextEncoder;
  // (the request's bytes are made inside the call's own try, as the reply's are: the host's error is given there)
  const kind = (error: Error) => {
    globalThis.TextEncoder = class extends real { encode(): never { throw error; } };
    try {
      R.callObj(mp, ["{}"]);
    } catch (e) {
      const exc = R.toPyExc(e);
      return [R.typeOf(exc).$name, require("../src/runtime/format").str(exc)];
    } finally {
      globalThis.TextEncoder = real;
    }
    return null;
  };
  assert.deepEqual(kind(new RangeError("Array buffer allocation failed")), ["MemoryError", "the computer couldn't give the memory an array buffer needed"]);
  // (what Node's own TextEncoder says)
  assert.deepEqual(kind(new RangeError("Failed to allocate memory")), ["MemoryError", "the computer couldn't give the memory needed"]);
  // (a view past a buffer's end: a bug in the engine, never told as a limit of memory)
  const past = (() => { try { return new Uint8Array(new ArrayBuffer(8), 0, 9) as never; } catch (e) { return e as Error; } })();
  assert.deepEqual(kind(past), ["RuntimeError", "Sagebrush engine: Invalid typed array length: 9"]);
  assert.deepEqual(kind(new RangeError("offset is out of bounds")), ["RuntimeError", "Sagebrush engine: offset is out of bounds"]);
  assert.deepEqual(kind(new Error("bad_reply: x")), ["RuntimeError", "Sagebrush engine: bad_reply: x"]);
  // (the native engine's own refusal, engine/node/src/spare.rs)
  assert.deepEqual(kind(new Error("no_memory: the computer couldn't give the memory needed")), ["MemoryError", "the computer couldn't give the memory needed"]);
});

// (the WebAssembly engine: its module with a maximum of its own stands in for a computer that gives no more memory)
test("memory the WebAssembly engine isn't given: a MemoryError with the size asked for, from every kind of call; the object and the session go on", { skip: process.env.SAGEBRUSH_ENGINE === "native" && "the WebAssembly engine's" }, () => {
  const { R, execModule, libDir } = require("../src/compile");
  R.importModule("sys").path.push(libDir());
  const G = require("../src/runtime/engine");
  const { str } = require("../src/runtime/format");
  const H = G.retireTest;
  const whole = new Uint8Array(readFileSync(join(__dirname, "../../wasm/sagebrush-engine.wasm")));
  const pages = firstPages(whole);
  const kind = (f: () => unknown) => {
    try {
      f();
      return "an answer";
    } catch (e) {
      const exc = R.toPyExc(e);
      return `${R.typeOf(exc).$name}: ${str(exc)}`;
    }
  };
  const SAYS = /^MemoryError: the computer couldn't give the memory needed \((\d+) more bytes were asked for\)$/;
  // (the size in the sentence, of a call that has to end so)
  const asked = (what: string, f: () => unknown) => {
    const said = kind(f), m = SAYS.exec(said);
    assert.ok(m, `${what}: ${said}`);
    return Number(m[1]);
  };
  const primes = (stop: number) => JSON.parse(G.engineCall(JSON.stringify({ fn: "primes", start: 0, stop }))).ok;
  const goesOn = (what: string) => assert.deepEqual(primes(20), [2, 3, 5, 7, 11, 13, 17, 19], `${what}: the next call`);
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const mp = (op: string, ...args: (string | Buffer)[]) => new Uint8Array(Buffer.concat([u32(op.length), Buffer.from(op), u32(args.length), ...args.flatMap((a) => [u32(a.length), Buffer.from(a as any)])]));
  const N = 12 << 20;
  try {
    process.env.SAGEBRUSH_ENGINE ??= "wasm";
    H.setModule(capped(whole, pages + 24));
    H.retire();
    goesOn("before");
    // (a request larger than the room there is: the size is the request's own)
    const long = JSON.stringify({ fn: "primes", start: 0, stop: 20, more: "a".repeat(N) });
    assert.equal(asked("a JSON request", () => G.engineCall(long)), long.length);
    goesOn("a JSON request");
    assert.equal(asked("a symbolic request", () => G.symCall("a".repeat(N))), N);
    goesOn("a symbolic request");
    assert.equal(asked("a polynomial request", () => G.mpCall(new Uint8Array(N))), N);
    goesOn("a polynomial request");
    assert.equal(asked("a binary request", () => G.binCall(new Uint8Array(N))), N);
    goesOn("a binary request");
    assert.equal(asked("a binary request in pieces", () => G.binCallPieces([new Uint8Array(N - 5), new Uint8Array(5)])), N);
    goesOn("a binary request in pieces");
    // (a call that runs short while it computes)
    assert.ok(asked("an expansion", () => G.symCall("expand\x1fP{A4{n1/1;}{s1:x}{s1:y}{s1:z}}{n40/1;}")) > 0);
    goesOn("an expansion");
    const poly = G.mpCall(mp("new", "2", Array.from({ length: 1000 }, (_, i) => `${1000 * i},0:1`).join(";"))).subarray(10);
    const other = G.mpCall(mp("new", "2", Array.from({ length: 1000 }, (_, i) => `${i},0:1`).join(";"))).subarray(10);
    assert.ok(asked("a product", () => G.mpCall(mp("mul", Buffer.from(poly), Buffer.from(other)))) > 0);
    goesOn("a product");
    // (what a person has: the variable is as it was, and the same line works once there is memory)
    execModule(`from sage.all import *
x, y, z = var('x y z')
e = (x + y + z + 1)**24
try:
    e.expand(); said = 'an answer'
except Exception as err:
    said = type(err).__name__ + ': ' + str(err)
still = str(e)
def again():
    return int(e.expand().number_of_operands())
`, "<short>", "__main__");
    const main = R.importModule("sys").modules;
    const get = (name: string) => R.getattr(R.getitem(main, "__main__"), name);
    assert.match(get("said"), SAYS);
    assert.equal(get("still"), "(x + y + z + 1)^24");
    H.setModule(null);
    H.retire();
    // (the monomials of degree at most 24 in three variables)
    assert.equal(Number(R.callObj(get("again"), [])), (27 * 26 * 25) / 6);
    // (a module that can't even be set up)
    H.setModule(capped(whole, pages));
    H.retire();
    assert.ok(asked("a new instance", () => primes(20)) > 0);
  } finally {
    H.reset();
    H.setModule(null);
  }
  goesOn("the real module again");
});

/** The section with this id of a WebAssembly module: where it starts, where its body starts, where it ends. */
function section(b: Uint8Array, id: number): [number, number, number] {
  let i = 8;
  while (i < b.length) {
    const at = i, k = b[i++];
    let n = 0, f = 1, x: number;
    do { x = b[i++]; n += (x & 127) * f; f *= 128; } while (x & 128);
    if (k === id) return [at, i, i + n];
    i += n;
  }
  throw new Error(`no section ${id}`);
}
const uleb = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...uleb(Math.floor(n / 128))]);
/** The pages the module's one memory starts with (it declares no maximum). */
function firstPages(b: Uint8Array): number {
  const [, at] = section(b, 5);
  assert.deepEqual([b[at], b[at + 1]], [1, 0], "one memory, no maximum");
  let n = 0, f = 1, i = at + 2, x: number;
  do { x = b[i++]; n += (x & 127) * f; f *= 128; } while (x & 128);
  return n;
}
/** The module with a maximum of `most` pages: a grow past it is refused, as by a computer that has no more. */
function capped(b: Uint8Array, most: number): Uint8Array {
  const [at, , end] = section(b, 5);
  const body = [1, 1, ...uleb(firstPages(b)), ...uleb(most)];
  return new Uint8Array(Buffer.concat([b.subarray(0, at), Buffer.from([5, ...uleb(body.length), ...body]), b.subarray(end)]));
}
