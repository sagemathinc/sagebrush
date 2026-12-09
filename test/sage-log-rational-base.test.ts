import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// The log of a negative RealField(p) number to a non-integral rational
// symbolic base (#3453): Sage 10.10 keeps log(1001/1000) unevaluated and
// divides the p-bit complex log of the number by it, at every precision:
// log(RealField(7)(-2), SR(1001/1000)) is (0.70 + 3.2*I)/log(1001/1000), whose
// .n() is 695.660098336321 + 3157.82786211094*I.  Sagebrush refused the 7-
// and 100-bit cases with NotImplementedError.
test("log(RealField(p)(-2), SR(1001/1000)) is the symbolic quotient at 7, 53 and 100 bits", () => {
  const src = [
    "q = SR(1001/1000)",
    "for p in (7, 53, 100):",
    "    v = log(RealField(p)(-2), q)",
    "    print(v, v.parent())",
    "print(log(RealField(7)(-2), q).n())",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--sage"], { input: src, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split("\n"), [
    "(0.70 + 3.2*I)/log(1001/1000) Symbolic Ring",
    "(0.693147180559945 + 3.14159265358979*I)/log(1001/1000) Symbolic Ring",
    "(0.69314718055994530941723212146 + 3.1415926535897932384626433833*I)/log(1001/1000) Symbolic Ring",
    "695.660098336321 + 3157.82786211094*I",
  ]);
});
