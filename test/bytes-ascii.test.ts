import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { slowSkip } from "./slow-tests";

// bytes and bytearray methods by ASCII rules, as CPython 3.14's: case, the predicates, whitespace, line ends,
// a bytearray's repr (test/bytes_ascii_cases.py),
// compared with CPython.
const TEST = __dirname + "/../../test/";
test("bytes and bytearray follow ASCII rules, as CPython's", () => {
  const name = "bytes_ascii_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
});

// (a bounded whitespace split or an ASCII predicate on a large input needs memory for its result only, as
// CPython's: 100 MB of words split once under a 512 MB heap, which collecting every word first would not fit)
test("a bounded bytes split and the ASCII predicates scan in place, in memory for the result only", () => {
  const src = 'b = b"a " * 50_000_000\nr = b.split(None, 1)\nq = b.rsplit(None, 1)\nprint(len(r), len(r[1]), len(q), len(q[0]), b.isalpha(), b.islower(), b.isspace())';
  const out = execFileSync(process.execPath, ["--max-old-space-size=512", __dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
  assert.equal(out, "2 99999998 2 99999997 False True False\n");
});

// (find and index of one byte read the bytes between start and end only, as CPython's: a 4 MiB buffer scanned a line
// at a time, as io.BufferedReader.readline does with its 128 KiB default buffer, is linear, about 0.1 s; a latin-1
// copy of the whole receiver per call took over a minute)
test("one byte found between start and end without a copy of the whole receiver: a scan a line at a time is linear", () => {
  const src = [
    "for T in (bytes, bytearray):",
    '    b = T(b"x" * 63 + b"\\n") * 65536',
    "    p = n = 0",
    '    while (i := b.find(b"\\n", p)) >= 0:',
    "        p, n = i + 1, n + 1",
    "    print(T.__name__, n, p == len(b), b.index(10, len(b) - 64))",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8", timeout: 30_000 });
  assert.equal(out, "bytes 65536 True 4194303\nbytearray 65536 True 4194303\n");
});

// (the ASCII methods read the bytes themselves, never a JS string of them, as CPython's: past V8's longest string,
// 2**29 - 24 characters, a string view raised SystemError.  Here the answers found at the first byte, so the input's
// allocation is the time; whole scans of it are the slow test, about 9 s)
test("the ASCII methods work on an input longer than a JS string can be: the answers at its first byte", () => {
  const src = 'b = b"!" * 540_000_000\nprint(b.isalpha(), b.isalnum(), b.isdigit(), b.isspace(), b.strip() is b, b.lstrip() is b, b.rstrip() is b)\ndel b\nb = bytearray(b"A") * 540_000_000\nprint(b.islower(), b.isdigit(), b.isspace())';
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
  assert.equal(out, "False False False False True True True\nFalse False False\n");
});
test("the ASCII methods work on an input longer than a JS string can be: whole scans", { skip: slowSkip }, () => {
  const src = 'b = b" " * 540_000_000\nprint(b.split(None, 1), b.rsplit(None, 1), b.strip(), b.isspace())\ndel b\nb = bytearray(b"!") * 540_000_000\nprint(b.isupper(), b.split()[0][:3], len(b.splitlines(True)))';
  const out = execFileSync(process.execPath, ["--max-old-space-size=512", __dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
  assert.equal(out, "[] [] b'' True\nFalse bytearray(b'!!!') 1\n");
});
