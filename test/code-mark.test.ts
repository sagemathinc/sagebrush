import test from "node:test";
import assert from "node:assert/strict";
import { codeMark } from "../src/code-mark";

test("codeMark: FNV-1a of the UTF-8 bytes, line ends alike, nothing else changed", () => {
  // (the published values of 32-bit FNV-1a)
  assert.equal(codeMark(""), "811c9dc5");
  assert.equal(codeMark("a"), "e40c292c");
  assert.equal(codeMark("foobar"), "bf9cf968");
  assert.equal(codeMark("print(1)\n"), "0929a97c");
  assert.equal(codeMark("a\r\nb\rc"), codeMark("a\nb\nc"));
  assert.notEqual(codeMark("x = 1 "), codeMark("x = 1"));
  assert.match(codeMark("π = 3"), /^[0-9a-f]{8}$/);
});
