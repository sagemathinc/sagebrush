import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const CASES = __dirname + "/../../test/memoryview_cases.py";
const CLI = __dirname + "/../src/cli.js";

// Pinned stdout from the cases under CPython 3.14.10 (64-bit little-endian Linux).
const expected = {
  7: { name: "export lifetime", output: `7 bytearray BufferError BufferError bytearray(b'abc') b'abc'
7 slice b'xz' BufferError
7 readonly b'xyz' BufferError
7 cast [120, 121, 122] BufferError
7 view of view BufferError
7 released 122 bytearray(b'xy')
7 context BufferError None
7 exit 121
7 array shrink BufferError BufferError BufferError BufferError [1, 2, 3]
7 array grow BufferError BufferError BufferError BufferError BufferError BufferError BufferError [1, 2, 3]
7 array no change BufferError None None None None None
7 array writes [4, 5, 6]
7 array released 4 [6, 5]
7 during slice BufferError
7 slice after release b'ac'
7 slice freed 99
7 failed slice ValueError
7 failed slice freed 98
7 repeat count first OverflowError MemoryError BufferError [1, 2]
7 empty repeat count OverflowError None
7 index repeat count None True BufferError OverflowError BufferError [1, 2]
7 index repeat released True [1, 2, 1, 2] [] [1, 2, 1, 2]
7 insert checks first TypeError OverflowError TypeError BufferError [1, 2]
7 frombytes checks first TypeError TypeError ValueError BufferError [1, 2]
7 insert released [1, 3, 2] TypeError TypeError [1, 3, 2]
7 reflected repeat reflected reflected [1, 2]
7 declined reflection [1, 2, 1, 2] BufferError [1, 2]
7 array as count TypeError [1, 2, 1, 2]
7 huge count of empty array('i') array('i') array('i') MemoryError
7 direct repeat TypeError TypeError TypeError [1, 2, 1, 2]
` },
  8: { name: "live iteration", output: `8 iterator type memory_iterator True
8 live 120 121 99 StopIteration
8 exhausted StopIteration
8 typed -7
8 released ValueError ValueError ValueError
8 retained BufferError 97 StopIteration
8 released exporter 97
8 half 2.0 1.0 [2.0, 1.0]
` },
  9: { name: "bit-preserving slice assignment", output: `9 float32 0100807f2301c07f
9 reverse overlap 2301c07f0100807f
9 float64 strided 010000000000f07f0000000000000000020000000000f8ff0000000000000000
9 contiguous overlap bytearray(b'aabcd')
9 strided overlap bytearray(b'dabca')
9 structures ValueError ValueError TypeError bytearray(b'dabca')
9 bool bytes 0200ff
` },
  10: { name: "NaN equality", output: `10 nan False True False False
10 ordinary True False True True
10 released operands False False True
10 released identity True False False
10 half nan False True True True
` },
  11: { name: "hashability and cached hashes", output: `11 mutable bytes ValueError TypeError
11 mutable array TypeError
11 readonly True True
11 cached True
11 uncached ValueError
11 formats True True ValueError
11 unhashable subclass TypeError
11 during exporter hash BufferError
11 cached after exporter write True True
11 released after hash 98
` },
  12: { name: "signed 64-bit strides", output: `12 positive (9223372036854775807,) [97]
12 negative (-9223372036854775807,) [99]
12 composed (-2,) (2,) (-9223372036854775807,) (-2,)
12 typed (-4,) b'abcd' (4,) b'efgh'
12 empty (-4,) b''
12 safe boundary (36028797018963972,)
12 index called
12 index result (-4,) ValueError
` },
};
for (const [item, { name, output }] of Object.entries(expected)) {
  test(`memoryview B151 #${item} — ${name}`, () => {
    const actual = spawnSync(process.execPath, [CLI, CASES, item], { encoding: "utf8" });
    assert.equal(actual.status, 0, actual.error?.message ?? actual.stdout + actual.stderr);
    assert.equal(actual.stdout, output);
  });
}

// (a review's HOLD: equality copied both views' items whole before comparing, and a 1 MiB view exhausted a small
// heap; items are compared one at a time, as CPython's unpack_cmp)
test("comparing a large memoryview with itself under a small heap: CPython's result", () => {
  const code = 'm = memoryview(bytes(1 << 20)).cast("c")\nprint(len(m), m.format)\nprint(m == m)\nprint("completed")';
  const r = spawnSync(process.execPath, ["--max-old-space-size=96", CLI, "-c", code], { encoding: "utf8", timeout: 300000 });
  assert.equal(r.stdout, "1048576 c\nTrue\ncompleted\n", r.stderr);
  assert.equal(r.status, 0);
});
