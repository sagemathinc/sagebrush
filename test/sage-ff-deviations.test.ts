import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// The deviations that sage-tests/test_ff_moduli_maps.deviations.md records (Sage 10.10's answers are there).
const cli = join(__dirname, "..", "src", "cli.js");

test("finite fields: a Frobenius exponent is an integer; one implementation; long lists reduce", () => {
  const program = `
a = GF(4, 'a').gen()
for k in (1/2, 1.5):
    try:
        print(a.frobenius(k))
    except TypeError:
        print("TypeError")
print(GF(5, impl='givaro') == GF(5), GF(4, 'a')([1, 1, 1]), 1 + a + a^2)
`;
  const out = execFileSync("node", [cli, "--sage", "-c", program], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), ["TypeError", "TypeError", "True 0 0"]);
});
