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

// (PR #7941's review) the base's numerical value: n() takes RR(q), the correctly
// rounded double of the rational, as Sage 10.10 (RR((2^54 + 4)/(2^54 + 7)) is
// 1 - 2^-53; the double quotient of its numerator and denominator was 1 - 2^-52),
// and a value the doubles lose past their range comes from the MP evaluation
test("n() of log(RealField(7)(-2), q) for rational bases near 1 and past the doubles is Sage 10.10's", () => {
  const src = [
    "r = RealField(7)(-2)",
    "for q in ((2^54 + 4)/(2^54 + 7), 3/2^1024, 2^1200/3):",
    "    print(log(r, SR(q)).n())",
    "print(float(SR((2^54 + 4)/(2^54 + 7))) == 1 - 2.0^-53)",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--sage"], { input: src, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split("\n"), [
    "-6.26281823181210e15 - 2.84289726477763e16*I",
    "-0.000981131789758926 - 0.00445367688834389*I",
    "0.000837042146693450 + 0.00379960704791184*I",
    "True",
  ]);
});

// (PR #7941's review) a negative rational symbolic base is the principal
// logarithm I*pi + log(-b), as Sage 10.10's (0.70 + 3.2*I)/(I*pi + log(1/2))
test("log(RealField(p)(-2), SR(-1/2)) divides by I*pi + log(1/2)", () => {
  const src = [
    "r = RealField(7)(-2)",
    "v = log(r, SR(-1/2))",
    "print(bool(v*(I*pi + log(SR(1/2))) == SR(r.log())))",
    "print(bool(log(RealField(100)(-2), SR(-2))*(I*pi + log(SR(2))) == SR(RealField(100)(-2).log())))",
    "print(v)",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--sage"], { input: src, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.deepEqual(lines.slice(0, 2), ["True", "True"]);
  assert.match(lines[2], /^\(0\.70 \+ 3\.2\*I\)\/\(.*I\*pi.*\)$/, lines[2]);
  assert.doesNotMatch(lines[2], /log\(-/, lines[2]);
});
