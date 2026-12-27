import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// The deviations that sage-tests/test_ff_moduli_maps.deviations.md records (Sage 10.10's answers are there).
const cli = join(__dirname, "..", "src", "cli.js");

test("finite fields: a Frobenius exponent is an integer; one implementation; a list is no longer than the degree", () => {
  const program = `
a = GF(4, 'a').gen()
for k in (1/2, 1.5):
    try:
        print(a.frobenius(k))
    except TypeError:
        print("TypeError")
print(GF(5, impl='givaro') == GF(5), GF(4, 'a')([1, 1]), 1 + a + a^2)
try:
    GF(4, 'a')([1, 1, 1])
except ValueError as e:
    print(e)
`;
  const out = execFileSync("node", [cli, "--sage", "-c", program], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), ["TypeError", "TypeError", "True a + 1 0", "list is too long"]);
});

test("finite fields: the printed map, prime fields without a prefix, the subfield of an imprimitive generator, series over GF(25) times a vector over GF(5)", () => {
  const program = `
F = GF(5, modulus=[1,1]); f = GF(25).coerce_map_from(F)
print(f(F.gen()), repr(f).split("Defn: ")[1], GF(5, prefix='w') is GF(5))
S, g = GF(81, 'c', modulus=[1,1,1,1,1]).subfield(2, map=True)
print(S.modulus(), S.modulus()(g(S.gen())) == 0)
w = GF(25)[['t']].gen()*vector(GF(5), [1,2])
print(w, w.base_ring())
`;
  const out = execFileSync("node", [cli, "--sage", "-c", program], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), [
    "4 4 |--> 4 True", "x^2 + 2*x + 2 True", "(t, 2*t) Power Series Ring in t over Finite Field in z2 of size 5^2",
  ]);
});

test("series: a vector over ZZ[['q']] beside one over SR[['q']] with the same variable (sagebrush only; Sage: False)", () => {
  const program = `
q = ZZ[['q']].gen(); Q = SR[['q']].gen(); s = vector(ZZ[['q']], [q, 2]); k = vector(SR[['q']], [Q, 2])
print(s == k, k == s, s != k, q == Q, vector(ZZ[['q']], [1, 2]) == vector(SR[['q']], [1, 2]))
print(s - k, s + k, (s + k).base_ring())
`;
  const out = execFileSync("node", [cli, "--sage", "-c", program], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), ["True True False True True", "(0, 0) (2*q, 4) Power Series Ring in q over Symbolic Ring"]);
});
