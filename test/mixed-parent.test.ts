import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Mixed-parent + - * / and == (issue 17430): the parents decide, never a conversion of the value.
const TEST = join(__dirname, "..", "..", "test");
const CLI = join(__dirname, "..", "src", "cli.js");
const sage = (file: string) => execFileSync(process.execPath, [CLI, "--sage", file], { encoding: "utf8", timeout: 240000 }).trimEnd().split("\n");

test("residues, polynomials and fractions of polynomials meet, or refuse each other, as in Sage 10.10", () => {
  const got = sage(join(TEST, "mixed_parent_cases.sage"));
  const want = readFileSync(join(TEST, "mixed_parent_cases.out"), "utf8").trimEnd().split("\n");
  const wrong = want.flatMap((w, i) => (w === got[i] ? [] : [`Sage:       ${w}\nSagebrush:  ${got[i]}`]));
  assert.equal(wrong.length, 0, `${wrong.length} of ${want.length} rows differ:\n${wrong.slice(0, 20).join("\n")}`);
  assert.equal(got.length, want.length);
});

// Sage computes these in the fraction field of the polynomials over the inexact field (1 + RR(3/2) is
// 2.50000000000000 there), which Sagebrush does not have: a refusal, never the exact 5/2.
test("a fraction over ZZ or QQ with an inexact number is refused, not computed exactly", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-mixed-"));
  try {
    const file = join(dir, "refused.sage");
    writeFileSync(file, `
import operator
x = QQ['x'].gen(); z = ZZ['x'].gen()
inexact = [RR(3)/2, RDF(3)/2, RealField(100)(3)/2, RealField(24)(3)/2, CC(1, 2), CDF(1, 2), ComplexField(100)(1, 2), float(1.5), complex(1, 2), RR['x'].gen(), CC['x'](1)]
for a in [QQ['x'].fraction_field()(1), x/(x + 2), ZZ['x'].fraction_field()(1), z/(z + 2)]:
    for b in inexact:
        for op in [operator.add, operator.sub, operator.mul, operator.truediv]:
            for s, t in [(a, b), (b, a)]:
                try:
                    print("computed", s, op.__name__, t, "=", op(s, t))
                except NotImplementedError as e:
                    print(e)
# (5 is 0 in characteristic 5: ZeroDivisionError, where Sage 10.10 ends in a segmentation fault over GF(5))
F5 = GF(5)['x'].fraction_field(); F25 = GF(25, 'b')['x'].fraction_field()
for f in [lambda: F5(1) + 1/5, lambda: 1/5 * F25(1), lambda: 1/(5*z) - GF(5)(2)]:
    try:
        print("computed", f())
    except ZeroDivisionError as e:
        print("ZeroDivisionError:", e)
for f in [lambda: QQ['x'].quotient(x^2 + 1, 't').gen() * RR(3/2)]:
    try:
        print("computed", f())
    except TypeError as e:
        print("TypeError:", e)
`);
    const out = sage(file);
    const refused = out.slice(0, -4);
    assert.equal(refused.length, 4 * 11 * 4 * 2);
    const fields = ["Real Field with 53 bits of precision", "Real Double Field", "Real Field with 100 bits of precision", "Real Field with 24 bits of precision", "Complex Field with 53 bits of precision",
      "Complex Double Field", "Complex Field with 100 bits of precision", "Real Double Field", "Complex Double Field", "Real Field with 53 bits of precision", "Complex Field with 53 bits of precision"];
    refused.forEach((line, i) =>
      assert.equal(line, `the fraction field of Univariate Polynomial Ring in x over ${fields[Math.floor(i / 8) % fields.length]} is not available in sagebrush yet`));
    const zero = "ZeroDivisionError: fraction field element division by zero";
    assert.deepEqual(out.slice(-4), [zero, zero, zero,
      "TypeError: unsupported operand parent(s) for *: 'Univariate Quotient Polynomial Ring in t over Rational Field with modulus x^2 + 1' and 'Real Field with 53 bits of precision'"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
