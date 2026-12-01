import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

test("permutation group admission accounts for long-cycle construction scratch", () => {
  const program = `
import _capacity

cycle = tuple(range(1, 100001))
domain = range(1, 100001)

def degree_at(allowance, points):
    _capacity.effective_guard_bytes = lambda record: allowance
    try:
        return PermutationGroup([cycle], domain=points).degree()
    except MemoryError as error:
        return type(error).__name__

print(degree_at(9600256, None))
print(degree_at(9600256, domain))
print(degree_at(32000000, None))
`;
  const cli = __dirname + "/../src/cli.js";
  const result = spawnSync(process.execPath, [cli, "--sage", "-c", program], {
    encoding: "utf8",
    timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "SagebrushMemoryError\nSagebrushMemoryError\n100000\n");
});
