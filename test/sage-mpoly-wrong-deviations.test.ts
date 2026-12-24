import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// Where Sagebrush's multivariate polynomials differ from Sage 10.10's on purpose:
// input, Sage's answer, Sagebrush's. The reasons are in
// sage-tests/test_mpoly_wrong_b.deviations.md.
const ROWS: [string, string, string][] = [
  ["(c + 1)*k < c*k, c*k < (c + 1)*k", "(True, True)", "(False, True)"],
  ["(d + 1)*m < d*m, d*m < (d + 1)*m", "(True, True)", "(False, True)"],
  ["(9*p^2).nth_root(2)", "ValueError", "3.00000000000000*p"],
  ["(3*p^3).nth_root(3)", "ValueError", "1.44224957030741*p"],
  ["(3*p^6).nth_root(6)", "1.20093695517600*p", "ValueError"],
  ["(2.25*p^2).nth_root(2)", "ValueError", "1.50000000000000*p"],
  ["((p + q)^2).nth_root(2)", "TypeError", "p + q"],
  ["((p + 0.1)^3).nth_root(3)", "ValueError", "p + 0.100000000000000"],
  ["((5*p + q + 1)^2).nth_root(2) - (5*p + q + 1)", "ValueError", "0"],
  ["(4*u^2*v^2)^(1/2)", "ValueError", "2*u*v"],
  ["(u^7 + v^7).nth_root(7)", "AttributeError", "u + v"],
  ["(1e300*p^2 + 1).factor().value() == 1e300*p^2 + 1", "False", "True"],
  ["(p^2 + 1e-300).factor()", "p^2", "p^2 + 1.00000000000000e-300"],
  ["p//P(0)", "0", "ZeroDivisionError"],
  ["0.5/R(0)", "+infinity", "ZeroDivisionError"],
  ["RDF(2)//(s + 1)", "TypeError", "0"],
  ["((m - n)*(n - 2)).gcd((m - n)*(m + n^2))", "-m + n", "m - n"],
];

const SETUP = `
R.<x,y> = QQ[]
S.<s,t> = ZZ[]
U.<u,v> = GF(7)[]
W.<k,l> = GF(9, "c")[]
c = W.base_ring().gen()
M.<m,n> = QuadraticField(2, "d")[]
d = M.base_ring().gen()
P.<p,q> = RR[]
def T(f):
    try: print(f())
    except Exception as e: print(type(e).__name__)
`;

test("multivariate polynomials: the recorded deviations from Sage 10.10", () => {
  const src = SETUP + ROWS.map(([input]) => `T(lambda: (${input}))`).join("\n") + "\n";
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--sage"], { input: src, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trimEnd().split("\n"), ROWS.map(([, , ours]) => ours));
});
