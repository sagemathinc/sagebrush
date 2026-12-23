import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// bytes(x) consults x's __bytes__ first, before the str refusal, the int count and the buffer: a bytes subclass's
// override is used and its result returned as it is; bytearray(x) never consults it; an object that is neither a
// buffer, a count nor iterable is "cannot convert" (test/bytes_dunder_cases.py), compared with CPython.
const TEST = __dirname + "/../../test/";
const cases = (name: string) => {
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
};
test("bytes() and __bytes__, as CPython's", () => cases("bytes_dunder_cases.py"));
// (io, open, hashlib, hmac, base64, codecs, pickle, ...: a subclass's contents, never its __bytes__)
test("what reads a bytes-like object ignores a subclass's __bytes__, as CPython's", () => cases("bytes_reads_cases.py"));
