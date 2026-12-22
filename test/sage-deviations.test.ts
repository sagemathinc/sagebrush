import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { preparse } from "../src/sagepre";

// The documented deviations from Sage (design/sage-deviations.md), pinned with both texts: a change to any of these
// lines is a change to that list.

test("a literal after a comment inside an f-string field is preparsed (Sage 10.10 leaves it, which is invalid Python)", () => {
  const src = "f'''{1.5 # := comment\n + 2r}'''";
  const sage = "f'''{RealNumber('1.5') # := comment\n + 2r}'''"; // Sage 10.10's preparse(src)
  const sagebrush = "f'''{RealNumber('1.5') # := comment\n + 2}'''";
  assert.equal(preparse(src), sagebrush);
  assert.notEqual(preparse(src), sage);
});

test("factor of NaN and of an infinity: no factorization, as for 0 (Sage 10.10 has them as units)", () => {
  // [input, Sage 10.10's answer, Sagebrush's]
  const rows = [
    ["RR('NaN')", "NaN", "factorization of NaN is not defined"],
    ["RDF('NaN')", "NaN", "factorization of NaN is not defined"],
    ["float('nan')", "NaN", "factorization of NaN is not defined"],
    ["CC(RR('NaN'))", "NaN", "factorization of NaN is not defined"],
    ["RR(oo)", "+infinity", "factorization of +infinity is not defined"],
    ["RDF(oo)", "+infinity", "factorization of +infinity is not defined"],
    ["float('inf')", "+infinity", "factorization of +infinity is not defined"],
    ["RealField(100)(oo)", "+infinity", "factorization of +infinity is not defined"],
    ["RR(-oo)", "-infinity", "factorization of -infinity is not defined"],
  ];
  const src = `for x in [${rows.map(r => r[0]).join(", ")}]:
    try:
        print(factor(x))
    except ArithmeticError as e:
        print(e)
    # the proof: a unit's product with its inverse is 1
    assert parent(x) in (float, CC) or not x * x^-1 == 1
`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), rows.map(r => r[2]));
  rows.forEach(r => assert.notEqual(r[1], r[2]));
});

test("euler_phi of a complex number that isn't real is refused (Sage 10.10 orders it by its real part)", () => {
  // [input, Sage 10.10's answer, Sagebrush's]
  const rows = [
    ["CC(0, 1)", "1", "PariError: incorrect type in eulerphi (t_COMPLEX)"],
    ["CDF(0, 1)", "1", "PariError: incorrect type in eulerphi (t_COMPLEX)"],
    ["CC(-3, 5)", "0", "PariError: incorrect type in eulerphi (t_COMPLEX)"],
    ["CC(RR('NaN'))", "0", "ValueError: cannot convert NaN or infinity to Pari float"],
  ];
  const src = `for x in [${rows.map(r => r[0]).join(", ")}]:
    try:
        print(euler_phi(x))
    except Exception as e:
        print(type(e).__name__ + ":", e)
`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), rows.map(r => r[2]));
  rows.forEach(r => assert.notEqual(r[1], r[2]));
});
