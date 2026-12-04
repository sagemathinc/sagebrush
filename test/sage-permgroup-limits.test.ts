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

test("permutation group admission precedes generator scratch and buffering", () => {
  const program = `
import _capacity
import sage_permgroup

_capacity.effective_guard_bytes = lambda record: 400000
gens = [(1, 2, 3)] * 20000
scanned = 0
scratch = sage_permgroup._generator_scratch

def count_scratch(g):
    global scanned
    scanned += 1
    return scratch(g)

sage_permgroup._generator_scratch = count_scratch
try:
    PermutationGroup(gens, domain=range(1, 4))
except MemoryError as error:
    print(type(error).__name__, scanned)

_capacity.effective_guard_bytes = lambda record: 4096
consumed = 0

def source():
    global consumed
    for g in gens:
        consumed += 1
        yield g

try:
    PermutationGroup(source(), domain=range(1, 4))
except MemoryError as error:
    print(type(error).__name__, 0 < consumed < len(gens))
`;
  const cli = __dirname + "/../src/cli.js";
  const result = spawnSync(process.execPath, [cli, "--sage", "-c", program], {
    encoding: "utf8",
    timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "SagebrushMemoryError 0\nSagebrushMemoryError True\n");
});
