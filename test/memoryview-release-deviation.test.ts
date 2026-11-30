import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A documented deviation (design/python-deviations.md, by ruling): a memoryview is released at once by release() or
// a with block, as CPython's; one whose last reference is dropped (del, or a parent view under a released slice) is
// released only when the host's collector runs, where CPython's reference counting releases it at once. Until then
// its exporter can't be resized. Pinned so that a change here is seen.
const run = (src: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }).trim();

test("memoryviews: release() and with release at once; a dropped view keeps its exporter fixed until the collector runs", () => {
  assert.equal(run("a = bytearray(b'xy')\nm = memoryview(a)\nm.release()\nprint(a.pop())\nwith memoryview(a) as n:\n    pass\nprint(a.pop())"), "121\n120");
  assert.equal(run("a = bytearray(b'x')\nm = memoryview(a)\ndel m\ntry:\n    a.pop()\n    print('released')\nexcept BufferError:\n    print('BufferError')"), "BufferError");
  assert.equal(run("a = bytearray(b'xy')\ns = memoryview(a)[0:1]\ns.release()\ntry:\n    a.pop()\n    print('released')\nexcept BufferError:\n    print('BufferError')"), "BufferError");
});
